import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID, randomBytes, createCipheriv, createDecipheriv, createHash} from 'node:crypto';
import {createDelegationRepository} from '../src/integrations/chatgpt-workstation/delegation-repository.js';
import {createDurableWorkstationOAuth} from '../src/integrations/chatgpt-workstation/durable-oauth-service.js';
import {workstationFixture} from '../test-support/chatgpt-workstation-fixture.mjs';

const isolated = () => {try {const u = new URL(process.env.DATABASE_URL); return process.env.NODE_ENV === 'test' &&
  ['localhost', '127.0.0.1', 'postgres'].includes(u.hostname) && /test/i.test(u.pathname);} catch {return false;}};
const digest = token => createHash('sha256').update(token).digest('hex');
function cryptoFixture() {
  const key = randomBytes(32);
  return {
    seal(value) {const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
      const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');},
    open(value) {const bytes = Buffer.from(value, 'base64'), decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(12, 28)); return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());},
  };
}
test('durable candidate stays disconnected from runtime and proposed SQL never alters native data', () => {
  const runtime = readFileSync(new URL('../src/integrations/chatgpt-workstation/runtime.js', import.meta.url), 'utf8');
  assert.doesNotMatch(runtime, /durable-oauth|delegation-repository|chatgpt-delegation/);
  const sql = readFileSync(new URL('../prisma/chatgpt-delegation.proposed.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /\b(?:ALTER|DROP|UPDATE|DELETE|TRUNCATE)\s+(?:TABLE|FROM|"User|"Store)/i);
});

test('native PostgreSQL durable OAuth: restart, rotation/replay, native revocation, epoch disconnect and encrypted-only identity', {skip: !isolated()}, async t => {
  const {PrismaClient} = await import('@prisma/client'), admin = new PrismaClient();
  const schema = 'chatgpt_delegation_test_' + randomUUID().replaceAll('-', '');
  const url = new URL(process.env.DATABASE_URL); url.searchParams.set('schema', schema);
  const db = new PrismaClient({datasourceUrl: url.toString()});
  try {
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    const sql = readFileSync(new URL('../prisma/chatgpt-delegation.proposed.sql', import.meta.url), 'utf8').replace(/^--.*$/gm, '');
    for (const statement of sql.split(';').map(x => x.trim()).filter(Boolean)) await db.$executeRawUnsafe(statement);
    const f = workstationFixture(), crypt = cryptoFixture();
    const backend = () => createDurableWorkstationOAuth({config: f.config, authority: f.authority,
      repository: createDelegationRepository(db, {now: f.now}), ...crypt, now: f.now});
    let service = backend();
    const authorization = async () => {
      const request = service.begin(f.query), input = {requestId: request.requestId, csrf: request.csrf, cookie: request.cookie};
      const context = await service.context(input, f.request()); assert.equal(context.renewable, true);
      const {redirect} = await service.consent(input, f.request(), 'allow');
      return f.bodyFor(new URL(redirect).searchParams.get('code'));
    };
    const connect = async () => service.exchange(await authorization());
    const refresh = token => service.exchange({grant_type: 'refresh_token', client_id: f.config.clientId, resource: f.config.resource, refresh_token: token});
    await t.test('restart and expiry/refresh preserve original authority; storage contains only token hashes and sealed identity', async () => {
      const tokens = await connect(); service = backend();
      const grant = await service.verifyAccessToken(tokens.access_token); assert.equal(grant.user.id, f.user.id);
      const rows = await db.$queryRaw`SELECT "identityEnc" FROM "ChatgptOAuthGrant"`;
      assert.ok(rows.every(r => !r.identityEnc.includes('fixture-native')));
      const hashes = await db.$queryRaw`SELECT "hash" FROM "ChatgptOAuthToken"`;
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
  } finally {await db.$disconnect(); await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await admin.$disconnect();}
});
