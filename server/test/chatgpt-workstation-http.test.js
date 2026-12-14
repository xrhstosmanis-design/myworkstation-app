import test from 'node:test';
import assert from 'node:assert/strict';
import {Script} from 'node:vm';
import express from 'express';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {createWorkstationHttpRouter} from '../src/integrations/chatgpt-workstation/http-app.js';
import {workstationFixture} from '../test-support/chatgpt-workstation-fixture.mjs';
import {buildAssistantReportFile} from '../src/services/assistant-report-files.js';
import {createNativeReadSession} from '../src/integrations/chatgpt-workstation/read-session.js';
import {createPlatformAssistantSession} from '../src/services/platform-assistant-products.js';

async function host(t, {native = false} = {}) {
  const app = express(); app.use(express.json({limit: '12mb'}));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => {server.closeAllConnections(); server.close(resolve);}));
  const origin = 'http://127.0.0.1:' + server.address().port, f = workstationFixture(origin);
  const readController = new AbortController(); let storeAllowed = true;
  const nativeSession = grant => createNativeReadSession(grant, {selection: null, allStores: true}, {
    signal: readController.signal,
    platformSessionFactory: (req, selected, options) => createPlatformAssistantSession(req, selected, {...options,
      authorize: async () => {if (!storeAllowed) throw Object.assign(Error('revoked store'), {status: 403}); return null;}}),
    platformAccess: async () => ({scope: 'PLATFORM_AUTHORIZED_STORES', stores: [{companyId: 'company', storeId: 'store'}], excluded: [], truncated: false}),
    readSales: async input => ({companyId: input.companyId, storeId: input.storeId,
      period: {calendarFrom: input.calendar.calendarFrom, calendarTo: input.calendar.calendarTo, timeZone: 'Europe/Athens', from: input.from.toISOString(), toExclusive: input.to.toISOString()},
      sourceCoverage: {complete: true}, reversalAware: true, items: [{storeId: input.storeId}], count: 1,
      totalGross: 250, totalNet: 200, totalVat: 50}),
  });
  const definitions = [{name: 'sales_totals', description: 'Native fixture', parameters: {type: 'object', additionalProperties: false, properties: {from: {type: 'string'}, to: {type: 'string'}}, required: ['from', 'to']}}];
  app.use(createWorkstationHttpRouter({config: f.config, authority: f.authority, authenticate: f.authenticate, definitions, now: f.now,
    createSession: native ? nativeSession : async grant => {assert.equal(grant.req.headers.authorization, 'Bearer fixture-native'); return {verify: async () => {},
      replay: async () => [{kind: 'sales_by_store', source: 'Native fixture', mode: 'all', from: '2026-11-01', to: '2026-12-14',
        rows: [{companyName: 'Fictional company', storeName: 'Fictional store', name: 'Σύνολο πωλήσεων', salesQuantity: null, unit: null, grossSales: 250, netSales: 200, vatValue: 50}]}]};},
    listStores: async () => [{companyId: 'company', storeId: 'store', storeName: 'Fictional store'}],
    buildFile: buildAssistantReportFile}));
  app.get('/unrelated', (_req, res) => res.json({unchanged: true}));
  async function connect() {
    const response = await fetch(origin + '/chatgpt-workstation/oauth/authorize?' + new URLSearchParams(f.query));
    assert.equal(response.status, 200); const html = await response.text();
    assert.match(html, /πραγματικά δεδομένα/); assert.doesNotMatch(html, /fixture-native/);
    new Script(html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
    const binding = JSON.parse(html.match(/const binding=(\{[^}]+\});/)[1]);
    const headers = {'Content-Type': 'application/json', Origin: origin, Authorization: 'Bearer fixture-native', Cookie: response.headers.get('set-cookie').split(';')[0]};
    const context = await fetch(origin + '/chatgpt-workstation/oauth/context', {method: 'POST', headers, body: JSON.stringify(binding)});
    assert.equal(context.status, 200); assert.equal((await context.json()).scope, 'mws:read');
    const consent = await fetch(origin + '/chatgpt-workstation/oauth/consent', {method: 'POST', headers, body: JSON.stringify({...binding, decision: 'allow'})});
    assert.equal(consent.status, 200); const callback = new URL((await consent.json()).redirect);
    const exchanged = await fetch(origin + '/chatgpt-workstation/oauth/token', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(f.bodyFor(callback.searchParams.get('code')))});
    assert.equal(exchanged.status, 200); return (await exchanged.json()).access_token;
  }
  return {origin, f, connect, expireRead: () => readController.abort(), revokeStore: () => {storeAllowed = false;}};
}
test('native read timeout does not expire a valid report export or download; store revocation still denies files', async t => {
  const h = await host(t, {native: true}), token = await h.connect();
  const client = new Client({name: 'native-report-client', version: '1.0.0'}, {capabilities: {}}); t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(new URL(h.origin + '/chatgpt-workstation/mcp'), {requestInit: {headers: {Authorization: 'Bearer ' + token}}}));
  const report = await client.callTool({name: 'mws_sales_totals', arguments: {context: {kind: 'all_stores'}, arguments: {from: '2026-11-01', to: '2026-12-14'}}});
  assert.equal(report.isError, undefined);
  h.expireRead(); // Same signal state as the native 60s timeout, without sleeping.
  for (const format of ['pdf', 'xlsx']) {
    const file = await client.callTool({name: 'mws_export_report', arguments: {reportId: report.structuredContent.reportId, format}});
    assert.equal(file.isError, undefined);
    const response = await fetch(file.structuredContent.downloadUrl); assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer()); assert.ok(bytes.length > 1000);
    assert.equal(bytes.subarray(0, format === 'pdf' ? 5 : 2).toString(), format === 'pdf' ? '%PDF-' : 'PK');
    if (format === 'xlsx') {
      h.revokeStore(); assert.equal((await fetch(file.structuredContent.downloadUrl)).status, 403);
    }
  }
});
test('ordinary real-data OAuth -> official SDK -> native report -> scoped downloadable PDF -> revocation', async t => {
  const h = await host(t), token = await h.connect();
  const transport = new StreamableHTTPClientTransport(new URL(h.origin + '/chatgpt-workstation/mcp'), {requestInit: {headers: {Authorization: 'Bearer ' + token}}});
  const client = new Client({name: 'real-fixture-client', version: '1.0.0'}, {capabilities: {}}); t.after(() => client.close());
  await client.connect(transport); const listed = await client.listTools();
  assert.ok(listed.tools.some(t => t.name === 'mws_sales_totals')); assert.ok(listed.tools.every(t => t._meta.securitySchemes[0].scopes[0] === 'mws:read'));
  const result = await client.callTool({name: 'mws_sales_totals', arguments: {context: {kind: 'all_stores'}, arguments: {from: '2026-11-01', to: '2026-12-14'}}});
  assert.equal(result.structuredContent.synthetic, false); assert.equal(result.structuredContent.evidence[0].rows[0].grossSales, 250);
  assert.ok(!JSON.stringify(result).includes('fixture-native'));
  const file = await client.callTool({name: 'mws_export_report', arguments: {reportId: result.structuredContent.reportId, format: 'pdf'}});
  assert.equal(file.content[1].type, 'resource_link');
  const download = await fetch(file.structuredContent.downloadUrl); assert.equal(download.status, 200);
  assert.equal(download.headers.get('content-type'), 'application/pdf'); const pdf = Buffer.from(await download.arrayBuffer()); assert.equal(pdf.subarray(0, 5).toString(), '%PDF-'); assert.ok(pdf.length > 1000);
  assert.equal(download.headers.get('cache-control'), 'no-store');
  const excel = await client.callTool({name: 'mws_export_report', arguments: {reportId: result.structuredContent.reportId, format: 'xlsx'}});
  const workbook = await fetch(excel.structuredContent.downloadUrl); assert.equal(workbook.status, 200);
  const zip = Buffer.from(await workbook.arrayBuffer()); assert.equal(zip.subarray(0, 2).toString(), 'PK'); assert.ok(zip.length > 1000);
  const other = await fetch(h.origin + '/unrelated'); assert.equal(other.status, 200);
  h.f.state.session.revokedAt = new Date();
  assert.equal((await fetch(file.structuredContent.downloadUrl)).status, 401);
});
test('real-data endpoint denies anonymous calls and wrong origins without touching unrelated paths', async t => {
  const h = await host(t);
  const missing = await fetch(h.origin + '/chatgpt-workstation/mcp', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'});
  assert.equal(missing.status, 401); assert.match(missing.headers.get('www-authenticate'), /mws:read/);
  const wrong = await fetch(h.origin + '/chatgpt-workstation/oauth/authorize?' + new URLSearchParams(h.f.query), {headers: {Origin: 'https://evil.invalid'}});
  assert.equal(wrong.status, 403);
  const labScope = await fetch(h.origin + '/chatgpt-workstation/oauth/authorize?' + new URLSearchParams({...h.f.query, scope: 'lab:preview'}));
  assert.equal(labScope.status, 400);
});
