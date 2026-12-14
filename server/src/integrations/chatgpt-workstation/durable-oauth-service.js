import {createHash, randomBytes} from 'node:crypto';
import {createWorkstationOAuth, WORKSTATION_SCOPE} from './oauth-service.js';
import {deny} from './errors.js';

const random = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest('hex');
const exact = (body, keys) => body && typeof body === 'object' && !Array.isArray(body) &&
  Object.keys(body).length === keys.length && keys.every(k => Object.hasOwn(body, k));
const accessPattern = /^mws_real_[A-Za-z0-9_-]{43}$/;
const refreshPattern = /^mws_refresh_[A-Za-z0-9_-]{43}$/;
const MONTH = 30 * 86400000;
const SCOPES = [WORKSTATION_SCOPE, 'offline_access'];
const SCOPE = SCOPES.join(' ');

// Candidate backend only: intentionally NOT wired into runtime until schema,
// lifecycle/backup review and real reconnect acceptance have been completed.
export function createDurableWorkstationOAuth({config, authority, repository, seal, open, now = Date.now}) {
  if (typeof seal !== 'function' || typeof open !== 'function' || !repository) throw Error('Encrypted delegation storage required');
  const pending = createWorkstationOAuth({config, authority, now, offlineAccess: true}), codes = new Map();
  const binding = JSON.stringify([config.issuer, config.clientId, config.resource, SCOPE]);
  const sweep = () => {for (const [key, value] of codes) if (value.expiresAt <= now()) codes.delete(key);};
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
    async context(input, user) {
      const context = await pending.context(input, user), checked = await authority.fromRequest(user);
      const expiresAt = Math.min(now() + MONTH, checked.expiresAt);
      return {...context, expiresAt, expiresInSeconds: Math.max(0, Math.floor((expiresAt - now()) / 1000)), renewable: true, boundedByNativeSession: true};
    },
    async consent(input, user, decision) {
      sweep();
      const checked = await authority.fromRequest(user), epoch = await repository.actorEpoch(checked.user.id);
      const result = await pending.consent(input, user, decision);
      if (decision === 'allow') {
        const code = new URL(result.redirect).searchParams.get('code');
        codes.set(hash(code), {actorId: checked.user.id, epoch, expiresAt: now() + 60000});
      }
      return result;
    },
    async exchange(body) {
      sweep();
      if (body?.grant_type === 'refresh_token') {
        if (!exact(body, ['grant_type', 'client_id', 'resource', 'refresh_token']) || body.client_id !== config.clientId ||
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
      const key = typeof body?.code === 'string' ? hash(body.code) : '', code = codes.get(key);
      codes.delete(key);
      const temporary = await pending.exchange(body);
      let checked;
      try {const grant = await pending.verifyAccessToken(temporary.access_token); checked = await authority.verify(grant.identity);}
      finally {pending.revoke({client_id: config.clientId, token: temporary.access_token});}
      if (!code || code.actorId !== checked.user.id || code.expiresAt <= now()) deny('invalid_grant', 400);
      const expiresAt = Math.min(now() + MONTH, checked.expiresAt), grantId = random(), minted = mint(expiresAt);
      const identityEnc = await seal({grantId, binding, identity: checked.identity});
      await repository.create({grantId, actorId: checked.user.id, epoch: code.epoch, binding, identityEnc, expiresAt}, minted.tokens);
      try {const row = await repository.lookup(hash(minted.access), binding); await check(row); await rechecked(hash(minted.access), row);}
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
