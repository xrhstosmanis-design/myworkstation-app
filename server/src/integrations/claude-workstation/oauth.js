import {createHash, randomBytes} from 'node:crypto';
import {fail, ClaudeWorkstationError} from './errors.js';

export const CLAUDE_SCOPE = 'mws';
const ACCESS_TTL = 60 * 60_000, CODE_TTL = 60_000, REQUEST_TTL = 10 * 60_000;
const random = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('base64url');
const text = (value, max = 2048) => typeof value === 'string' && value.length > 0 && value.length <= max;
const ACCESS = /^mwsc_at_[A-Za-z0-9_-]{43}$/, REFRESH = /^mwsc_rt_[A-Za-z0-9_-]{43}$/;

// Single-process OAuth 2.1 authorization server for the Claude connector.
// Dynamic client registration is limited to Claude's own callback URLs, so
// any customer only pastes the MCP URL. Secrets are stored hashed, every map
// is bounded, refresh never outlives the original native session, and a
// restart invalidates all links (the customer reconnects once).
export function createClaudeOAuth({config, authority, now = Date.now}) {
  const clients = new Map(), requests = new Map(), codes = new Map(), access = new Map(), refresh = new Map();
  const generations = new Map();
  const generation = userId => generations.get(userId) || 0;
  function sweep() {
    const time = now();
    for (const map of [requests, codes, access, refresh]) for (const [k, v] of map) if (v.expiresAt <= time) map.delete(k);
    return time;
  }
  const bound = (map, limit) => {if (map.size >= limit) fail('temporarily_unavailable', 503);};
  function client(clientId, redirectUri) {
    const found = text(clientId, 100) && clients.get(clientId);
    if (!found || (redirectUri !== undefined && !found.redirectUris.includes(redirectUri))) fail('invalid_client', 401);
    return found;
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
    bound(access, 2000); bound(refresh, 2000);
    const at = `mwsc_at_${random()}`, rt = `mwsc_rt_${random()}`, time = now();
    const atExpires = Math.min(time + ACCESS_TTL, sessionExpiresAt);
    access.set(digest(at), {identity, clientId, familyId, expiresAt: atExpires});
    refresh.set(digest(rt), {identity, clientId, familyId, expiresAt: sessionExpiresAt});
    return {access_token: at, token_type: 'Bearer', expires_in: Math.max(1, Math.floor((atExpires - time) / 1000)),
      refresh_token: rt, scope: CLAUDE_SCOPE};
  }
  const revokeFamily = familyId => {for (const map of [access, refresh]) for (const [k, v] of map) if (v.familyId === familyId) map.delete(k);};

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
      bound(clients, 500);
      const clientId = `mwsc_client_${random()}`;
      const name = text(body.client_name, 120) ? body.client_name : 'Claude';
      clients.set(clientId, {redirectUris: [...new Set(uris)], name});
      return {client_id: clientId, client_id_issued_at: Math.floor(now() / 1000), client_name: name,
        redirect_uris: [...new Set(uris)], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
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
      return {displayName: checked.displayName, kind: checked.kind, companyId: checked.identity.companyId,
        expiresAt: checked.expiresAt};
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
        const key = digest(body.refresh_token), grant = refresh.get(key);
        if (!grant || grant.clientId !== body.client_id) fail('invalid_grant');
        refresh.delete(key); // rotation
        const checked = await recheck(grant.identity);
        revokeFamily(grant.familyId);
        return issue(grant.identity, grant.clientId, checked.expiresAt, grant.familyId);
      }
      fail('unsupported_grant_type');
    },
    async verifyAccessToken(token) {
      sweep();
      const grant = typeof token === 'string' && ACCESS.test(token) && access.get(digest(token));
      if (!grant) fail('invalid_token', 401);
      let checked;
      try {checked = await authority.verify(grant.identity);}
      catch (error) {if (error instanceof ClaudeWorkstationError && error.status < 500) fail('invalid_token', 401); throw error;}
      if (access.get(digest(token)) !== grant || grant.expiresAt <= now()) fail('invalid_token', 401);
      return {...checked, familyId: grant.familyId};
    },
    revoke(body) {
      if (!text(body?.token, 256)) fail('invalid_request');
      const key = digest(body.token), grant = access.get(key) || refresh.get(key);
      if (grant) revokeFamily(grant.familyId);
    },
    async disconnect(authorization) {
      const checked = await authority.fromAuthorization(authorization), userId = checked.identity.userId;
      generations.set(userId, generation(userId) + 1);
      for (const map of [access, refresh, codes]) for (const [k, v] of map) if (v.identity.userId === userId) map.delete(k);
      return {disconnected: true};
    },
  };
}
