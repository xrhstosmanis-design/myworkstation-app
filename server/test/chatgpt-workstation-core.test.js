import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkstationReportCore, parseContext} from '../src/integrations/chatgpt-workstation/report-core.js';
import {createWorkstationAuthority} from '../src/integrations/chatgpt-workstation/authority.js';
import {installChatgptWorkstation} from '../src/chatgpt-workstation-bootstrap.js';

const definition = {name: 'sales_totals', description: 'Native test source', parameters: {type: 'object', additionalProperties: false, properties: {from: {type: 'string'}, to: {type: 'string'}}, required: ['from', 'to']}};
function fixture() {
  let time = 1800000000000, revoked = false, allowed = true, readHook = () => {}, buildHook = () => {};
  const grants = {one: {identity: {userId: 'owner', sessionId: 's1', sessionVersion: 1, platform: true}, grantId: 'g1', platform: true, displayName: 'Fixture actor'},
    two: {identity: {userId: 'owner', sessionId: 's1', sessionVersion: 1, platform: true}, grantId: 'g2', platform: true, displayName: 'Fixture actor'}};
  const evidence = [{kind: 'sales_by_store', source: 'Native fixture', rows: [{grossSales: 123.45}], synthetic: false}];
  const verify = async () => {if (!allowed) throw Object.assign(Error('revoked store'), {status: 403});};
  const core = createWorkstationReportCore({now: () => time, publicOrigin: 'https://mws.example.invalid', definitions: [definition],
    authorize: async token => {if (revoked || !grants[token]) throw Object.assign(Error('revoked grant'), {status: 401}); return {...grants[token], expiresAt: time + 900000};},
    listStores: async () => [{companyId: 'c', storeId: 's'}], createSession: async (_grant, context) => ({verify,
      replay: async reads => {assert.deepEqual(context, {selection: null, allStores: true}); assert.equal(reads[0].name, 'sales_totals'); readHook(); return structuredClone(evidence);}}),
    buildFile: async () => {buildHook(); const buffer = Buffer.from('%PDF-fixture'); return {filename: 'report.pdf', mimeType: 'application/pdf', size: buffer.length, base64: buffer.toString('base64')};}});
  const read = () => core.callTool('one', 'mws_sales_totals', {context: {kind: 'all_stores'}, arguments: {from: '2026-11-01', to: '2026-12-14'}});
  return {core, read, grants, evidence, advance: ms => {time += ms;}, revoke: () => {revoked = true;}, revokeStore: () => {allowed = false;},
    onRead: hook => {readHook = hook;}, onBuild: hook => {buildHook = hook;}};
}
test('real-data core returns native evidence without model/provider calls and bound export metadata', async () => {
  const f = fixture(), report = await f.read(); assert.equal(report.synthetic, false); assert.deepEqual(report.evidence, f.evidence);
  const file = await f.core.callTool('one', 'mws_export_report', {reportId: report.reportId, format: 'pdf'});
  assert.equal(file.base64, undefined); const id = file.downloadUrl.split('/').at(-1);
  const downloaded = await f.core.downloadFile(id); assert.equal(downloaded.buffer.toString(), '%PDF-fixture');
  assert.equal(downloaded.filename, 'report.pdf'); assert.equal(file.mimeType, 'application/pdf');
});
test('explicit selection never turns missing/foreign identity arguments into all stores', async () => {
  for (const context of [null, {}, {kind: 'all_stores', userId: 'admin'}, {kind: 'selected_store', companyId: 'c'}, {kind: 'selected_store', companyId: 'c', storeId: '../other'}]) assert.throws(() => parseContext(context));
  assert.deepEqual(parseContext({kind: 'selected_store', companyId: 'c', storeId: 's'}), {selection: {companyId: 'c', storeId: 's'}, allStores: false});
  const f = fixture(); await assert.rejects(f.core.callTool('one', 'mws_sql', {sql: 'select *'}));
  await assert.rejects(f.core.callTool('one', 'mws_sales_totals', {context: {kind: 'all_stores'}, arguments: {}, actorId: 'admin'}));
});
test('report export cannot cross grants, expire or outlive revocation of store access', async t => {
  await t.test('another grant of same actor', async () => {const f = fixture(), r = await f.read(); await assert.rejects(f.core.callTool('two', 'mws_export_report', {reportId: r.reportId, format: 'pdf'}), {status: 404});});
  await t.test('expired report', async () => {const f = fixture(), r = await f.read(); f.advance(300001); await assert.rejects(f.core.callTool('one', 'mws_export_report', {reportId: r.reportId, format: 'pdf'}), {status: 404});});
  await t.test('store revoked while rendering', async () => {const f = fixture(), r = await f.read(); f.onBuild(f.revokeStore); await assert.rejects(f.core.callTool('one', 'mws_export_report', {reportId: r.reportId, format: 'pdf'}), {status: 403});});
  await t.test('session revoked after download link issued', async () => {const f = fixture(), r = await f.read(), file = await f.core.callTool('one', 'mws_export_report', {reportId: r.reportId, format: 'pdf'}); f.revoke(); await assert.rejects(f.core.downloadFile(file.downloadUrl.split('/').at(-1)), {status: 401});});
});
test('late native read is discarded after revocation or identity replacement', async () => {
  const f = fixture(); f.onRead(f.revokeStore); await assert.rejects(f.read(), {status: 403});
  const g = fixture(); g.onRead(() => {g.grants.one = {...g.grants.two};}); await assert.rejects(g.read(), {status: 401});
});
test('only explicit known reads are advertised and mutations remain unavailable', async () => {
  const f = fixture(), tools = await f.core.listTools('one'); assert.ok(tools.every(t => t.annotations.readOnlyHint && !t.annotations.destructiveHint));
  assert.ok(tools.some(t => t.name === 'mws_sales_totals'));
  const status = await f.core.callTool('one', 'mws_connection_status', {}); assert.equal(status.synthetic, false); assert.equal(status.financialWritesEnabled, false);
  await assert.rejects(f.core.callTool('one', 'mws_execute_payment', {}));
});
test('real connector is disabled by default and malformed opt-in cannot stop existing app', async () => {
  let loaded = 0, mounted = 0; const options = {load: async () => {loaded++; throw Error('unavailable');}};
  assert.deepEqual(await installChatgptWorkstation({use() {mounted++;}}, {...options, env: {}}), {enabled: false});
  assert.equal(loaded, 0); assert.equal(mounted, 0);
  assert.equal((await installChatgptWorkstation({}, {...options, env: {CHATGPT_WORKSTATION_ENABLED: 'true'}})).reason, 'configuration_required');
});
test('authority reuses original native authentication and rejects role/session/MFA changes', async () => {
  let role = 'SUPER_ADMIN', mfa = true, revokedAt = null, calls = 0;
  const user = {id: 'actor', sessionId: 'session', sessionVersion: 1, role: 'OWNER', platformRole: 'SUPER_ADMIN', isSuperAdmin: true, tokenType: 'BACKOFFICE_USER'};
  const authority = createWorkstationAuthority({allowedActorIds: ['actor'], now: () => 1800000000000,
    authenticate(req, res, next) {calls++; assert.equal(req.headers.authorization, 'Bearer fixture-native-session'); req.user = {...user}; next();},
    db: {userSession: {findUnique: async () => ({userId: 'actor', revokedAt, expiresAt: new Date(1800001000000), user: {id: 'actor', role, sessionVersion: 1, mustChangePassword: false, totpEnabled: mfa, fullName: 'Fixture actor'}})}}});
  const checked = await authority.fromRequest({headers: {authorization: 'Bearer fixture-native-session'}}); assert.equal(checked.platform, true);
  await authority.verify(checked.identity); assert.equal(calls, 2);
  role = 'OWNER'; await assert.rejects(authority.verify(checked.identity)); role = 'SUPER_ADMIN';
  mfa = false; await assert.rejects(authority.verify(checked.identity)); mfa = true;
  revokedAt = new Date(); await assert.rejects(authority.verify(checked.identity));
});
