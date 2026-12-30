import {TERMS_VERSION} from '../src/integrations/claude-workstation/store-controls.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import express from 'express';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {claudeWorkstationConfig, CLAUDE_REDIRECT_URIS} from '../src/integrations/claude-workstation/config.js';
import {createClaudeWorkstationRouter} from '../src/integrations/claude-workstation/http-app.js';

const verifier = 'q'.repeat(64), challenge = createHash('sha256').update(verifier).digest('base64url');

async function host(t) {
  const app = express();
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => {server.closeAllConnections(); server.close(resolve);}));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const config = claudeWorkstationConfig({publicOrigin: origin, nativeOrigin: 'http://127.0.0.1:1'}, {allowInsecureLoopback: true});
  const identity = kind => ({userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer native-' + kind});
  const authority = {
    fromAuthorization: async a => {
      const kind = a === 'Bearer native-OWNER' ? 'OWNER' : a === 'Bearer native-STAFF' ? 'STAFF' : null;
      if (!kind) throw Object.assign(Error('x'), {status: 401, code: 'MWS_SESSION_REVOKED'});
      return {kind, displayName: 'Δοκιμή', expiresAt: Date.now() + 3600_000, identity: identity(kind)};
    },
    verify: async id => authority.fromAuthorization(id.authorization),
  };
  const nativeCalls = [];
  const native = async (grant, request) => {nativeCalls.push({grant, request});
    if (request.path === '/api/stores') return {ok: true, status: 200, data: [{id: 'st1', name: 'LAB'}]};
    if (request.path === '/api/backoffice-staff/me') return {ok: true, status: 200, data: {username: 'partner', stores: [{id: 'st1', name: 'LAB', profile: 'PARTNER', capabilities: ['sales.read']}]}};
    return {ok: false, status: 403, message: 'Δεν υπάρχει δικαίωμα.'};
  };
  app.use(createClaudeWorkstationRouter({config, authority, native}));
  app.get('/unrelated', (_req, res) => res.json({unchanged: true}));

  async function connect(kind) {
    const reg = await fetch(origin + '/claude-workstation/oauth/register', {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({redirect_uris: [CLAUDE_REDIRECT_URIS[0]], client_name: 'Claude', token_endpoint_auth_method: 'none'})});
    assert.equal(reg.status, 201); const client = await reg.json();
    const query = new URLSearchParams({response_type: 'code', client_id: client.client_id, redirect_uri: CLAUDE_REDIRECT_URIS[0],
      code_challenge: challenge, code_challenge_method: 'S256', state: 'abc', scope: 'mws', resource: config.resource});
    const page = await fetch(origin + '/claude-workstation/oauth/authorize?' + query);
    assert.equal(page.status, 200);
    const html = await page.text(); assert.match(html, /Σύνδεση του Claude με το MyWorkStation/);
    const cookie = page.headers.get('set-cookie').split(';')[0];
    const binding = JSON.parse(html.match(/\)\((\{"requestId".*?\})\);<\/script>/)[1]);
    const headers = {'Content-Type': 'application/json', Origin: origin, Cookie: cookie, Authorization: 'Bearer native-' + kind};
    const ctx = await fetch(origin + '/claude-workstation/oauth/context', {method: 'POST', headers, body: JSON.stringify(binding)});
    assert.equal((await ctx.json()).kind, kind);
    const foreign = await fetch(origin + '/claude-workstation/oauth/consent', {method: 'POST', headers: {...headers, Origin: 'https://evil.example'}, body: JSON.stringify({...binding, decision: 'allow'})});
    assert.equal(foreign.status, 403);
    // Όροι χρήσης 30/12/2026: χωρίς αποδοχή της τρέχουσας έκδοσης η σύνδεση δεν ολοκληρώνεται.
    const noTerms = await fetch(origin + '/claude-workstation/oauth/consent', {method: 'POST', headers, body: JSON.stringify({...binding, decision: 'allow'})});
    assert.equal(noTerms.status, 400);
    const consent = await fetch(origin + '/claude-workstation/oauth/consent', {method: 'POST', headers, body: JSON.stringify({...binding, decision: 'allow', terms: TERMS_VERSION})});
    const redirect = new URL((await consent.json()).redirect);
    assert.equal(redirect.searchParams.get('state'), 'abc');
    const token = await fetch(origin + '/claude-workstation/oauth/token', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({grant_type: 'authorization_code', code: redirect.searchParams.get('code'), client_id: client.client_id,
        redirect_uri: CLAUDE_REDIRECT_URIS[0], code_verifier: verifier, resource: config.resource})});
    assert.equal(token.status, 200);
    return (await token.json()).access_token;
  }
  return {origin, config, connect, nativeCalls};
}

test('discovery metadata and 401 challenge point Claude to OAuth', async t => {
  const h = await host(t);
  const as = await (await fetch(h.origin + '/.well-known/oauth-authorization-server/claude-workstation')).json();
  assert.equal(as.registration_endpoint, h.origin + '/claude-workstation/oauth/register');
  const pr = await (await fetch(h.origin + '/.well-known/oauth-protected-resource/claude-workstation/mcp')).json();
  assert.deepEqual(pr.authorization_servers, [h.origin + '/claude-workstation']);
  const denied = await fetch(h.origin + '/claude-workstation/mcp', {method: 'POST', headers: {'Content-Type': 'application/json', Accept: 'application/json, text/event-stream'},
    body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/list'})});
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get('www-authenticate'), /resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource\/claude-workstation\/mcp"/);
  for (const [method, path] of [['GET', '/claude-workstation/mcp'], ['HEAD', '/claude-workstation/mcp'], ['POST', '/claude-workstation/mcp/']]) {
    const probe = await fetch(h.origin + path, {method, headers: {'Content-Type': 'application/json', Accept: 'application/json, text/event-stream'},
      ...(method === 'POST' ? {body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'probe', version: '1'}}})} : {})});
    assert.equal(probe.status, 401, method + ' ' + path);
    assert.match(probe.headers.get('www-authenticate'), /resource_metadata=/);
  }
  assert.deepEqual(await (await fetch(h.origin + '/unrelated')).json(), {unchanged: true});
});

test('owner and staff connect; tools run through native routes with their own token', async t => {
  const h = await host(t);
  for (const kind of ['OWNER', 'STAFF']) {
    const token = await h.connect(kind);
    const client = new Client({name: 'claude-test', version: '1.0.0'}, {capabilities: {}}); t.after(() => client.close());
    await client.connect(new StreamableHTTPClientTransport(new URL(h.origin + '/claude-workstation/mcp'), {requestInit: {headers: {Authorization: 'Bearer ' + token}}}));
    const {tools} = await client.listTools();
    const get = await fetch(h.origin + '/claude-workstation/mcp', {headers: {Authorization: 'Bearer ' + token}});
    assert.equal(get.status, 405);
    assert.ok(tools.some(tool => tool.name === 'mws_who_am_i'));
    const who = await client.callTool({name: 'mws_who_am_i', arguments: {}});
    assert.equal(who.structuredContent.user.kind, kind);
    // 22/12/2026: κανείς δεν αλλάζει/επεκτείνει το MyWorkStation μέσω Claude.
    assert.match(who.structuredContent.usagePolicy, /ΑΠΑΓΟΡΕΥΕΤΑΙ/);
    assert.match(client.getInstructions() || '', /να γραφτεί κώδικας/);
    assert.equal(who.structuredContent.stores[0].storeId, 'st1');
    const sales = await client.callTool({name: 'mws_sales_analysis', arguments: {storeId: 'st1', from: '2026-11-01', to: '2026-11-30'}});
    assert.equal(sales.isError, true);
    assert.equal(sales.structuredContent.status, 403);
    const bad = await client.callTool({name: 'mws_sales_analysis', arguments: {storeId: 'st1', from: 'x', to: 'y'}});
    assert.equal(bad.isError, true);
    const last = h.nativeCalls.at(-1);
    assert.equal(last.grant.identity.authorization, 'Bearer native-' + kind);
    assert.equal(last.request.storeId, 'st1');
  }
});
