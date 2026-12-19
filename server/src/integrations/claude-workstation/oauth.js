import {createHash, randomBytes, createCipheriv, createDecipheriv} from 'node:crypto';
import {fail, ClaudeWorkstationError} from './errors.js';

export const CLAUDE_SCOPE = 'mws';
const ACCESS_TTL = 60 * 60_000, CODE_TTL = 60_000, REQUEST_TTL = 10 * 60_000;
const RENEW_BEFORE = 4 * 60 * 60_000; // renew the native session when <4h remain
const random = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('base64url');
const text = (value, max = 2048) => typeof value === 'string' && value.length > 0 && value.length <= max;
const SEALED = '[A-Za-z0-9_-]{40,8000}';
const ACCESS = new RegExp(`^mwsc_at_${SEALED}$`), REFRESH = new RegExp(`^mwsc_rt_${SEALED}$`), CLIENT = new RegExp(`^mwsc_client_${SEALED}$`);

// OAuth 2.1 authorization server for the Claude connector.
// Durable across restarts/deploys WITHOUT a database table: client ids,
// access and refresh tokens are AES-256-GCM sealed with a key derived from
// the server secret, so only this server can read or mint them. Every MCP
// call still re-verifies the embedded native session (revoked, expired,
// sessionVersion, role) through the native middleware. Disconnect logs out
// the delegated native session, which kills every sealed token for good.
// Pending consent requests and authorization codes stay in memory (minutes).
export function createClaudeOAuth({config, authority, secret, renewNative, logoutNative, now = Date.now}) {
  const key = Buffer.isBuffer(secret) && secret.length === 32 ? secret : randomBytes(32);
  const requests = new Map(), codes = new Map(), usedRefresh = new Map(), revokedFamilies = new Map();
  const generations = new Map();
  const generation = userId => generations.get(userId) || 0;
  function seal(type, payload) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from('mwsc:' + type));
    const body = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
  }
  function open(type, sealed) {
    try {
      const raw = Buffer.from(sealed, 'base64url');
      if (raw.length < 29) return null;
      const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
      decipher.setAAD(Buffer.from('mwsc:' + type)); decipher.setAuthTag(raw.subarray(12, 28));
      return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'));
    } catch {return null;}
  }
  function sweep() {
    const time = now();
    for (const map of [requests, codes, usedRefresh, revokedFamilies]) for (const [k, v] of map) if (v.expiresAt <= time) map.delete(k);
    return time;
  }
  const bound = (map, limit) => {if (map.size >= limit) fail('temporarily_unavailable', 503);};
  function client(clientId, redirectUri) {
    const found = typeof clientId === 'string' && CLIENT.test(clientId) && open('client', clientId.slice('mwsc_client_'.length));
    if (!found || !Array.isArray(found.r) || (redirectUri !== undefined && !found.r.includes(redirectUri)) ||
        found.r.some(uri => !config.redirectUris.includes(uri))) fail('invalid_client', 401);
    return {redirectUris: found.r, name: found.n || 'Claude'};
  }
  function pending({requestId, csrf, cookie}) {
    sweep();
    const item = text(requestId, 64) && requests.get(requestId);
    if (!item || !text(csrf, 64) || !text(cookie, 64) || item.csrfHash !== digest(csrf) || item.cookieHash !== digest(cookie)) fail('invalid_request');
    return item;
  }
  const redirect = (request, values) => {
    const url = new URL(request.redirectUri);
    for (const [k, v] of Object.entries({...values, ...(request.state ? {state: request.state} : {}), iss: config.issuer})) url.searchParams.set(k, v);
    return url.href;
  };
  async function recheck(identity) {
    try {return await authority.verify(identity);}
    catch (error) {
      if (error instanceof ClaudeWorkstationError && error.status < 500) fail('invalid_grant', 400);
      fail('temporarily_unavailable', 503);
    }
  }
  function issue(identity, clientId, sessionExpiresAt, familyId = random()) {
    const time = now(), atExpires = Math.min(time + ACCESS_TTL, sessionExpiresAt);
    const at = 'mwsc_at_' + seal('access', {i: identity, c: clientId, f: familyId, g: generation(identity.userId), x: atExpires});
    const rt = 'mwsc_rt_' + seal('refresh', {i: identity, c: clientId, f: familyId, g: generation(identity.userId), j: random(), x: sessionExpiresAt});
    return {access_token: at, token_type: 'Bearer', expires_in: Math.max(1, Math.floor((atExpires - time) / 1000)),
      refresh_token: rt, scope: CLAUDE_SCOPE};
  }
  const live = grant => grant && grant.x > now() && !revokedFamilies.has(grant.f) && grant.g === generation(grant.i?.userId);
  // Owner / Super Admin: extend the delegated native session through the
  // native /api/auth/renew, so daily use does not force a new login.
  async function maybeRenew(checked) {
    if (typeof renewNative !== 'function' || checked.kind === 'STAFF' || checked.expiresAt - now() > RENEW_BEFORE) return checked;
    try {
      const authorization = await renewNative(checked.identity.authorization);
      if (typeof authorization !== 'string') return checked;
      const renewed = await authority.fromAuthorization(authorization);
      if (['userId', 'companyId', 'sessionId', 'kind'].some(k => renewed.identity[k] !== checked.identity[k])) return checked;
      return renewed;
    } catch {return checked;}
  }

  return {
    metadata: () => ({issuer: config.issuer,
      authorization_endpoint: `${config.issuer}/oauth/authorize`, token_endpoint: `${config.issuer}/oauth/token`,
      registration_endpoint: `${config.issuer}/oauth/register`, revocation_endpoint: `${config.issuer}/oauth/revoke`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [CLAUDE_SCOPE], authorization_response_iss_parameter_supported: true}),
    protectedMetadata: () => ({resource: config.resource, authorization_servers: [config.issuer],
      scopes_supported: [CLAUDE_SCOPE], bearer_methods_supported: ['header'], resource_name: 'MyWorkStation'}),
    register(body) {
      const uris = body?.redirect_uris;
      if (!Array.isArray(uris) || !uris.length || uris.length > 4 || uris.some(u => !config.redirectUris.includes(u))) fail('invalid_redirect_uri');
      if (body.token_endpoint_auth_method !== undefined && body.token_endpoint_auth_method !== 'none') fail('invalid_client_metadata');
      const name = text(body.client_name, 120) ? body.client_name : 'Claude', redirectUris = [...new Set(uris)];
      const clientId = 'mwsc_client_' + seal('client', {r: redirectUris, n: name});
      return {client_id: clientId, client_id_issued_at: Math.floor(now() / 1000), client_name: name,
        redirect_uris: redirectUris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
        token_endpoint_auth_method: 'none'};
    },
    begin(query) {
      sweep();
      const c = client(query.client_id, query.redirect_uri);
      if (query.response_type !== 'code' || query.code_challenge_method !== 'S256' ||
          typeof query.code_challenge !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(query.code_challenge) ||
          (query.state !== undefined && !text(query.state, 1024)) ||
          (query.resource !== undefined && query.resource !== config.resource)) fail('invalid_request');
      bound(requests, 200);
      const requestId = random(), csrf = random(), cookie = random();
      requests.set(requestId, {clientId: query.client_id, clientName: c.name, redirectUri: query.redirect_uri, state: query.state,
        challenge: query.code_challenge, csrfHash: digest(csrf), cookieHash: digest(cookie), expiresAt: now() + REQUEST_TTL});
      return {requestId, csrf, cookie};
    },
    async context(input, authorization) {
      pending(input);
      const checked = await authority.fromAuthorization(authorization);
      pending(input);
      return {displayName: checked.displayName, kind: checked.kind, companyId: checked.identity.companyId, expiresAt: checked.expiresAt};
    },
    async consent(input, authorization, decision) {
      if (!['allow', 'deny'].includes(decision)) fail('invalid_request');
      const request = pending(input);
      requests.delete(input.requestId); // single use, before any await
      if (decision === 'deny') return {redirect: redirect(request, {error: 'access_denied'})};
      const checked = await authority.fromAuthorization(authorization);
      const observed = generation(checked.identity.userId);
      if (request.expiresAt <= now()) fail('invalid_request');
      sweep(); bound(codes, 200);
      const code = random();
      codes.set(digest(code), {identity: checked.identity, clientId: request.clientId, redirectUri: request.redirectUri,
        challenge: request.challenge, generation: observed, expiresAt: Math.min(now() + CODE_TTL, checked.expiresAt)});
      return {redirect: redirect(request, {code})};
    },
    async token(body) {
      sweep();
      if (body?.grant_type === 'authorization_code') {
        if (!text(body.code, 64) || typeof body.code_verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(body.code_verifier) ||
            (body.resource !== undefined && body.resource !== config.resource)) fail('invalid_grant');
        const key = digest(body.code), code = codes.get(key);
        codes.delete(key); // consumed even on a wrong verifier
        if (!code || code.clientId !== body.client_id || code.redirectUri !== body.redirect_uri || code.challenge !== digest(body.code_verifier) ||
            code.expiresAt <= now() || code.generation !== generation(code.identity.userId)) fail('invalid_grant');
        const checked = await recheck(code.identity);
        return issue(code.identity, code.clientId, checked.expiresAt);
      }
      if (body?.grant_type === 'refresh_token') {
        if (typeof body.refresh_token !== 'string' || !REFRESH.test(body.refresh_token)) fail('invalid_grant');
        const grant = open('refresh', body.refresh_token.slice(8));
        if (!live(grant) || grant.c !== body.client_id) fail('invalid_grant');
        if (usedRefresh.has(grant.j)) { // reuse of a rotated token: revoke the whole family
          revokedFamilies.set(grant.f, {expiresAt: grant.x}); fail('invalid_grant');
        }
        bound(usedRefresh, 20000);
        usedRefresh.set(grant.j, {expiresAt: grant.x});
        const checked = await maybeRenew(await recheck(grant.i));
        return issue(checked.identity, grant.c, checked.expiresAt, grant.f);
      }
      fail('unsupported_grant_type');
    },
    async verifyAccessToken(token) {
      const grant = typeof token === 'string' && ACCESS.test(token) && open('access', token.slice(8));
      if (!live(grant)) fail('invalid_token', 401);
      let checked;
      try {checked = await authority.verify(grant.i);}
      catch (error) {if (error instanceof ClaudeWorkstationError && error.status < 500) fail('invalid_token', 401); throw error;}
      if (!live(grant)) fail('invalid_token', 401);
      return {...checked, familyId: grant.f};
    },
    revoke(body) {
      if (!text(body?.token, 9000)) fail('invalid_request');
      const t = body.token;
      const grant = ACCESS.test(t) ? open('access', t.slice(8)) : REFRESH.test(t) ? open('refresh', t.slice(8)) : null;
      if (grant?.f) revokedFamilies.set(grant.f, {expiresAt: grant.x || now() + 86_400_000});
    },
    async disconnect(authorization) {
      const checked = await authority.fromAuthorization(authorization), userId = checked.identity.userId;
      generations.set(userId, generation(userId) + 1);
      for (const [k, v] of codes) if (v.identity.userId === userId) codes.delete(k);
      return {disconnected: true};
    },
    // For a known grant: end the delegated native session (survives restarts).
    async logoutGrant(grant) {
      if (typeof logoutNative === 'function') await logoutNative(grant.identity.authorization);
      if (grant.familyId) revokedFamilies.set(grant.familyId, {expiresAt: now() + 86_400_000});
    },
  };
}
