import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes, createHash} from 'node:crypto';
import {createDelegationRepository} from '../src/integrations/chatgpt-workstation/delegation-repository.js';
import {createDurableWorkstationOAuth} from '../src/integrations/chatgpt-workstation/durable-oauth-service.js';
import {workstationFixture} from '../test-support/chatgpt-workstation-fixture.mjs';
import {createDelegationCrypto} from '../src/integrations/chatgpt-workstation/delegation-crypto.js';
import {consentPage} from '../src/integrations/chatgpt-workstation/consent-page.js';
import express from 'express';
import {exchangeAuthorization, refreshAuthorization} from '@modelcontextprotocol/sdk/client/auth.js';
import {createWorkstationHttpRouter} from '../src/integrations/chatgpt-workstation/http-app.js';

const isolated = () => {try {const u = new URL(process.env.DATABASE_URL); return process.env.NODE_ENV === 'test' &&
  ['localhost', '127.0.0.1', 'postgres'].includes(u.hostname) && /test/i.test(u.pathname);} catch {return false;}};
const digest = token => createHash('sha256').update(token).digest('hex');
const RENEWABLE_SCOPE = 'mws:read';
function cryptoFixture() {
  return createDelegationCrypto({key: randomBytes(32).toString('base64url'), restoreEpoch: randomBytes(24).toString('base64url')});
}
test('dedicated encryption authenticates payload and external restore epoch; no default or shared key fallback', () => {
  const key = randomBytes(32).toString('base64url'), restoreEpoch = randomBytes(24).toString('base64url');
  const crypt = createDelegationCrypto({key, restoreEpoch}), value = {identity: {authorization: 'Bearer fixture-private'}};
  const sealed = crypt.seal(value);
  assert.deepEqual(crypt.open(sealed), value); assert.ok(!sealed.includes('fixture-private'));
  assert.notEqual(crypt.seal(value), sealed);
  assert.throws(() => createDelegationCrypto({key: '', restoreEpoch}));
  assert.throws(() => createDelegationCrypto({key, restoreEpoch: ''}));
  assert.throws(() => createDelegationCrypto({key: key.slice(0, -1) + '/', restoreEpoch}));
  assert.throws(() => createDelegationCrypto({key, restoreEpoch: randomBytes(24).toString('base64url')}).open(sealed), {status: 401});
  assert.throws(() => createDelegationCrypto({key: randomBytes(32).toString('base64url'), restoreEpoch}).open(sealed), {status: 401});
  assert.throws(() => crypt.open(sealed.slice(0, -3) + 'abc'), {status: 401});
  assert.throws(() => crypt.seal({oversized: 'x'.repeat(32769)}), {status: 400});
});
test('durable runtime remains explicitly opt-in and proposed SQL never alters native data', () => {
  const runtime = readFileSync(new URL('../src/integrations/chatgpt-workstation/runtime.js', import.meta.url), 'utf8');
  assert.match(runtime, /CHATGPT_WORKSTATION_DURABLE_ENABLED === 'true'/);
  assert.doesNotMatch(runtime, /executeRaw|CREATE TABLE|chatgpt-delegation.proposed/);
  const sql = readFileSync(new URL('../prisma/chatgpt-delegation.proposed.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /\b(?:ALTER|DROP|UPDATE|DELETE|TRUNCATE)\s+(?:TABLE|FROM|"User|"Store)/i);
  const input = {requestId: 'fixture-request', csrf: 'fixture-csrf', nonce: 'fixture-nonce'};
  assert.match(consentPage(input), /15 λεπτά/); assert.doesNotMatch(consentPage(input), /30 ημέρες/);
  assert.match(consentPage({...input, renewable: true}), /λήξη της αρχικής συνεδρίας/);
});
test('renewal uses the read-only resource scope; additional data or offline scopes are not silently granted', async () => {
  const f = workstationFixture(), crypt = cryptoFixture();
  const service = createDurableWorkstationOAuth({config: f.config, authority: f.authority, repository: {saveRequest: async () => {}, cleanup: async () => {}}, ...crypt, now: f.now});
  assert.deepEqual(service.metadata().scopes_supported, ['mws:read']);
  assert.deepEqual(service.metadata().grant_types_supported, ['authorization_code', 'refresh_token']);
  assert.deepEqual(service.protectedMetadata().scopes_supported, ['mws:read']);
  assert.deepEqual(service.requiredScopes, ['mws:read']);
  assert.ok((await service.begin(f.query)).requestId);
  assert.ok((await service.begin({...f.query, scope: RENEWABLE_SCOPE})).requestId);
  await assert.rejects(service.begin({...f.query, scope: RENEWABLE_SCOPE + ' mws:write'}), {code: 'invalid_request'});
  await assert.rejects(service.begin({...f.query, scope: RENEWABLE_SCOPE + ' offline_access'}), {code: 'invalid_request'});
  assert.throws(() => f.oauth.begin({...f.query, scope: RENEWABLE_SCOPE + ' offline_access'}), {code: 'invalid_request'});
});
test('delegated native JWT expiry still bounds access when its persisted session was extended', async () => {
  const f = workstationFixture(); f.user.exp = Math.floor(f.now() / 1000) + 120;
  const checked = await f.authority.fromRequest(f.request()); assert.equal(checked.expiresAt, f.user.exp * 1000);
  f.advance(120001); await assert.rejects(f.authority.fromRequest(f.request()), {status: 401});
});

test('native PostgreSQL durable OAuth: restart, rotation/replay, native revocation, epoch disconnect and encrypted-only identity', {skip: !isolated()}, async t => {
  const {PrismaClient} = await import('@prisma/client'), admin = new PrismaClient();
  const schema = 'mws_chatgpt_auth';
  let created = false;
  const url = new URL(process.env.DATABASE_URL); url.searchParams.set('schema', 'public');
  const db = new PrismaClient({datasourceUrl: url.toString()});
  try {
    const [existing] = await admin.$queryRawUnsafe("SELECT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='mws_chatgpt_auth') AS present");
    assert.equal(existing.present, false, 'Isolated auth schema must be initially absent');
    const sql = readFileSync(new URL('../prisma/chatgpt-delegation.proposed.sql', import.meta.url), 'utf8').replace(/^--.*$/gm, '');
    for (const statement of sql.split(';').map(x => x.trim()).filter(Boolean)) {await admin.$executeRawUnsafe(statement); created = true;}
    const f = workstationFixture(), crypt = cryptoFixture();
    const backend = () => createDurableWorkstationOAuth({config: f.config, authority: f.authority,
      repository: createDelegationRepository(db, {now: f.now}), ...crypt, now: f.now});
    let service = backend();
    const authorization = async () => {
      const request = await service.begin({...f.query, scope: RENEWABLE_SCOPE}), input = {requestId: request.requestId, csrf: request.csrf, cookie: request.cookie};
      const context = await service.context(input, f.request()); assert.equal(context.renewable, true);
      assert.equal(context.expiresAt, Number(new Date(f.state.session.expiresAt)));
      assert.equal(context.expiresInSeconds, Math.floor((Number(new Date(f.state.session.expiresAt)) - f.now()) / 1000));
      const {redirect} = await service.consent(input, f.request(), 'allow');
      return f.bodyFor(new URL(redirect).searchParams.get('code'));
    };
    const connect = async () => service.exchange(await authorization());
    const refresh = token => service.exchange({grant_type: 'refresh_token', client_id: f.config.clientId, resource: f.config.resource, refresh_token: token});
    await t.test('an existing prototype read token is not upgraded into a renewable grant', async () => {
      const oldRequest = f.oauth.begin(f.query);
      const {redirect} = await f.oauth.consent(oldRequest, f.request(), 'allow');
      const old = await f.oauth.exchange(f.bodyFor(new URL(redirect).searchParams.get('code')));
      assert.equal(old.scope, 'mws:read'); assert.equal(old.refresh_token, undefined);
      await assert.rejects(service.verifyAccessToken(old.access_token), {status: 401});
    });
    await t.test('pending consent and one-use codes survive restart without losing CSRF or PKCE bindings', async () => {
      const request = await service.begin({...f.query, scope: RENEWABLE_SCOPE});
      const input = {requestId: request.requestId, csrf: request.csrf, cookie: request.cookie};
      service = backend();
      await assert.rejects(service.context({...input, csrf: 'a'.repeat(43)}, f.request()), {status: 400});
      await assert.rejects(service.consent({...input, cookie: 'b'.repeat(43)}, f.request(), 'allow'), {status: 400});
      assert.equal((await service.context(input, f.request())).readOnly, true);
      const outcomes = await Promise.allSettled([service.consent(input, f.request(), 'allow'), service.consent(input, f.request(), 'allow')]);
      assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
      const code = new URL(outcomes.find(x => x.status === 'fulfilled').value.redirect).searchParams.get('code');
      service = backend();
      const tokens = await service.exchange(f.bodyFor(code));
      await assert.rejects(service.exchange(f.bodyFor(code)), {status: 400});
      await service.revoke({client_id: f.config.clientId, token: tokens.access_token});
      const wrongVerifier = await authorization();
      await assert.rejects(service.exchange({...wrongVerifier, code_verifier: 'y'.repeat(43)}), {status: 400});
      await assert.rejects(service.exchange(wrongVerifier), {status: 400});
    });
    await t.test('persisted consent and tokens remain bound to original client, redirect and resource across restart', async () => {
      const tokens = await connect(), pendingRequest = await service.begin({...f.query, scope: RENEWABLE_SCOPE});
      for (const change of [{clientId: 'other-fixture-client'}, {redirectUri: 'https://chatgpt.com/connector/oauth/other-fixture'}, {resource: 'https://other.invalid/mcp'}]) {
        const changed = createDurableWorkstationOAuth({config: {...f.config, ...change}, authority: f.authority,
          repository: createDelegationRepository(db, {now: f.now}), ...crypt, now: f.now});
        await assert.rejects(changed.context(pendingRequest, f.request()), {status: 400});
        await assert.rejects(changed.verifyAccessToken(tokens.access_token), {status: 401});
        await assert.rejects(changed.exchange({grant_type: 'refresh_token', client_id: change.clientId || f.config.clientId,
          resource: change.resource || f.config.resource, refresh_token: tokens.refresh_token}), {status: 400});
      }
      assert.equal((await service.verifyAccessToken(tokens.access_token)).user.id, f.user.id);
      await service.revoke({client_id: f.config.clientId, token: tokens.refresh_token});
      await service.consent(pendingRequest, f.request(), 'deny');
    });
    await t.test('pending and code expiry persist across restart and do not silently extend', async () => {
      const request = await service.begin({...f.query, scope: RENEWABLE_SCOPE});
      f.advance(300001); service = backend();
      await assert.rejects(service.context(request, f.request()), {status: 400});
      const code = await authorization(); f.advance(60001); service = backend();
      await assert.rejects(service.exchange(code), {status: 400});
    });
    await t.test('disconnect during native consent rejects the stale actor epoch', async () => {
      const repo = createDelegationRepository(db, {now: f.now});
      service = createDurableWorkstationOAuth({config: f.config, authority: {...f.authority,
        fromRequest: async req => {const checked = await f.authority.fromRequest(req); await repo.disconnect(checked.identity.userId); return checked;}},
        repository: repo, ...crypt, now: f.now});
      const request = await service.begin({...f.query, scope: RENEWABLE_SCOPE});
      await assert.rejects(service.consent(request, f.request(), 'allow'), {status: 400});
      service = backend();
    });
    await t.test('restart and expiry/refresh preserve original authority; storage contains only token hashes and sealed identity', async () => {
      const tokens = await connect(); service = backend();
      const grant = await service.verifyAccessToken(tokens.access_token); assert.equal(grant.user.id, f.user.id);
      const rows = await db.$queryRaw`SELECT "identityEnc" FROM "mws_chatgpt_auth"."ChatgptOAuthGrant"`;
      assert.ok(rows.every(r => !r.identityEnc.includes('fixture-native')));
      const hashes = await db.$queryRaw`SELECT "hash" FROM "mws_chatgpt_auth"."ChatgptOAuthToken"`;
      assert.ok(hashes.every(r => /^[a-f0-9]{64}$/.test(r.hash)));
      f.advance(900001); await assert.rejects(service.verifyAccessToken(tokens.access_token), {status: 401});
      const renewed = await refresh(tokens.refresh_token); assert.equal((await service.verifyAccessToken(renewed.access_token)).user.id, f.user.id);
      await assert.rejects(refresh(tokens.refresh_token), {status: 400});
      await assert.rejects(service.verifyAccessToken(renewed.access_token), {status: 401});
    });
    await t.test('foreign resource is rejected before consuming refresh; concurrent replay revokes the family', async () => {
      const tokens = await connect();
      await assert.rejects(service.exchange({grant_type: 'refresh_token', client_id: f.config.clientId, resource: 'https://foreign.invalid', refresh_token: tokens.refresh_token}), {status: 400});
      const outcomes = await Promise.allSettled([refresh(tokens.refresh_token), refresh(tokens.refresh_token)]);
      assert.ok(outcomes.filter(r => r.status === 'fulfilled').length <= 1);
      for (const result of outcomes) if (result.status === 'fulfilled') await assert.rejects(service.verifyAccessToken(result.value.access_token), {status: 401});
      await assert.rejects(service.verifyAccessToken(tokens.access_token), {status: 401});
    });
    await t.test('native session revocation blocks both access and refresh', async () => {
      const tokens = await connect(); f.state.session.revokedAt = new Date();
      await assert.rejects(service.verifyAccessToken(tokens.access_token)); await assert.rejects(refresh(tokens.refresh_token));
      f.state.session.revokedAt = null;
    });
    await t.test('disconnect is durable and invalidates authorization codes issued before it', async () => {
      const tokens = await connect(), pendingCode = await authorization();
      await service.disconnect(f.request());
      await assert.rejects(service.exchange(pendingCode), {status: 400});
      service = backend();
      await assert.rejects(service.verifyAccessToken(tokens.access_token), {status: 401});
      await assert.rejects(refresh(tokens.refresh_token), {status: 400});
      const fresh = await connect(); assert.equal((await service.verifyAccessToken(fresh.access_token)).user.id, f.user.id);
      await service.revoke({client_id: f.config.clientId, token: fresh.refresh_token});
      await assert.rejects(service.verifyAccessToken(fresh.access_token), {status: 401});
    });
    await t.test('disconnect cannot revoke another actor, and a code cannot recreate an older actor epoch', async () => {
      const repo = createDelegationRepository(db, {now: f.now}), binding = 'other-binding';
      await repo.create({grantId: 'other-grant', actorId: 'other-actor', epoch: 0, binding, identityEnc: 'sealed-other', expiresAt: f.now() + 100000},
        [{hash: digest('other-access'), kind: 'ACCESS', expiresAt: f.now() + 50000}]);
      await service.disconnect(f.request());
      assert.equal((await repo.lookup(digest('other-access'), binding)).actorId, 'other-actor');
      const epoch = await repo.actorEpoch(f.user.id); await repo.disconnect(f.user.id);
      await assert.rejects(repo.create({grantId: 'stale-grant', actorId: f.user.id, epoch, binding, identityEnc: 'sealed-stale', expiresAt: f.now() + 100000}, []), {status: 400});
    });
    await t.test('official SDK exchanges and rotates through actual HTTP; renewable consent and awaited revocation agree', async () => {
      const app = express(), server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
      const origin = 'http://127.0.0.1:' + server.address().port, http = workstationFixture(origin);
      let actual;
      app.use(createWorkstationHttpRouter({config: http.config, authority: http.authority, authenticate: http.authenticate, now: http.now,
        definitions: [], createSession: async () => {throw Error('unused');}, listStores: async () => [], buildFile: async () => {throw Error('unused');},
        oauthFactory: options => (actual = createDurableWorkstationOAuth({...options,
          repository: createDelegationRepository(db, {now: http.now}), ...crypt})),
      }));
      try {
        const authorize = await fetch(origin + '/chatgpt-workstation/oauth/authorize?' + new URLSearchParams({...http.query, scope: RENEWABLE_SCOPE}));
        assert.equal(authorize.status, 200);
        const html = await authorize.text(); assert.match(html, /λήξη της αρχικής συνεδρίας/); assert.doesNotMatch(html, /15 λεπτά/);
        const unauthenticated = await fetch(origin + '/chatgpt-workstation/mcp', {method: 'POST',
          headers: {'Content-Type': 'application/json', Accept: 'application/json, text/event-stream'},
          body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-03-26', capabilities: {}, clientInfo: {name: 'read-scope-fixture', version: '1'}}})});
        assert.equal(unauthenticated.status, 401);
        assert.match(unauthenticated.headers.get('www-authenticate'), /scope="mws:read"/);
        assert.doesNotMatch(unauthenticated.headers.get('www-authenticate'), /offline_access/);
        const resource = await (await fetch(origin + '/.well-known/oauth-protected-resource/chatgpt-workstation/mcp')).json();
        assert.deepEqual(resource.scopes_supported, ['mws:read']);
        const input = JSON.parse(html.match(/const binding=(\{[^}]+\});/)[1]);
        const headers = {'Content-Type': 'application/json', Origin: origin, Authorization: 'Bearer fixture-native', Cookie: authorize.headers.get('set-cookie').split(';')[0]};
        const response = await fetch(origin + '/chatgpt-workstation/oauth/consent', {method: 'POST', headers, body: JSON.stringify({...input, decision: 'allow'})});
        assert.equal(response.status, 200); const code = new URL((await response.json()).redirect).searchParams.get('code');
        const metadata = await (await fetch(origin + '/.well-known/oauth-authorization-server/chatgpt-workstation')).json();
        assert.ok(metadata.grant_types_supported.includes('refresh_token'));
        assert.deepEqual(metadata.scopes_supported, ['mws:read']);
        const clientInformation = {client_id: http.config.clientId, token_endpoint_auth_method: 'none'};
        const token = await exchangeAuthorization(new URL(http.config.issuer), {metadata, clientInformation,
          authorizationCode: code, codeVerifier: http.bodyFor(code).code_verifier, redirectUri: http.config.redirectUri, resource: new URL(http.config.resource)});
        assert.equal(token.scope, 'mws:read'); assert.ok(token.refresh_token);
        http.advance(900001);
        const renewed = await refreshAuthorization(new URL(http.config.issuer), {metadata, clientInformation, refreshToken: token.refresh_token, resource: new URL(http.config.resource)});
        assert.equal(renewed.scope, 'mws:read');
        assert.notEqual(renewed.refresh_token, token.refresh_token);
        assert.equal((await actual.verifyAccessToken(renewed.access_token)).user.id, http.user.id);
        const scopedRequest = scope => fetch(origin + '/chatgpt-workstation/oauth/token', {method: 'POST',
          headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({
            grant_type: 'refresh_token', client_id: http.config.clientId, resource: http.config.resource,
            refresh_token: renewed.refresh_token, scope})});
        assert.equal((await scopedRequest('mws:write')).status, 400);
        const scopedResponse = await scopedRequest('mws:read'); assert.equal(scopedResponse.status, 200);
        const scoped = await scopedResponse.json(); assert.equal(scoped.scope, 'mws:read');
        assert.notEqual(scoped.refresh_token, renewed.refresh_token);
        assert.equal((await actual.verifyAccessToken(scoped.access_token)).user.id, http.user.id);
        const revoked = await fetch(origin + '/chatgpt-workstation/oauth/revoke', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'},
          body: new URLSearchParams({client_id: http.config.clientId, token: scoped.refresh_token})});
        assert.equal(revoked.status, 200); await assert.rejects(actual.verifyAccessToken(renewed.access_token), {status: 401});
      } finally {server.closeAllConnections(); await new Promise(resolve => server.close(resolve));}
    });
    await t.test('bounded cleanup retains active replay evidence, actor epochs and other bindings', async () => {
      const repo = createDelegationRepository(db, {now: f.now}); service = backend();
      const tokens = await connect();
      const [row] = await db.$queryRaw`SELECT "binding" FROM "mws_chatgpt_auth"."ChatgptOAuthGrant" WHERE "id" IN
        (SELECT "grantId" FROM "mws_chatgpt_auth"."ChatgptOAuthToken" WHERE "hash"=${digest(tokens.access_token)})`;
      const epoch = await repo.actorEpoch(f.user.id), renewed = await refresh(tokens.refresh_token);
      for (let i = 0; i < 20; i++) {
        const result = await repo.cleanup(row.binding); assert.ok(result.grants <= 1); assert.ok(result.requests <= 1);
      }
      assert.equal(await repo.actorEpoch(f.user.id), epoch);
      assert.equal((await service.verifyAccessToken(renewed.access_token)).user.id, f.user.id);
      assert.ok(await repo.lookup(digest('other-access'), 'other-binding'));
      await assert.rejects(refresh(tokens.refresh_token), {status: 400});
      await assert.rejects(service.verifyAccessToken(renewed.access_token), {status: 401});
      await repo.cleanup(row.binding);
      await assert.rejects(repo.cleanup(row.binding, 100000), {status: 400});
    });
    await t.test('disconnect during the final native check withholds the newly issued token response', async () => {
      const repo = createDelegationRepository(db, {now: f.now}); let revoke = false, opens = 0;
      service = createDurableWorkstationOAuth({config: f.config, authority: f.authority, repository: repo, ...crypt, now: f.now,
        open: async value => {const identity = crypt.open(value); if (revoke && ++opens === 3) await repo.disconnect(f.user.id); return identity;}});
      const code = await authorization(); revoke = true; opens = 0;
      await assert.rejects(service.exchange(code), {status: 401});
    });
  } finally {await db.$disconnect(); if (created) await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await admin.$disconnect();}
});
