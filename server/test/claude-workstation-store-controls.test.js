import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {callClaudeTool, listClaudeTools} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';
import {TOOL_PERMISSIONS, UNGROUPED_TOOLS, PERMISSION_KEYS, DEFAULT_PERMISSIONS, TERMS_VERSION, createStoreControls, createUsageLog, usageDetails} from '../src/integrations/claude-workstation/store-controls.js';
import {consentPage} from '../src/integrations/claude-workstation/consent-page.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
function world({open = {on1: ['REPORTS']}, stores = [{id: 'on1', name: 'Α'}, {id: 'on2', name: 'Β'}], modules = ['on1', 'on2']} = {}) {
  const calls = [], log = [];
  const ctx = {confirmations: createConfirmations(), native: async (g, r) => {calls.push(r); return {ok: true, status: 200, data: r.path === '/api/stores' ? stores : {}};},
    moduleGate: {enabled: async ids => new Set(ids.filter(id => modules.includes(id)))},
    controls: {permissions: async ids => new Map(ids.map(id => [id, new Set(open[id] || DEFAULT_PERMISSIONS)]))},
    usage: {record: async row => {log.push(row);}}};
  return {ctx, calls, log, open};
}
const draft = {storeId: 'on1', lines: [{description: 'Νερό', quantity: 1, unitCost: 1}]};

test('every connector tool belongs to exactly one switch group (new tools fail closed)', () => {
  const names = listClaudeTools().map(t => t.name);
  for (const name of names) assert.ok(UNGROUPED_TOOLS.includes(name) !== Object.hasOwn(TOOL_PERMISSIONS, name), name);
  for (const name of Object.keys(TOOL_PERMISSIONS)) assert.ok(names.includes(name), `unknown ${name}`);
  for (const p of Object.values(TOOL_PERMISSIONS)) assert.ok(PERMISSION_KEYS.includes(p));
  // Καμία προετοιμασία αλλαγής δεν περνά με ανοιχτές μόνο τις αναφορές.
  for (const [name, p] of Object.entries(TOOL_PERMISSIONS)) if (name.startsWith('mws_prepare_')) assert.notEqual(p, 'REPORTS', name);
  assert.deepEqual([...DEFAULT_PERMISSIONS], ['REPORTS']);
});

test('closed switch refuses before any native call and is logged; reports still work', async () => {
  const w = world();
  const refused = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_draft', draft, w.ctx);
  assert.equal(refused.code, 'MWS_NOT_PERMITTED'); assert.equal(refused.permission, 'INVOICES'); assert.deepEqual(refused.stores, ['on1']);
  assert.equal(w.calls.length, 0);
  assert.equal(w.log[0].outcome, 'DENIED'); assert.deepEqual(w.log[0].storeIds, ['on1']); assert.equal(w.log[0].tool, 'mws_prepare_purchase_invoice_draft');
  const ok = await callClaudeTool(grant(), 'mws_purchase_invoices', {storeId: 'on1', from: '2026-12-01', to: '2026-12-02'}, w.ctx);
  assert.equal(ok.ok, true); assert.equal(w.log[1].outcome, 'OK');
});

test('switch closed after the preview blocks the confirm; nothing is written', async () => {
  const w = world({open: {on1: ['REPORTS', 'INVOICES']}});
  const p = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_draft', draft, w.ctx);
  assert.ok(p.confirmationId);
  w.open.on1 = ['REPORTS'];
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, w.ctx);
  assert.equal(done.code, 'MWS_NOT_PERMITTED'); assert.equal(w.calls.filter(c => c.method === 'POST').length, 0);
  const action = w.log.find(r => r.event === 'ACTION');
  assert.equal(action.outcome, 'DENIED'); assert.equal(action.permission, 'INVOICES'); assert.deepEqual(action.storeIds, ['on1']);
});

test('ALL_STORES change needs module and switch in every store of the owner', async () => {
  const args = {storeId: 'on1', scope: 'ALL_STORES', items: [{productId: 'p1', salePrice: 1}]};
  const noModule = world({open: {on1: ['PRODUCTS'], on2: ['PRODUCTS']}, modules: ['on1']});
  const a = await callClaudeTool(grant(), 'mws_prepare_product_update', args, noModule.ctx);
  assert.equal(a.code, 'MWS_MODULE_NOT_ACTIVE'); assert.deepEqual(a.stores, ['on2']);
  const noSwitch = world({open: {on1: ['PRODUCTS']}});
  const b = await callClaudeTool(grant(), 'mws_prepare_product_update', args, noSwitch.ctx);
  assert.equal(b.code, 'MWS_NOT_PERMITTED'); assert.deepEqual(b.stores, ['on2']);
});

test('all:true returns only stores with open reports; Super Admin is neither limited nor logged', async () => {
  const w = world({open: {on1: ['REPORTS'], on2: ['INVOICES']}});
  const r = await callClaudeTool(grant(), 'mws_mydata_status', {all: true}, w.ctx);
  assert.ok(!JSON.stringify(r).includes('on2'));
  const sa = world({open: {on1: []}});
  sa.ctx.platform = {listStores: async () => [], scoped: async () => 'Bearer s'};
  const p = await callClaudeTool(grant('SUPER_ADMIN'), 'mws_prepare_purchase_invoice_draft', draft, sa.ctx);
  assert.ok(p.confirmationId); assert.equal(sa.log.length, 0);
});

test('usage report is Super Admin only and asks the database once', async () => {
  const w = world(); let asked = null; w.ctx.usageReport = async o => {asked = o; return {users: []};};
  assert.equal((await callClaudeTool(grant(), 'mws_claude_usage', {}, w.ctx)).code, 'MWS_NOT_PERMITTED'); assert.equal(asked, null);
  assert.equal((await callClaudeTool(grant('SUPER_ADMIN'), 'mws_claude_usage', {days: 7}, w.ctx)).ok, true); assert.deepEqual(asked, {storeId: null, days: 7});
});

test('log keeps no names, amounts or texts; a logging failure never breaks the action', async () => {
  assert.deepEqual(usageDetails({storeId: 's', from: '2026-12-01', message: 'μυστικό', amount: 50, orderIds: ['a', 'b'], taxId: '1'}), {from: '2026-12-01', orderIds: 2});
  let seen = 0; const log = createUsageLog({db: {$executeRaw: async () => {throw Error('down');}}, onError: () => {seen++;}});
  await log.record({grant: grant(), tool: 'x', outcome: 'OK'}); assert.equal(seen, 1);
});

test('store without a row falls back to reports only; unknown keys are ignored', async () => {
  const c = createStoreControls({db: {$queryRaw: async () => [{storeId: 'a', permissions: ['PRODUCTS', 'ROOT']}]}});
  const p = await c.permissions(['a', 'b']);
  assert.deepEqual([...p.get('a')], ['PRODUCTS']); assert.deepEqual([...p.get('b')], ['REPORTS']);
});

test('consent page shows terms; server refuses a connection without them; admin route is behind the Super Admin guard', async () => {
  const html = consentPage({requestId: 'r', csrf: 'c', nonce: 'n'});
  assert.match(html, /Όροι χρήσης του Claude/); assert.ok(html.includes(`value="${TERMS_VERSION}"`)); assert.match(html, /καταγράφεται/);
  const app = await readFile(new URL('../src/integrations/claude-workstation/http-app.js', import.meta.url), 'utf8');
  assert.match(app, /req\.body\?\.terms !== TERMS_VERSION\) return res\.status\(400\)/);
  const route = await readFile(new URL('../src/routes/platform-store-modules.js', import.meta.url), 'utf8');
  assert.ok(route.indexOf('isSuperAdmin(req.user)?next():res.status(403)') < route.indexOf('/claude"'));
  const ui = await readFile(new URL('../../client/src/components/platform/StorePaidModulesManager.jsx', import.meta.url), 'utf8');
  assert.match(ui, /module\.key==="CLAUDE_CONNECTOR"&&<ClaudeStoreControls/);
});
