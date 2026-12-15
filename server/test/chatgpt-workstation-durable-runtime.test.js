import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes, randomUUID, createHash} from 'node:crypto';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import express from 'express';
import {get as httpGet} from 'node:http';
import {createRuntimeRouter} from '../src/integrations/chatgpt-workstation/runtime.js';
import {delegationCryptoFromEnvironment} from '../src/integrations/chatgpt-workstation/delegation-crypto.js';
import {controlledRestore, TARGET, ACK} from '../../ops/backup/restore-controlled.mjs';

const now = '2026-10-22T10:00:00.000Z', notBefore = '2026-10-22T21:00:00.000Z';
const control = () => JSON.stringify({v: 1, serviceId: TARGET.serviceId, epoch: randomUUID(), issuedAt: now, notBefore, enabled: false});
const envFixture = () => ({RENDER_SERVICE_ID: TARGET.serviceId, AUTOMATIC_REPORT_ACTIVATION_CONTROL: control(),
  CHATGPT_WORKSTATION_PUBLIC_ORIGIN: 'https://mws.example.invalid', CHATGPT_WORKSTATION_ALLOWED_ACTOR_ID: 'fixture-actor',
  CHATGPT_WORKSTATION_CLIENT_ID: 'fixture-client', CHATGPT_WORKSTATION_REDIRECT_URI: 'https://chatgpt.com/connector_platform_oauth_redirect',
  CHATGPT_WORKSTATION_DELEGATION_KEY: randomBytes(32).toString('base64url')});

test('default keeps prototype; durable opt-in fails closed locally on missing crypto or schema, without HTTP DDL or app outage', async () => {
  let databaseCalls = 0;
  const db = {userSession: {findUnique: async () => null}, $transaction: async () => {databaseCalls++; throw Error('isolated missing auth schema');}};
  const env = envFixture(), authenticate = (_req, res) => res.status(401).json({error: 'login_required'});
  for (const bad of [{...env, CHATGPT_WORKSTATION_DURABLE_ENABLED: 'typo'},
    {...env, CHATGPT_WORKSTATION_DURABLE_ENABLED: 'true', CHATGPT_WORKSTATION_DELEGATION_KEY: ''},
    {...env, CHATGPT_WORKSTATION_DURABLE_ENABLED: 'true', AUTOMATIC_REPORT_ACTIVATION_CONTROL: ''}]) {
    assert.throws(() => createRuntimeRouter({env: bad, db, authenticate}));
  }
  const app = express(); let prefix = '/prototype';
  app.use(prefix, createRuntimeRouter({env, db, authenticate}));
  app.use('/durable', createRuntimeRouter({env: {...env, CHATGPT_WORKSTATION_DURABLE_ENABLED: 'true'}, db, authenticate}));
  app.get('/health', (_req, res) => res.json({ok: true}));
  assert.equal(databaseCalls, 0);
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    // Host checking is authoritative, so advertise the configured host in this
    // isolated HTTP transport; no service or credential request leaves loopback.
    const get = path => new Promise((resolve, reject) => {
      httpGet(origin + path, {headers: {Host: 'mws.example.invalid'}}, response => {
        let body = ''; response.on('data', chunk => {body += chunk;});
        response.on('end', () => resolve({status: response.statusCode, json: async () => JSON.parse(body)}));
        response.on('error', reject);
      }).on('error', reject);
    });
    const metadataPath = '/.well-known/oauth-authorization-server/chatgpt-workstation';
    const original = await (await get(prefix + metadataPath)).json();
    assert.ok(original.grant_types_supported, JSON.stringify(original));
    assert.deepEqual(original.grant_types_supported, ['authorization_code']);
    const durable = await (await get('/durable' + metadataPath)).json();
    assert.deepEqual(durable.grant_types_supported, ['authorization_code', 'refresh_token']);
    assert.ok(durable.scopes_supported.includes('offline_access')); assert.equal(databaseCalls, 0);
    const query = new URLSearchParams({response_type: 'code', client_id: env.CHATGPT_WORKSTATION_CLIENT_ID,
      redirect_uri: env.CHATGPT_WORKSTATION_REDIRECT_URI, resource: env.CHATGPT_WORKSTATION_PUBLIC_ORIGIN + '/chatgpt-workstation/mcp',
      scope: 'mws:read offline_access', state: 'fixture-state', code_challenge_method: 'S256', code_challenge: 'x'.repeat(43)});
    assert.equal((await get('/durable/chatgpt-workstation/oauth/authorize?' + query)).status, 503);
    assert.equal(databaseCalls, 1);
    assert.equal((await get('/health')).status, 200);
  } finally {server.closeAllConnections(); await new Promise(resolve => server.close(resolve));}
});

test('supported controlled restore rotates the external epoch before any child process and again afterward; old ciphertext stays invalid', async () => {
  const env = envFixture(), old = delegationCryptoFromEnvironment(env).seal({identity: 'isolated old grant'});
  const dir = mkdtempSync(join(tmpdir(), 'mws-delegation-restore-test-')), archive = join(dir, 'input.dump'), bytes = Buffer.from('synthetic archive');
  writeFileSync(archive, bytes); let suspended = false, restores = 0;
  const api = async (method, resource, body) => {
    if (resource.endsWith('/env-vars/AUTOMATIC_REPORT_ACTIVATION_CONTROL')) {
      if (method === 'PUT') env.AUTOMATIC_REPORT_ACTIVATION_CONTROL = body.value;
      return {value: env.AUTOMATIC_REPORT_ACTIVATION_CONTROL};
    }
    if (resource.endsWith('/connection-info')) return {externalConnectionString: `postgresql://myworkstation:synthetic@${TARGET.postgresId}.oregon-postgres.render.com/myworkstation`};
    if (resource === '/postgres/' + TARGET.postgresId) return {id: TARGET.postgresId, owner: {id: TARGET.workspaceId}, databaseName: 'myworkstation', databaseUser: 'myworkstation', version: '18', status: 'available'};
    if (resource.endsWith('/suspend')) {suspended = true; return null;}
    if (resource.endsWith('/instances')) return [];
    if (resource.includes('/deploys?')) return [{deploy: {status: 'live'}}];
    return {id: TARGET.serviceId, ownerId: TARGET.workspaceId, type: 'web_service', autoDeploy: 'no', suspended: suspended ? 'suspended' : 'not_suspended'};
  };
  try {
    const result = await controlledRestore({archive, receipt: {v: 1, serviceId: TARGET.serviceId, postgresId: TARGET.postgresId,
      sourceRevision: 'a'.repeat(40), archiveBytes: bytes.length, archiveSha256: createHash('sha256').update(bytes).digest('hex'), expiresAt: '2026-10-22T11:00:00.000Z'},
      notBefore, execute: true, acknowledge: ACK, api, clock: () => now,
      child: async command => {
        assert.equal(suspended, true);
        assert.throws(() => delegationCryptoFromEnvironment(env).open(old), {status: 401});
        if (command === 'psql') return 'myworkstation|myworkstation|180003\n';
        assert.equal(command, 'pg_restore'); restores++; return '';
      }});
    assert.equal(result.mode, 'RESTORED_SUSPENDED_OFF'); assert.equal(restores, 1);
    assert.throws(() => delegationCryptoFromEnvironment(env).open(old), {status: 401});
    const crypt = delegationCryptoFromEnvironment(env); assert.deepEqual(crypt.open(crypt.seal({fresh: true})), {fresh: true});
    assert.equal(JSON.parse(env.AUTOMATIC_REPORT_ACTIVATION_CONTROL).enabled, false);
  } finally {rmSync(dir, {recursive: true, force: true});}
});
