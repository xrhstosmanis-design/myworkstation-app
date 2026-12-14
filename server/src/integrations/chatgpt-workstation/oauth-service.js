import {createHash, randomBytes} from 'node:crypto';
import {WorkstationError} from './errors.js';

export const WORKSTATION_SCOPE = 'mws:read';
const random = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('base64url');
const fail = (code, status = 400) => { throw new WorkstationError(code, status); };
const text = (value, max = 2048) => typeof value === 'string' && value.length > 0 && value.length <= max;
const record = value => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const only = (body, keys) => record(body) && Object.keys(body).every(key => keys.includes(key));
// ChatGPT sends this optional language hint. It never grants access or changes
// the real-data consent page, identity, client, redirect, resource or scopes.
const validUiLocales = value => {
  if (value === undefined) return true;
  if (!text(value, 128)) return false;
  const tags = value.split(' ');
  if (tags.length > 8 || tags.some(tag => !tag)) return false;
  try { return Intl.getCanonicalLocales(tags).length > 0; } catch { return false; }
};

export function validateWorkstationAuthorization(query, config, scopes = [WORKSTATION_SCOPE]) {
  if (!only(query, ['response_type', 'client_id', 'redirect_uri', 'scope', 'resource', 'state', 'code_challenge', 'code_challenge_method', 'ui_locales']) ||
      !validUiLocales(query.ui_locales) ||
      query.response_type !== 'code' || query.client_id !== config.clientId || query.redirect_uri !== config.redirectUri ||
      query.resource !== config.resource || !(typeof query.scope === 'string' && query.scope.split(' ').sort().join(' ') === [...scopes].sort().join(' ')) || !text(query.state, 512) ||
      query.code_challenge_method !== 'S256' || typeof query.code_challenge !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(query.code_challenge)) fail('invalid_request');
}

export function workstationOAuthConfig({publicOrigin, actorId, additionalActorIds = [], clientId, redirectUri}, {allowInsecureLoopback = false} = {}) {
  const origin = new URL(publicOrigin);
  const local = allowInsecureLoopback && origin.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(origin.hostname);
  const redirect = new URL(redirectUri);
  if (origin.origin !== publicOrigin || origin.username || origin.password || (origin.protocol !== 'https:' && !local) ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(actorId || '') || !Array.isArray(additionalActorIds) || additionalActorIds.length > 19 ||
      additionalActorIds.some(id => typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) ||
      new Set([actorId, ...additionalActorIds]).size !== additionalActorIds.length + 1 || !text(clientId, 200) ||
      redirect.origin !== 'https://chatgpt.com' || redirect.href !== redirectUri || redirect.username || redirect.password || redirect.search || redirect.hash ||
      !/^\/(?:connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]+)$/.test(redirect.pathname)) fail('INVALID_CONFIGURATION');
  return Object.freeze({publicOrigin, actorId, actorIds: Object.freeze([actorId, ...additionalActorIds]), clientId, redirectUri, host: origin.host, secure: !local,
    issuer: `${publicOrigin}/chatgpt-workstation`, resource: `${publicOrigin}/chatgpt-workstation/mcp`,
    protectedMetadata: `${publicOrigin}/.well-known/oauth-protected-resource/chatgpt-workstation/mcp`});
}

// Single-instance initial real-data adapter: all pending requests/codes/tokens are bounded,
// hashed where secret and short-lived. Restart invalidates all links. No refresh.
export function createWorkstationOAuth({config, authority, now = Date.now, offlineAccess = false}) {
  const scopes = offlineAccess ? [WORKSTATION_SCOPE, 'offline_access'] : [WORKSTATION_SCOPE];
  const scope = scopes.join(' ');
  const requests = new Map(), codes = new Map(), tokens = new Map();
  const generations = new Map();
  const generationOf = actorId => generations.get(actorId) || 0;
  function sweep() {
    const time = now();
    for (const map of [requests, codes, tokens]) for (const [key, value] of map) if (value.expiresAt <= time) map.delete(key);
    return time;
  }
  function pending({requestId, csrf, cookie}) {
    sweep();
    const item = text(requestId, 64) && requests.get(requestId);
    if (!item || !text(csrf, 64) || !text(cookie, 64) || item.csrfHash !== digest(csrf) || item.cookieHash !== digest(cookie)) fail('invalid_request');
    return item;
  }
  const callback = (request, values) => {
    const url = new URL(config.redirectUri);
    for (const [key, value] of Object.entries({...values, state: request.state, iss: config.issuer})) url.searchParams.set(key, value);
    return url.href;
  };
  async function recheck(identity) {
    try { return await authority.verify(identity); }
    catch (error) {
      if (error instanceof WorkstationError && error.status < 500) fail('invalid_token', 401);
      fail('temporarily_unavailable', 503);
    }
  }
  return {
    metadata: () => ({issuer: config.issuer, authorization_endpoint: `${config.issuer}/oauth/authorize`,
      token_endpoint: `${config.issuer}/oauth/token`, revocation_endpoint: `${config.issuer}/oauth/revoke`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: scopes, authorization_response_iss_parameter_supported: true}),
    protectedMetadata: () => ({resource: config.resource, authorization_servers: [config.issuer], scopes_supported: scopes}),
    begin(query) {
      sweep();
      validateWorkstationAuthorization(query, config, scopes);
      if (requests.size >= 40) fail('temporarily_unavailable', 503);
      const requestId = random(), csrf = random(), cookie = random();
      requests.set(requestId, {state: query.state, challenge: query.code_challenge, csrfHash: digest(csrf), cookieHash: digest(cookie), expiresAt: now() + 300_000});
      return {requestId, csrf, cookie};
    },
    async context(input, user) {
      pending(input);
      const checked = await authority.fromRequest(user);
      pending(input);
      return {displayName: checked.displayName, access: checked.platform ? 'SUPER_ADMIN_CENTRAL' : 'OWNER_NATIVE_RIGHTS', scope,
        readOnly: true, synthetic: false, expiresInSeconds: Math.max(0, Math.floor((Math.min(now() + 900000, checked.expiresAt) - now()) / 1000)),
        expiresAt: Math.min(now() + 900000, checked.expiresAt)};
    },
    async consent(input, user, decision) {
      if (!['allow', 'deny'].includes(decision)) fail('invalid_request');
      const request = pending(input);
      const observedGenerations = new Map(generations);
      // Remove synchronously before awaiting authority: no concurrent double consent.
      requests.delete(input.requestId);
      const checked = await authority.fromRequest(user);
      if (request.expiresAt <= now() || generationOf(checked.identity.userId) !== (observedGenerations.get(checked.identity.userId) || 0)) fail('invalid_request');
      if (decision === 'deny') return {redirect: callback(request, {error: 'access_denied'})};
      sweep();
      if (codes.size >= 40) fail('temporarily_unavailable', 503);
      const code = random();
      codes.set(digest(code), {identity: checked.identity, challenge: request.challenge,
        expiresAt: Math.min(now() + 60_000, checked.expiresAt)});
      return {redirect: callback(request, {code})};
    },
    async exchange(body) {
      sweep();
      if (!only(body, ['grant_type', 'client_id', 'redirect_uri', 'resource', 'code', 'code_verifier']) ||
          body.grant_type !== 'authorization_code' || body.client_id !== config.clientId ||
          body.redirect_uri !== config.redirectUri || body.resource !== config.resource || !text(body.code, 64) ||
          typeof body.code_verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(body.code_verifier)) fail('invalid_grant');
      const key = digest(body.code), code = codes.get(key);
      const observedGeneration = code ? generationOf(code.identity.userId) : null;
      codes.delete(key); // Also consume a valid code on a wrong verifier; fail closed.
      if (!code || code.challenge !== digest(body.code_verifier)) fail('invalid_grant');
      const checked = await recheck(code.identity);
      if (code.expiresAt <= now() || generationOf(code.identity.userId) !== observedGeneration) fail('invalid_grant');
      sweep();
      if (tokens.size >= 8) fail('temporarily_unavailable', 503);
      const token = `mws_real_${random()}`, grantId = random();
      const expiresAt = Math.min(now() + 900_000, checked.expiresAt);
      tokens.set(digest(token), {identity: code.identity, grantId, expiresAt});
      return {access_token: token, token_type: 'Bearer', expires_in: Math.max(0, Math.floor((expiresAt - now()) / 1000)), scope};
    },
    async verifyAccessToken(token) {
      sweep();
      const grant = typeof token === 'string' && /^mws_real_[A-Za-z0-9_-]{43}$/.test(token) && tokens.get(digest(token));
      if (!grant) fail('invalid_token', 401);
      const checked = await recheck(grant.identity);
      // Revocation or disconnect may happen during the async DB check.
      if (tokens.get(digest(token)) !== grant || grant.expiresAt <= now()) fail('invalid_token', 401);
      return {...checked, grantId: grant.grantId, audience: config.resource,
        scopes, expiresAt: Math.min(grant.expiresAt, checked.expiresAt)};
    },
    revoke(body) {
      if (!only(body, ['token', 'token_type_hint', 'client_id']) || body.client_id !== config.clientId || !text(body.token, 256)) fail('invalid_request');
      tokens.delete(digest(body.token));
    },
    async disconnect(user) {
      const checked = await authority.fromRequest(user), actorId = checked.identity.userId;
      generations.set(actorId, generationOf(actorId) + 1);
      for (const map of [tokens, codes]) for (const [key, grant] of map) if (grant.identity.userId === actorId) map.delete(key);
      // Unauthenticated pending requests have no actor yet. Their later explicit
      // consent captures this actor's epoch; disconnect never cancels others.
      return {disconnected: true};
    },
  };
}
