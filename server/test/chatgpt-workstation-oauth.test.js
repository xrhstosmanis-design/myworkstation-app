import test from 'node:test';
import assert from 'node:assert/strict';
import {workstationFixture} from '../test-support/chatgpt-workstation-fixture.mjs';
import {workstationOAuthConfig, createWorkstationOAuth} from '../src/integrations/chatgpt-workstation/oauth-service.js';
import {createWorkstationAuthority} from '../src/integrations/chatgpt-workstation/authority.js';

test('real-data OAuth is separate from LAB, uses original native session and never returns its credential', async () => {
  const f = workstationFixture(), pending = f.oauth.begin(f.query);
  const context = await f.oauth.context(pending, f.request()); assert.equal(context.synthetic, false); assert.equal(context.scope, 'mws:read');
  assert.equal(context.access, 'SUPER_ADMIN_CENTRAL'); assert.ok(!JSON.stringify(context).includes('fixture-native'));
  const callback = new URL((await f.oauth.consent(pending, f.request(), 'allow')).redirect);
  assert.equal(callback.searchParams.get('state'), f.query.state); assert.equal(callback.searchParams.get('iss'), f.config.issuer);
  const body = f.bodyFor(callback.searchParams.get('code')), token = await f.oauth.exchange(body);
  assert.equal(token.scope, 'mws:read'); assert.ok(!JSON.stringify(token).includes('fixture-native'));
  const grant = await f.oauth.verifyAccessToken(token.access_token); assert.equal(grant.user.id, f.user.id);
  await assert.rejects(f.oauth.exchange(body));
  f.state.session.revokedAt = new Date(); await assert.rejects(f.oauth.verifyAccessToken(token.access_token));
});
test('real OAuth rejects old LAB audience/scope, missing PKCE, changed callback and foreign CSRF before granting access', async () => {
  for (const patch of [{scope: 'lab:preview'}, {scope: 'mws:read mws:write'}, {resource: 'https://mws.example.invalid/chatgpt-lab/mcp'},
    {code_challenge_method: 'plain'}, {redirect_uri: 'https://evil.invalid/'}, {ui_locales: '../bad'}, {actorId: 'admin'}]) {
    const f = workstationFixture(); assert.throws(() => f.oauth.begin({...f.query, ...patch}));
  }
  const f = workstationFixture(), p = f.oauth.begin(f.query);
  await assert.rejects(f.oauth.context({...p, csrf: 'foreign'}, f.request()));
  await assert.rejects(f.oauth.consent({...p, cookie: 'foreign'}, f.request(), 'allow'));
});
test('real grants expire, wrong verifier consumes code, and explicit disconnect revokes the grant', async t => {
  async function linked() {const f = workstationFixture(), p = f.oauth.begin(f.query), c = new URL((await f.oauth.consent(p, f.request(), 'allow')).redirect).searchParams.get('code'); return {f, body: f.bodyFor(c)};}
  await t.test('verifier', async () => {const {f, body} = await linked(); await assert.rejects(f.oauth.exchange({...body, code_verifier: 'y'.repeat(43)})); await assert.rejects(f.oauth.exchange(body));});
  await t.test('expiry', async () => {const {f, body} = await linked(), token = await f.oauth.exchange(body); f.advance(900001); await assert.rejects(f.oauth.verifyAccessToken(token.access_token));});
  await t.test('disconnect', async () => {const {f, body} = await linked(), token = await f.oauth.exchange(body); await f.oauth.disconnect(f.request()); await assert.rejects(f.oauth.verifyAccessToken(token.access_token));});
});
test('explicit server-side actor allowlist retains the primary actor and rejects wildcard, duplicate, malformed and unbounded additions', () => {
  const f = workstationFixture(), config = workstationOAuthConfig({...f.config, additionalActorIds: ['fixture-owner']});
  assert.deepEqual(config.actorIds, ['fixture-actor', 'fixture-owner']); assert.ok(Object.isFrozen(config.actorIds));
  for (const additionalActorIds of [['*'], ['../owner'], ['fixture-actor'], ['owner', 'owner'], [''], 'owner', Array.from({length: 20}, (_, i) => 'actor' + i)]) {
    assert.throws(() => workstationOAuthConfig({...f.config, additionalActorIds}), {code: 'INVALID_CONFIGURATION'});
  }
});
test('an explicitly allowed actual Owner still needs the original native role and live session; no other actor or staff identity gains access', async () => {
  const f = workstationFixture(), config = workstationOAuthConfig({...f.config, additionalActorIds: ['fixture-owner']});
  const authority = createWorkstationAuthority({authenticate: f.authenticate,
    db: {userSession: {findUnique: async () => structuredClone(f.state.session)}}, allowedActorIds: config.actorIds, now: f.now});
  assert.equal((await authority.fromRequest(f.request())).platform, true);
  f.user.id = 'fixture-owner'; f.state.session.userId = f.user.id; f.state.session.user.id = f.user.id;
  f.user.role = 'OWNER'; f.user.isSuperAdmin = false; f.user.platformRole = 'OWNER';
  f.state.session.user.role = 'OWNER'; f.state.session.user.totpEnabled = false;
  const owner = await authority.fromRequest(f.request()); assert.equal(owner.platform, false); assert.equal(owner.identity.userId, 'fixture-owner');
  f.state.session.revokedAt = new Date(); await assert.rejects(authority.verify(owner.identity)); f.state.session.revokedAt = null;
  f.user.role = 'EMPLOYEE'; f.state.session.user.role = 'EMPLOYEE'; await assert.rejects(authority.fromRequest(f.request()));
  f.user.role = 'OWNER'; f.state.session.user.role = 'OWNER'; f.user.id = 'not-allowed'; await assert.rejects(authority.fromRequest(f.request()));
});
test('Owner disconnect revokes only its own grants/codes and cannot cancel another actor exchange in flight', async () => {
  const a = workstationFixture(), b = workstationFixture();
  b.user.id = 'fixture-owner'; b.user.sessionId = 'owner-session'; b.user.role = 'OWNER'; b.user.isSuperAdmin = false; b.user.platformRole = 'OWNER';
  b.state.session.userId = b.user.id; b.state.session.user.id = b.user.id; b.state.session.user.role = 'OWNER'; b.state.session.user.totpEnabled = false;
  const config = workstationOAuthConfig({...a.config, additionalActorIds: [b.user.id]});
  const native = createWorkstationAuthority({allowedActorIds: config.actorIds, now: a.now,
    db: {userSession: {findUnique: async ({where}) => structuredClone(where.id === a.user.sessionId ? a.state.session : b.state.session)}},
    authenticate: (req, res, next) => {
      const user = req.headers.authorization === 'Bearer native-primary' ? a.user : req.headers.authorization === 'Bearer native-owner' ? b.user : null;
      if (!user) return res.status(401).json({error: 'login_required'}); req.user = {...user}; next();
    }});
  let blocked, release, gate = false;
  const entered = new Promise(resolve => {blocked = resolve;}), released = new Promise(resolve => {release = resolve;});
  const oauth = createWorkstationOAuth({config, now: a.now, authority: {...native, verify: async identity => {
    const checked = await native.verify(identity); if (gate && identity.userId === a.user.id) {blocked(); await released;} return checked;
  }}});
  const reqA = {headers: {authorization: 'Bearer native-primary'}}, reqB = {headers: {authorization: 'Bearer native-owner'}};
  const code = async req => {const p = oauth.begin(a.query); return new URL((await oauth.consent(p, req, 'allow')).redirect).searchParams.get('code');};
  const tokenA = await oauth.exchange(a.bodyFor(await code(reqA))), tokenB = await oauth.exchange(a.bodyFor(await code(reqB)));
  const codeB = await code(reqB), codeA = await code(reqA);
  gate = true; const inFlight = oauth.exchange(a.bodyFor(codeA)); await entered;
  await oauth.disconnect(reqB); release(); await inFlight;
  assert.equal((await oauth.verifyAccessToken(tokenA.access_token)).user.id, a.user.id);
  await assert.rejects(oauth.verifyAccessToken(tokenB.access_token)); await assert.rejects(oauth.exchange(a.bodyFor(codeB)));
});
