import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeReadSession, realReadDefinitions} from '../src/integrations/chatgpt-workstation/read-session.js';

function fixture() {
  let revoked = false, corrupt = null; const inputs = [];
  const stores = [{companyId: 'c1', companyName: 'Company One', storeId: 's1', storeName: 'Store One'}, {companyId: 'c2', companyName: 'Company Two', storeId: 's2', storeName: 'Store Two'}];
  const grant = {platform: true, req: {user: {id: 'actual-actor'}, headers: {authorization: 'Bearer fixture'}}};
  const dependencies = {platformSessionFactory: async (req, selected, options) => {
    assert.equal(req.user.id, 'actual-actor'); assert.equal(selected, null); assert.equal(options.allStores, true);
    return {scope: null, verify: async () => {if (revoked) throw Object.assign(Error('revoked'), {status: 403});}, replay: async value => value};},
    platformAccess: async () => ({scope: 'PLATFORM_AUTHORIZED_STORES', stores, excluded: [], truncated: false}),
    readSales: async input => {inputs.push(input); const report = {companyId: input.companyId, storeId: input.storeId,
      period: {calendarFrom: input.calendar.calendarFrom, calendarTo: input.calendar.calendarTo, timeZone: 'Europe/Athens', from: input.from.toISOString(), toExclusive: input.to.toISOString()},
      sourceCoverage: {complete: true}, reversalAware: true, items: [{storeId: input.storeId}], count: 1,
      totalGross: input.storeId === 's1' ? 100.11 : -20.01, totalNet: 50, totalVat: 10};
      if (corrupt === 'scope') report.storeId = 'foreign'; if (corrupt === 'partial') report.sourceCoverage.complete = false;
      if (corrupt === 'calendar') report.period.timeZone = 'UTC'; if (corrupt === 'revoke') revoked = true;
      return report;}};
  return {grant, dependencies, inputs, corrupt: value => {corrupt = value;}};
}
test('real sales totals use canonical observed-through/calendar reads per authorized store and preserve negative reversals', async () => {
  const f = fixture(), session = await createNativeReadSession(f.grant, {selection: null, allStores: true}, f.dependencies);
  const [report] = await session.replay([{name: 'sales_totals', args: {from: '2026-11-01', to: '2026-12-14'}}]);
  assert.equal(report.totals.grossSales, 80.10); assert.equal(report.rows.length, 2); assert.equal(report.rows[0].salesQuantity, null);
  assert.equal(f.inputs[0].from.toISOString(), '2026-10-31T22:00:00.000Z'); assert.equal(f.inputs[0].to.toISOString(), '2026-12-14T22:00:00.000Z');
  assert.ok(f.inputs.every(i => i.observedThrough instanceof Date));
});
test('real sales summaries refuse foreign, incomplete, wrong-calendar or revoked sources without a partial financial total', async () => {
  for (const bad of ['scope', 'partial', 'calendar', 'revoke']) {const f = fixture(); f.corrupt(bad); const session = await createNativeReadSession(f.grant, {selection: null, allStores: true}, f.dependencies); await assert.rejects(session.replay([{name: 'sales_totals', args: {from: '2026-11-01', to: '2026-12-14'}}]));}
});
test('Owner summaries preserve native company identity, module checks and explicit own-stores selection', async () => {
  const f = fixture(); f.grant.platform = false; f.grant.user = {id: 'owner', companyId: 'c1'};
  f.grant.req.user = f.grant.user;
  let enabled = true, reads = 0;
  const originalRead = f.dependencies.readSales;
  const dependencies = {...f.dependencies, db: {store: {findFirst: async ({where}) => {assert.equal(where.companyId, 'c1'); return {id: 's1'};}}},
    ownerAuthorize: async (req, options) => {assert.equal(req.user, f.grant.user); assert.equal(req.params.storeId, 's1');
      if (!enabled && options.requiredModules.includes('INVENTORY')) throw Object.assign(Error('module disabled'), {status: 403});
      return {companyId: 'c1', storeId: 's1'};},
    ownerAccess: async (_req, allStores) => {assert.equal(allStores, true); return f.dependencies.platformAccess();},
    readSales: async input => {reads++; return originalRead(input);}};
  const session = await createNativeReadSession(f.grant, {selection: null, allStores: true}, dependencies);
  assert.equal((await session.replay([{name: 'sales_totals', args: {from: '2026-11-01', to: '2026-12-14'}}]))[0].rows.length, 2);
  enabled = false; const previous = reads;
  await assert.rejects(session.replay([{name: 'sales_totals', args: {from: '2026-11-01', to: '2026-12-14'}}]), {status: 403}); assert.equal(reads, previous);
  await assert.rejects(createNativeReadSession(f.grant, {selection: {companyId: 'foreign', storeId: 's1'}, allStores: false}, dependencies), {status: 403});
});
test('legacy cash GET with schema initializer is not advertised or reached by the read-only adapter', async () => {
  assert.ok(!realReadDefinitions.some(t => t.name === 'cash_details'));
  const f = fixture(), session = await createNativeReadSession(f.grant, {selection: null, allStores: true}, f.dependencies);
  await assert.rejects(session.replay([{name: 'cash_details', args: {date: null}}]), {code: 'MWS_READONLY_CASH_SOURCE_REQUIRED'});
});
test('Owner export verification outlives the read timeout but retains native module and access checks', async () => {
  const f = fixture(), controller = new AbortController(); let enabled = true, accessChanged = false;
  f.grant.platform = false; f.grant.user = {id: 'owner', companyId: 'c1'}; f.grant.req.user = f.grant.user;
  const session = await createNativeReadSession(f.grant, {selection: {companyId: 'c1', storeId: 's1'}, allStores: false}, {
    ...f.dependencies, signal: controller.signal,
    ownerAuthorize: async (_req, {requiredModules}) => {
      if (!enabled && requiredModules.includes('INVENTORY')) throw Object.assign(Error('module revoked'), {status: 403});
      return {companyId: 'c1', storeId: 's1'};
    },
    ownerAccess: async () => ({scope: 'OWNER_SELECTED_STORE', stores: accessChanged ? [] : [{companyId: 'c1', storeId: 's1'}], excluded: [], truncated: false}),
  });
  const reads = [{name: 'sales_totals', args: {from: '2026-11-01', to: '2026-11-30'}}];
  await session.replay(reads); controller.abort();
  await session.verify();
  await assert.rejects(session.replay(reads), {name: 'AbortError'});
  enabled = false; await assert.rejects(session.verify(), {status: 403});
  enabled = true; accessChanged = true; await assert.rejects(session.verify(), {code: 'MWS_STORE_CONTEXT_CHANGED'});
});
