import {createHash, randomBytes} from 'node:crypto';
import {createWorkstationOAuth, validateWorkstationAuthorization, WORKSTATION_SCOPE} from './oauth-service.js';
import {deny} from './errors.js';

const random = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest('hex');
const exact = (body, keys) => body && typeof body === 'object' && !Array.isArray(body) &&
  Object.keys(body).length === keys.length && keys.every(k => Object.hasOwn(body, k));
const accessPattern = /^mws_real_[A-Za-z0-9_-]{43}$/;
const refreshPattern = /^mws_refresh_[A-Za-z0-9_-]{43}$/;
const MONTH = 30 * 86400000;
// Renewal is an OAuth grant, not an additional protected-resource permission.
// The predefined read-only client uses this scope and explicitly approves the
// renewable/native-session-bound lifetime on the existing consent page.
const SCOPES = [WORKSTATION_SCOPE];
const SCOPE = SCOPES.join(' ');

// Explicit default-OFF runtime selection requires dedicated crypto and the
// supported external restore control. No schema provisioning occurs here.
export function createDurableWorkstationOAuth({config, authority, repository, seal, open, now = Date.now}) {
  if (typeof seal !== 'function' || typeof open !== 'function' || !repository) throw Error('Encrypted delegation storage required');
  const pending = createWorkstationOAuth({config, authority, now});
  let nextCleanup = 0;
  const binding = JSON.stringify([config.issuer, config.clientId, config.redirectUri, config.resource, SCOPE]);
  const request = async (input, consume = false) => {
    if (!input || ['requestId', 'csrf', 'cookie'].some(key => typeof input[key] !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input[key]))) deny('invalid_request', 400);
    const row = await repository.pendingRequest(input.requestId, binding, hash(input.csrf), hash(input.cookie), consume);
    if (!row) deny('invalid_request', 400);
    const value = await open(row.payloadEnc);
    if (value.requestId !== input.requestId || value.binding !== binding) deny('invalid_request', 400);
    return {...value, expiresAt: Number(new Date(row.expiresAt))};
  };
  const callback = (request, values) => {
    const url = new URL(config.redirectUri);
    for (const [key, value] of Object.entries({...values, state: request.state, iss: config.issuer})) url.searchParams.set(key, value);
    return {redirect: url.href};
  };
  const mint = expiresAt => {
    const access = `mws_real_${random()}`, refresh = `mws_refresh_${random()}`;
    const accessExpiresAt = Math.min(now() + 900000, expiresAt);
    return {access, refresh, tokens: [{hash: hash(access), kind: 'ACCESS', expiresAt: accessExpiresAt},
      {hash: hash(refresh), kind: 'REFRESH', expiresAt}],
    response: {access_token: access, refresh_token: refresh, token_type: 'Bearer',
      expires_in: Math.max(0, Math.floor((accessExpiresAt - now()) / 1000)), scope: SCOPE}};
  };
  const check = async row => {
    if (!row || row.binding !== binding) deny('invalid_token', 401);
    const value = await open(row.identityEnc);
    if (value.grantId !== row.grantId || value.binding !== binding || value.identity?.userId !== row.actorId) deny('invalid_token', 401);
    const checked = await authority.verify(value.identity);
    if (checked.expiresAt <= now()) deny('invalid_token', 401);
    return checked;
  };
  const rechecked = async (tokenHash, row) => {
    const fresh = await repository.lookup(tokenHash, binding);
    if (!fresh || fresh.grantId !== row.grantId || fresh.epoch !== row.epoch || fresh.usedAt) deny('invalid_token', 401);
    return fresh;
  };
  return {
    ...pending,
    requiredScopes: SCOPES,
    metadata: () => ({...pending.metadata(), grant_types_supported: ['authorization_code', 'refresh_token']}),
    async begin(query) {
      validateWorkstationAuthorization(query, config, SCOPES);
      if (now() >= nextCleanup) {
        nextCleanup = now() + 60000;
        await repository.cleanup(binding);
      }
      const requestId = random(), csrf = random(), cookie = random();
      const payloadEnc = await seal({requestId, binding, state: query.state, challenge: query.code_challenge});
      await repository.saveRequest({id: requestId, binding, csrfHash: hash(csrf), cookieHash: hash(cookie), payloadEnc, expiresAt: now() + 300000});
      return {requestId, csrf, cookie};
    },
    async context(input, user) {
      await request(input);
      const checked = await authority.fromRequest(user);
      await request(input);
      const expiresAt = Math.min(now() + MONTH, checked.expiresAt);
      return {displayName: checked.displayName, access: checked.platform ? 'SUPER_ADMIN_CENTRAL' : 'OWNER_NATIVE_RIGHTS',
        scope: SCOPE, readOnly: true, synthetic: false, expiresAt,
        expiresInSeconds: Math.max(0, Math.floor((expiresAt - now()) / 1000)), renewable: true, boundedByNativeSession: true};
    },
    async consent(input, user, decision) {
      if (!['allow', 'deny'].includes(decision)) deny('invalid_request', 400);
      // Capture configured actors before awaiting native authentication. A
      // concurrent disconnect must prevent stale consent for that actor only.
      const epochs = new Map(await Promise.all(config.actorIds.map(async id => [id, await repository.actorEpoch(id)])));
      const item = await request(input, true), checked = await authority.fromRequest(user);
      if (item.expiresAt <= now() || !epochs.has(checked.identity.userId)) deny('invalid_request', 400);
      if (decision === 'deny') return callback(item, {error: 'access_denied'});
      const grantId = random(), code = random(), expiresAt = Math.min(now() + MONTH, checked.expiresAt);
      const identityEnc = await seal({grantId, binding, identity: checked.identity, challenge: item.challenge});
      await repository.create({grantId, actorId: checked.identity.userId, epoch: epochs.get(checked.identity.userId), binding, identityEnc, expiresAt},
        [{hash: hash(code), kind: 'CODE', expiresAt: Math.min(now() + 60000, expiresAt)}]);
      return callback(item, {code});
    },
    async exchange(body) {
      if (body?.grant_type === 'refresh_token') {
        const keys = ['grant_type', 'client_id', 'resource', 'refresh_token'];
        if (Object.hasOwn(body, 'scope')) keys.push('scope');
        if (!exact(body, keys) || (Object.hasOwn(body, 'scope') && body.scope !== SCOPE) || body.client_id !== config.clientId ||
            body.resource !== config.resource || !refreshPattern.test(body.refresh_token)) deny('invalid_grant', 400);
        const tokenHash = hash(body.refresh_token), row = await repository.lookup(tokenHash, binding);
        if (!row || row.kind !== 'REFRESH') deny('invalid_grant', 400);
        const checked = await check(row), expiresAt = Math.min(Number(new Date(row.grantExpiresAt)), checked.expiresAt);
        const minted = mint(expiresAt), rotated = await repository.rotate(tokenHash, binding, minted.tokens);
        if (!rotated) deny('invalid_grant', 400);
        try {await check(rotated); await rechecked(hash(minted.access), rotated);}
        catch (error) {await repository.revoke(hash(minted.access), binding); throw error;}
        return minted.response;
      }
      if (!exact(body, ['grant_type', 'client_id', 'redirect_uri', 'resource', 'code', 'code_verifier']) ||
          body.grant_type !== 'authorization_code' || body.client_id !== config.clientId || body.redirect_uri !== config.redirectUri ||
          body.resource !== config.resource || typeof body.code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.code) ||
          typeof body.code_verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(body.code_verifier)) deny('invalid_grant', 400);
      const codeHash = hash(body.code), code = await repository.lookup(codeHash, binding);
      if (!code || code.kind !== 'CODE' || code.usedAt) deny('invalid_grant', 400);
      const sealed = await open(code.identityEnc);
      if (sealed.grantId !== code.grantId || sealed.binding !== binding || sealed.identity?.userId !== code.actorId) deny('invalid_grant', 400);
      if (sealed.challenge !== createHash('sha256').update(body.code_verifier).digest('base64url')) {
        await repository.exchangeCode(codeHash, binding, false, []);
        deny('invalid_grant', 400);
      }
      const checked = await check(code), expiresAt = Math.min(Number(new Date(code.grantExpiresAt)), checked.expiresAt), minted = mint(expiresAt);
      const redeemed = await repository.exchangeCode(codeHash, binding, true, minted.tokens);
      if (!redeemed) deny('invalid_grant', 400);
      try {await check(redeemed); await rechecked(hash(minted.access), redeemed);}
      catch (error) {await repository.revoke(hash(minted.access), binding); throw error;}
      return minted.response;
    },
    async verifyAccessToken(token) {
      if (typeof token !== 'string' || !accessPattern.test(token)) deny('invalid_token', 401);
      const tokenHash = hash(token), row = await repository.lookup(tokenHash, binding);
      if (!row || row.kind !== 'ACCESS' || row.usedAt) deny('invalid_token', 401);
      const checked = await check(row); await rechecked(tokenHash, row);
      return {...checked, grantId: row.grantId, audience: config.resource, scopes: SCOPES,
        expiresAt: Math.min(Number(new Date(row.expiresAt)), checked.expiresAt)};
    },
    async revoke(body) {
      if (!body || Object.keys(body).some(k => !['token', 'token_type_hint', 'client_id'].includes(k)) ||
          body.client_id !== config.clientId || typeof body.token !== 'string' || body.token.length > 256 || !body.token.length) deny('invalid_request', 400);
      await repository.revoke(hash(body.token), binding);
    },
    async disconnect(user) {const checked = await authority.fromRequest(user); await repository.disconnect(checked.user.id); return {disconnected: true};},
  };
}
