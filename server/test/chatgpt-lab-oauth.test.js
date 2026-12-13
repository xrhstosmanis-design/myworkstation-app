import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../test-support/chatgpt-lab-fixture.mjs';
import {LAB_BINDING} from '../src/integrations/chatgpt-lab/authority.js';
import {createLabOAuth, labOAuthConfig, LAB_SCOPE} from '../src/integrations/chatgpt-lab/oauth-service.js';
import {installChatgptLab} from '../src/chatgpt-lab-bootstrap.js';


const rejected = (operation, code) => assert.rejects(operation, error => error.code === code);

test('OAuth metadata, explicit consent, PKCE exchange and resource-scoped token', async () => {
  const f = fixture();
  assert.deepEqual(f.oauth.metadata().code_challenge_methods_supported, ['S256']);
  assert.deepEqual(f.oauth.metadata().grant_types_supported, ['authorization_code']);
  assert.equal(f.oauth.protectedMetadata().resource, f.config.resource);
  const pending = f.oauth.begin(f.query);
  assert.equal((await f.oauth.context(pending, f.user)).syntheticOnly, true);
  const url = new URL((await f.oauth.consent(pending, f.user, 'allow')).redirect);
  assert.equal(url.origin, 'https://chatgpt.com');
  assert.equal(url.searchParams.get('iss'), f.config.issuer);
  assert.equal(url.searchParams.get('state'), f.query.state);
  const result = await f.oauth.exchange(f.bodyFor(url.searchParams.get('code')));
  assert.equal(result.expires_in, 900);
  assert.equal(result.refresh_token, undefined);
  const principal = await f.oauth.verifyAccessToken(result.access_token);
  assert.equal(principal.storeId, LAB_BINDING.storeId);
  assert.equal(principal.subject, f.user.id);
  await rejected(() => f.oauth.verifyAccessToken('an-existing-app-JWT'), 'invalid_token');
});

test('client, redirect, resource, scope, plain challenge and unknown fields are rejected', async () => {
  const f = fixture();
  for (const patch of [{client_id: 'other'}, {redirect_uri: 'https://evil.invalid'}, {resource: 'other'}, {scope: 'payments:write'},
    {code_challenge_method: 'plain'}, {code_challenge: 'short'}, {state: ''}, {secret: 'unexpected'}]) {
    assert.throws(() => f.oauth.begin({...f.query, ...patch}), {code: 'invalid_request'});
  }
  const code = await f.code();
  for (const patch of [{client_id: 'other'}, {resource: 'other'}, {redirect_uri: 'https://evil.invalid'}, {grant_type: 'refresh_token'}]) {
    await rejected(() => f.oauth.exchange({...f.bodyFor(code), ...patch}), 'invalid_grant');
  }
});

test('ChatGPT ui_locales is an optional bounded hint, never an authorization input', async () => {
  for (const locale of ['en-US', 'el-GR en-US', 'zh-Hant-TW']) {
    const f = fixture();
    const pending = f.oauth.begin({...f.query, ui_locales: locale});
    const url = new URL((await f.oauth.consent(pending, f.user, 'allow')).redirect);
    assert.equal(url.searchParams.get('state'), f.query.state);
    assert.equal(url.searchParams.has('ui_locales'), false);
    const token = (await f.oauth.exchange(f.bodyFor(url.searchParams.get('code')))).access_token;
    assert.equal((await f.oauth.verifyAccessToken(token)).storeId, LAB_BINDING.storeId);
  }
  const f = fixture();
  for (const locale of ['', null, ['en-US'], {locale: 'en-US'}, 'en_US', 'en-US\n', 'x'.repeat(129), Array(9).fill('en').join(' ')]) {
    assert.throws(() => f.oauth.begin({...f.query, ui_locales: locale}), {code: 'invalid_request'});
  }
  for (const patch of [{client_id: 'other'}, {redirect_uri: 'https://evil.invalid'}, {resource: 'other'},
    {scope: 'payments:write'}, {code_challenge_method: 'plain'}, {unknown: 'unexpected'}]) {
    assert.throws(() => f.oauth.begin({...f.query, ui_locales: 'en-US', ...patch}), {code: 'invalid_request'});
  }
});

test('wrong verifier consumes code; concurrent correct exchanges have one winner', async () => {
  const f = fixture(); const code = await f.code();
  await rejected(() => f.oauth.exchange({...f.bodyFor(code), code_verifier: 'y'.repeat(43)}), 'invalid_grant');
  await rejected(() => f.oauth.exchange(f.bodyFor(code)), 'invalid_grant');
  const next = await f.code();
  const results = await Promise.allSettled([f.oauth.exchange(f.bodyFor(next)), f.oauth.exchange(f.bodyFor(next))]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
});

test('cookie/CSRF, one-time consent, denial callback and pending expiry', async () => {
  const f = fixture(); const p = f.oauth.begin(f.query);
  await rejected(() => f.oauth.context({...p, csrf: 'wrong'}, f.user), 'invalid_request');
  await rejected(() => f.oauth.context({...p, cookie: 'wrong'}, f.user), 'invalid_request');
  const denial = new URL((await f.oauth.consent(p, f.user, 'deny')).redirect);
  assert.equal(denial.searchParams.get('error'), 'access_denied');
  assert.equal(denial.searchParams.get('iss'), f.config.issuer);
  await rejected(() => f.oauth.consent(p, f.user, 'allow'), 'invalid_request');
  const expired = f.oauth.begin(f.query); f.advance(300_000);
  await rejected(() => f.oauth.context(expired, f.user), 'invalid_request');
});

test('code/token expiry, revocation, session version and entitlement are rechecked', async t => {
  await t.test('code expiry', async () => {const f = fixture(); const code = await f.code(); f.advance(60_000); await rejected(() => f.oauth.exchange(f.bodyFor(code)), 'invalid_grant');});
  for (const [label, mutate] of [
    ['token expiry', f => f.advance(900_000)], ['revoked session', f => {f.state.session.revokedAt = new Date();}],
    ['version changed', f => {f.state.session.user.sessionVersion++;}], ['module removed', f => {f.state.entitled = false;}],
    ['role removed', f => {f.state.session.user.role = 'EMPLOYEE';}], ['LAB inactive', f => {f.state.store.active = false;}],
  ]) await t.test(label, async () => {const f = fixture(); const result = await f.oauth.exchange(f.bodyFor(await f.code())); mutate(f); await rejected(() => f.oauth.verifyAccessToken(result.access_token), 'invalid_token');});
  const f = fixture(); const token = (await f.oauth.exchange(f.bodyFor(await f.code()))).access_token;
  f.oauth.revoke({client_id: f.config.clientId, token});
  await rejected(() => f.oauth.verifyAccessToken(token), 'invalid_token');
});

test('disconnect prevents an in-flight exchange from resurrecting a grant', async () => {
  const f = fixture(); const code = await f.code();
  let resume; const gate = new Promise(resolve => {resume = resolve;});
  const verify = f.authority.verify;
  f.authority.verify = async identity => {await gate; return verify(identity);};
  const exchange = f.oauth.exchange(f.bodyFor(code));
  await f.oauth.disconnect(f.user);
  resume();
  await rejected(() => exchange, 'invalid_grant');
});

test('disconnect prevents in-flight consent and clears existing grants', async () => {
  const f = fixture(); const token = (await f.oauth.exchange(f.bodyFor(await f.code()))).access_token;
  const p = f.oauth.begin(f.query); let resume, first = true;
  const gate = new Promise(resolve => {resume = resolve;}); const fromRequest = f.authority.fromRequest;
  f.authority.fromRequest = async user => {if (first) {first = false; await gate;} return fromRequest(user);};
  const consent = f.oauth.consent(p, f.user, 'allow');
  await f.oauth.disconnect(f.user); resume();
  await rejected(() => consent, 'invalid_request');
  await rejected(() => f.oauth.verifyAccessToken(token), 'invalid_token');
});

test('exact LAB identity and real account authority, not claimed role, control consent', async t => {
  for (const [name, mutate] of [
    ['different user', f => {f.user.id = 'other';}], ['staff', f => {f.user.staffAccess = true;}],
    ['support', f => {f.user.supportContext = {};}], ['operator', f => {f.user.tokenType = 'STORE_OPERATOR';}],
    ['missing MFA', f => {f.state.session.user.totpEnabled = false;}], ['wrong actual role', f => {f.state.session.user.role = 'OWNER';}],
    ['wrong store id', f => {f.state.store.id = 'other';}], ['wrong company id', f => {f.state.store.company.id = 'other';}],
    ['renamed LAB', f => {f.state.store.name = 'A real store';}], ['password change', f => {f.state.session.user.mustChangePassword = true;}],
  ]) await t.test(name, async () => {const f = fixture(); mutate(f); await assert.rejects(f.oauth.context(f.oauth.begin(f.query), f.user));});
});

test('database outage is unavailable, not a valid token or a leaked query', async () => {
  const f = fixture(); const token = (await f.oauth.exchange(f.bodyFor(await f.code()))).access_token;
  f.db.userSession.findUnique = async () => {throw new Error('private database details');};
  await rejected(() => f.oauth.verifyAccessToken(token), 'temporarily_unavailable');
});

test('restart invalidates tokens; pending and active grant storage are bounded', async () => {
  const f = fixture(); const token = (await f.oauth.exchange(f.bodyFor(await f.code()))).access_token;
  const restarted = createLabOAuth({config: f.config, authority: f.authority, now: f.now});
  await rejected(() => restarted.verifyAccessToken(token), 'invalid_token');
  const capped = fixture(); for (let i = 0; i < 40; i++) capped.oauth.begin(capped.query);
  assert.throws(() => capped.oauth.begin(capped.query), {code: 'temporarily_unavailable'});
  const grants = fixture(); for (let i = 0; i < 8; i++) await grants.oauth.exchange(grants.bodyFor(await grants.code()));
  await rejected(async () => grants.oauth.exchange(grants.bodyFor(await grants.code())), 'temporarily_unavailable');
});

test('ordinary startup does not load SDK or register routes; bad config is isolated', async () => {
  let loaded = 0, mounted = 0;
  const app = {use: () => {mounted++;}};
  const load = async () => {loaded++; throw new Error('private failure');};
  assert.deepEqual(await installChatgptLab(app, {env: {}, load}), {enabled: false});
  assert.equal(loaded, 0); assert.equal(mounted, 0);
  assert.equal((await installChatgptLab(app, {env: {CHATGPT_LAB_PREVIEW_ENABLED: 'true'}, load})).reason, 'configuration_required');
  const env = {CHATGPT_LAB_PREVIEW_ENABLED: 'true', CHATGPT_LAB_PUBLIC_ORIGIN: 'x', CHATGPT_LAB_ALLOWED_ACTOR_ID: 'x', CHATGPT_LAB_CLIENT_ID: 'x', CHATGPT_LAB_REDIRECT_URI: 'x'};
  assert.deepEqual(await installChatgptLab(app, {env, load}), {enabled: false, reason: 'configuration_rejected'});
  assert.equal(mounted, 0);
});

test('only canonical HTTPS public origins and exact approved callback URLs configure production', () => {
  const valid = {publicOrigin: 'https://lab.example.invalid', actorId: 'fixture-owner', clientId: 'fixture-client', redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect'};
  for (const patch of [{publicOrigin: 'http://127.0.0.1:8080'}, {publicOrigin: 'https://lab.example.invalid/path'},
    {redirectUri: 'https://chatgpt.com.attacker.invalid/connector_platform_oauth_redirect'},
    {redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect?next=https://evil.invalid'}, {actorId: ''}]) {
    assert.throws(() => labOAuthConfig({...valid, ...patch}));
  }
});

test('an actual LAB owner can consent without impersonating a Super Admin', async () => {
  const f = fixture();
  Object.assign(f.state.session.user, {role: 'OWNER', companyId: LAB_BINDING.companyId, totpEnabled: false});
  Object.assign(f.user, {platformRole: 'OWNER', isSuperAdmin: false, companyId: LAB_BINDING.companyId});
  const token = (await f.oauth.exchange(f.bodyFor(await f.code()))).access_token;
  assert.equal((await f.oauth.verifyAccessToken(token)).subject, f.user.id);
});
