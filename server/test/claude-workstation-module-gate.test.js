import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';
import {createModuleGate, rowActive, CLAUDE_MODULE_KEY} from '../src/integrations/claude-workstation/module-gate.js';
import {moduleKeys} from '../src/services/module-catalog.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
const gateDb = rows => ({$queryRaw: async strings => strings.join('?').includes('to_regclass') ? [{name: 'StorePaidModule'}] : rows});

test('module key is in the catalog; row activity respects dates', () => {
  assert.ok(moduleKeys.includes(CLAUDE_MODULE_KEY));
  const now = new Date('2026-12-21T10:00:00Z');
  assert.equal(rowActive({active: true}, now), true);
  assert.equal(rowActive({active: false}, now), false);
  assert.equal(rowActive({active: true, endsAt: '2026-12-20T00:00:00Z'}, now), false);
  assert.equal(rowActive({active: true, startsAt: '2026-12-22T00:00:00Z'}, now), false);
});

test('gate: who_am_i shows only enabled stores, other stores refused before any native call, confirm re-checks', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/stores') return {ok: true, status: 200, data: [{id: 'on1', name: 'Α'}, {id: 'off1', name: 'Β'}]};
    return {ok: true, status: 200, data: {}};};
  const rows = [{storeId: 'on1', active: true, startsAt: null, endsAt: null}];
  const ctx = {native, confirmations: createConfirmations(), moduleGate: createModuleGate({db: gateDb(rows), ttlMs: 0})};
  const me = await callClaudeTool(grant(), 'mws_who_am_i', {}, ctx);
  assert.deepEqual(me.stores.map(s => s.storeId), ['on1']); assert.equal(me.storesWithoutClaude[0].storeId, 'off1');
  const n = calls.length;
  const off = await callClaudeTool(grant(), 'mws_store_health', {storeId: 'off1'}, ctx);
  assert.equal(off.code, 'MWS_MODULE_NOT_ACTIVE'); assert.equal(calls.length, n);
  const mixed = await callClaudeTool(grant(), 'mws_store_health', {storeIds: ['on1', 'off1']}, ctx);
  assert.deepEqual(mixed.stores, ['off1']);
  const p = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_draft', {storeId: 'on1', lines: [{description: 'Νερό', quantity: 1, unitCost: 1}]}, ctx);
  assert.ok(p.confirmationId);
  rows.length = 0;
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.code, 'MWS_MODULE_NOT_ACTIVE');
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
});

test('Super Admin sees every store; no table = nothing enabled for others', async () => {
  const ctx = {native: async () => ({ok: true, status: 200, data: {}}), confirmations: createConfirmations(),
    platform: {listStores: async () => [{storeId: 'on1', storeName: 'Α', companyId: 'c', companyName: 'Κ'}, {storeId: 'off1', storeName: 'Β', companyId: 'c', companyName: 'Κ'}]},
    moduleGate: createModuleGate({db: gateDb([{storeId: 'on1', active: true}]), ttlMs: 0})};
  const me = await callClaudeTool(grant('SUPER_ADMIN'), 'mws_who_am_i', {}, ctx);
  assert.deepEqual(me.stores.map(s => s.storeId), ['on1', 'off1']);
  assert.equal((await callClaudeTool(grant('SUPER_ADMIN'), 'mws_who_am_i', {}, ctx)).storesWithoutClaude, undefined);
  const none = createModuleGate({db: {$queryRaw: async () => [{name: null}]}});
  assert.equal((await none.enabled(['on1'])).size, 0);
});

test('platform store modules: Claude module is per store, priced 1500 setup + 100/month, setup fee recorded once', async () => {
  const {readFile} = await import('node:fs/promises');
  const {moduleCatalog} = await import('../src/services/module-catalog.js');
  const m = moduleCatalog.find(x => x.key === CLAUDE_MODULE_KEY);
  assert.equal(m.perStore, true); assert.equal(m.setupFeeEur, 1500); assert.equal(m.monthlyPriceEur, 100); assert.equal(m.commercialReady, true);
  const src = await readFile(new URL('../src/routes/platform-store-modules.js', import.meta.url), 'utf8') + await readFile(new URL('../src/services/store-module-setup-fee.js', import.meta.url), 'utf8');
  assert.match(src, /recordSetupFeeOnce\(tx,\{store,moduleKey:body\.moduleKey/);
  assert.match(src, /const inherits=!module\.perStore&&companyActive\.has/);
});

test('23/12: Claude module is one-time 1500 OR monthly 100, never both', async () => {
  const {readFile} = await import('node:fs/promises');
  const {moduleCatalog} = await import('../src/services/module-catalog.js');
  const m = moduleCatalog.find(x => x.key === CLAUDE_MODULE_KEY);
  assert.deepEqual(m.pricingPlans.map(p => [p.key, p.setupFeeEur, p.monthlyPriceEur]), [['ONE_TIME', 1500, 0], ['MONTHLY', 0, 100]]);
  const route = await readFile(new URL('../src/routes/platform-store-modules.js', import.meta.url), 'utf8');
  assert.match(route, /catalogModule\?\.pricingPlans&&Number\(body\.setupFee\|\|0\)>0&&body\.monthlyPrice>0/);
  const ui = await readFile(new URL('../../client/src/components/platform/StorePaidModulesManager.jsx', import.meta.url), 'utf8');
  assert.match(ui, /χρεώνεται είτε εφάπαξ είτε μηνιαία, όχι και τα δύο/);
  const states = await readFile(new URL('../src/store-paid-modules.js', import.meta.url), 'utf8');
  assert.match(states, /monthlyPrice:row\?Number\(row\.monthlyPrice\|\|0\):Number\(definition\.monthlyPriceEur\|\|0\)/);
});

test('staff: needs both the store module and the owner-granted "claude.use" right, per store', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/backoffice-staff/me') return {ok: true, status: 200, data: {username: 'nikos', stores: [
      {id: 'on1', name: 'Α', capabilities: ['claude.use', 'invoices.read']}, {id: 'on2', name: 'Β', capabilities: ['invoices.read']}, {id: 'off1', name: 'Γ', capabilities: ['claude.use']}]}};
    return {ok: true, status: 200, data: {}};};
  const rows = [{storeId: 'on1', active: true}, {storeId: 'on2', active: true}];
  const ctx = {native, confirmations: createConfirmations(), moduleGate: createModuleGate({db: gateDb(rows), ttlMs: 0})};
  const me = await callClaudeTool(grant('STAFF'), 'mws_who_am_i', {}, ctx);
  assert.deepEqual(me.stores.map(s => s.storeId), ['on1']);
  assert.deepEqual(me.storesWithoutClaude.map(s => s.storeId).sort(), ['off1', 'on2']);
  const denied = await callClaudeTool(grant('STAFF'), 'mws_store_health', {storeId: 'on2'}, ctx);
  assert.equal(denied.code, 'MWS_MODULE_NOT_ACTIVE'); assert.match(denied.reason, /ιδιοκτήτης/);
  const noModule = await callClaudeTool(grant('STAFF'), 'mws_store_health', {storeId: 'off1'}, ctx);
  assert.match(noModule.reason, /module|Ενεργοποιείται/);
});

test('owner staff screen lists the "claude.use" right', async () => {
  const {staffCapabilities, staffPermissionSections, validStaffCapabilities} = await import('../../shared/backoffice-staff.mjs');
  assert.ok(staffCapabilities.includes('claude.use'));
  assert.ok(staffPermissionSections.some(s => s.actions.some(a => a.key === 'claude.use')));
  assert.equal(validStaffCapabilities(['claude.use']), true);
});
