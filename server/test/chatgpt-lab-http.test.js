import test from 'node:test';
import assert from 'node:assert/strict';
import {Script} from 'node:vm';
import {request as httpRequest} from 'node:http';
import express from 'express';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {createLabHttpRouter} from '../src/integrations/chatgpt-lab/http-app.js';
import {installChatgptLab} from '../src/chatgpt-lab-bootstrap.js';
import {fixture} from '../test-support/chatgpt-lab-fixture.mjs';

async function host(t) {
  const app = express();
  // Match the existing host's prior JSON parser, including chunked input handling.
  app.use(express.json({limit: '12mb'}));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => {server.closeAllConnections(); server.close(resolve);}));
  const origin = `http://127.0.0.1:${server.address().port}`, f = fixture(origin);
  const authenticate = (req, res, next) => {
    if (req.get('authorization') !== 'Bearer fixture-session') return res.status(401).json({error: 'login_required'});
    req.user = f.user; next();
  };
  app.use(createLabHttpRouter({config: f.config, authority: f.authority, authenticate, now: f.now}));
  app.get('/unrelated', (_req, res) => res.json({unchanged: true}));
  async function authorize() {
    const response = await fetch(`${origin}/chatgpt-lab/oauth/authorize?${new URLSearchParams(f.query)}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const cookie = response.headers.get('set-cookie').split(';')[0];
    const html = await response.text();
    const binding = JSON.parse(html.match(/const binding=(.*);/)[1]);
    // Validate the actual generated consent JavaScript, including template escapes.
    new Script(html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
    const headers = {'Content-Type': 'application/json', Origin: origin, Authorization: 'Bearer fixture-session', Cookie: cookie};
    const context = await fetch(`${origin}/chatgpt-lab/oauth/context`, {method: 'POST', headers, body: JSON.stringify(binding)});
    assert.equal(context.status, 200); assert.equal((await context.json()).displayName, 'Fictional Owner');
    const consent = await fetch(`${origin}/chatgpt-lab/oauth/consent`, {method: 'POST', headers, body: JSON.stringify({...binding, decision: 'allow'})});
    assert.equal(consent.status, 200);
    const callback = new URL((await consent.json()).redirect);
    assert.equal(callback.searchParams.get('iss'), f.config.issuer);
    const token = await fetch(`${origin}/chatgpt-lab/oauth/token`, {method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(f.bodyFor(callback.searchParams.get('code')))});
    assert.equal(token.status, 200);
    assert.equal(token.headers.get('cache-control'), 'no-store');
    return (await token.json()).access_token;
  }
  return {origin, f, authorize};
}

test('real HTTP OAuth and official SDK initialize/list/call/read/revoke flow', async t => {
  const h = await host(t);
  h.f.query.ui_locales = 'en-US'; // Exact optional hint observed from ChatGPT.
  const metadata = await fetch(`${h.origin}/.well-known/oauth-authorization-server/chatgpt-lab`).then(r => r.json());
  assert.equal(metadata.issuer, h.f.config.issuer);
  const resource = await fetch(h.f.config.protectedMetadata).then(r => r.json());
  assert.equal(resource.resource, h.f.config.resource);
  const missing = await fetch(h.f.config.resource, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'});
  assert.equal(missing.status, 401); assert.match(missing.headers.get('www-authenticate'), /oauth-protected-resource/); await missing.text();
  const token = await h.authorize();
  const client = new Client({name: 'isolated-lab-test', version: '1.0.0'});
  const transport = new StreamableHTTPClientTransport(new URL(h.f.config.resource), {requestInit: {headers: {Authorization: `Bearer ${token}`}}});
  t.after(() => client.close());
  await client.connect(transport);
  const tools = (await client.listTools()).tools;
  assert.equal(tools.length, 3);
  assert.match(tools[0].description, /authorized LAB connection/);
  assert.deepEqual(tools[0]._meta.securitySchemes, [{type: 'oauth2', scopes: ['lab:preview']}]);
  const status = await client.callTool({name: 'lab_connection_status', arguments: {}});
  assert.equal(status.structuredContent.accountLinkingImplemented, true);
  assert.equal(status.structuredContent.financialWritesEnabled, false);
  const preview = await client.callTool({name: 'lab_preview_bank_rows', arguments: {fixtureId: 'synthetic-bank-v1'}});
  assert.deepEqual(preview.structuredContent.rows.map(r => r.status), ['MATCHED', 'EXCLUDED', 'PENDING', 'INVALID', 'DUPLICATE', 'DUPLICATE']);
  const saved = await client.callTool({name: 'lab_get_preview', arguments: {previewId: preview.structuredContent.previewId}});
  assert.deepEqual(saved.structuredContent, preview.structuredContent);
  const injection = await client.callTool({name: 'lab_preview_bank_rows', arguments: {fixtureId: 'synthetic-bank-v1', storeId: 'other-store'}});
  assert.equal(injection.isError, true);
  const revoke = await fetch(`${h.origin}/chatgpt-lab/oauth/revoke`, {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({client_id: h.f.config.clientId, token})});
  assert.equal(revoke.status, 200); await revoke.text();
  await assert.rejects(client.listTools());
});

test('HTTP origin/Host/CSRF/method/size protections and unrelated routes', async t => {
  const h = await host(t);
  const unknown = await fetch(`${h.origin}/unrelated`, {headers: {Origin: 'https://other.invalid'}});
  assert.equal(unknown.status, 200); assert.equal((await unknown.json()).unchanged, true);
  for (const [path, options, expected] of [
    ['/chatgpt-lab/oauth/context', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: 'https://evil.invalid'}, body: '{}'}, 403],
    ['/chatgpt-lab/oauth/context', {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer fixture-session'}, body: '{}'}, 403],
    ['/chatgpt-lab/oauth/context', {}, 405], ['/chatgpt-lab/mcp', {}, 405],
    ['/chatgpt-lab/oauth/token', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({padding: 'x'.repeat(20_000)})}, 413],
  ]) {
    const response = await fetch(h.origin + path, options); assert.equal(response.status, expected, JSON.stringify({path, headers: options.headers})); await response.text();
  }
  // Node's fetch normalizes Host. Send the actual hostile header over HTTP.
  const hostile = await new Promise((resolve, reject) => {
    const req = httpRequest(h.origin + '/.well-known/oauth-authorization-server/chatgpt-lab', {headers: {Host: 'attacker.invalid'}}, res => {
      res.resume(); res.on('end', () => resolve(res.statusCode));
    }); req.on('error', reject); req.end();
  });
  assert.equal(hostile, 403);
  const chunked = await new Promise((resolve, reject) => {
    const req = httpRequest(h.origin + '/chatgpt-lab/oauth/token', {method: 'POST', headers: {'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked'}}, res => {
      res.resume(); res.on('end', () => resolve(res.statusCode));
    }); req.on('error', reject); req.write(JSON.stringify({padding: 'x'.repeat(20_000)})); req.end();
  });
  assert.equal(chunked, 413);
  const noSession = await fetch(`${h.origin}/chatgpt-lab/oauth/context`, {method: 'POST', headers: {'Content-Type': 'application/json', Origin: h.origin}, body: '{}'});
  assert.equal(noSession.status, 401); await noSession.text();
});

test('enabled bootstrap loads the actual SDK router with mandatory authority configuration', async () => {
  const f = fixture(); let mounted;
  const env = {CHATGPT_LAB_PREVIEW_ENABLED: 'true', CHATGPT_LAB_PUBLIC_ORIGIN: f.config.publicOrigin,
    CHATGPT_LAB_ALLOWED_ACTOR_ID: f.config.actorId, CHATGPT_LAB_CLIENT_ID: f.config.clientId, CHATGPT_LAB_REDIRECT_URI: f.config.redirectUri};
  const result = await installChatgptLab({use: router => {mounted = router;}}, {env, db: f.db, authenticate: (_req, _res, next) => next(), checkEntitlement: async () => true});
  assert.deepEqual(result, {enabled: true}); assert.equal(typeof mounted, 'function');
  const insecure = {...env, CHATGPT_LAB_PUBLIC_ORIGIN: 'http://127.0.0.1:8080'};
  assert.equal((await installChatgptLab({use: () => assert.fail('must not mount')}, {env: insecure, db: f.db, authenticate: () => {}, checkEntitlement: async () => true})).enabled, false);
});
