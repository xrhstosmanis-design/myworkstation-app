import test from 'node:test';
import assert from 'node:assert/strict';
import {createLabPreviewCore, LAB_AUDIENCE, euroCents, strictIsoDate, previewSyntheticRows} from '../src/integrations/chatgpt-lab/preview-core.js';
import {FIXTURE_ID, syntheticFixture} from '../src/integrations/chatgpt-lab/synthetic-fixture.js';

const binding = {environment: 'MYWORKSTATION_LAB', companyId: 'fixture-company', storeId: 'fixture-store', actorId: 'fixture-owner'};
function harness(options = {}) {
  let time = 1_800_000_000_000;
  let principal = {grantId: 'fixture-grant', audience: LAB_AUDIENCE, revoked: false, expiresAt: time + 600_000,
    environment: binding.environment, companyId: binding.companyId, storeId: binding.storeId, subject: binding.actorId, scopes: ['lab:preview']};
  let calls = 0;
  const core = createLabPreviewCore({...options, binding: {...binding}, now: () => time,
    authorize: async credential => {calls++; if (credential !== 'fixture-only') throw new Error('Rejected'); return principal;}});
  return {core, set: patch => {principal = {...principal, ...patch};}, advance: ms => {time += ms;}, calls: () => calls};
}
const preview = h => h.core.callTool('fixture-only', 'lab_preview_bank_rows', {fixtureId: FIXTURE_ID});
const rejected = (operation, code) => assert.rejects(operation, error => error.code === code);

test('one synthetic preview has explicit safe outcomes and exact cents', async () => {
  const h = harness();
  const p = await preview(h);
  assert.equal(p.synthetic, true);
  assert.equal(p.previewOnly, true);
  assert.deepEqual(p.rows.map(r => r.status), ['MATCHED', 'EXCLUDED', 'PENDING', 'INVALID', 'DUPLICATE', 'DUPLICATE']);
  assert.equal(p.rows[0].amountCents, 25000);
  assert.equal(p.rows[2].reason, 'AMBIGUOUS_SUPPLIER');
  assert.equal(p.rows[3].reason, 'INVALID_DATE');
  assert.deepEqual(await h.core.callTool('fixture-only', 'lab_get_preview', {previewId: p.previewId}), p);
  assert.equal(h.calls(), 2);
});

test('the injected host authorizer is mandatory and runs on every tool/list/read', async () => {
  assert.throws(() => createLabPreviewCore({binding}), {code: 'INVALID_CONFIGURATION'});
  const h = harness();
  await rejected(() => h.core.listTools('invalid'), 'UNAUTHENTICATED');
  const p = await preview(h);
  h.set({revoked: true});
  await rejected(() => h.core.callTool('fixture-only', 'lab_get_preview', {previewId: p.previewId}), 'UNAUTHENTICATED');
  await rejected(() => h.core.listTools('fixture-only'), 'UNAUTHENTICATED');
  assert.equal(h.calls(), 4);
});

test('wrong actor, company, store, environment, scope, audience and expired grants fail closed', async t => {
  for (const patch of [{subject: 'other-owner'}, {companyId: 'other-company'}, {storeId: 'other-store'},
    {environment: 'PRODUCTION'}, {scopes: []}, {audience: 'other-service'}, {expiresAt: 1_800_000_000_000}, {revoked: undefined}]) {
    await t.test(JSON.stringify(patch), async () => {
      const h = harness(); h.set(patch);
      await assert.rejects(preview(h), error => [401, 403].includes(error.status));
      await assert.rejects(h.core.listTools('fixture-only'));
    });
  }
});

test('grant rotation cannot retrieve a prior grant preview', async () => {
  const h = harness(); const p = await preview(h);
  h.set({grantId: 'new-grant'});
  await rejected(() => h.core.callTool('fixture-only', 'lab_get_preview', {previewId: p.previewId}), 'PREVIEW_NOT_FOUND');
});

test('expiry and bounded memory reject old previews and allow fresh ones', async () => {
  const h = harness({capacity: 1, ttlMs: 1000}); const p = await preview(h);
  await rejected(() => preview(h), 'PREVIEW_CAPACITY_REACHED');
  h.advance(1000);
  await rejected(() => h.core.callTool('fixture-only', 'lab_get_preview', {previewId: p.previewId}), 'PREVIEW_NOT_FOUND');
  assert.notEqual((await preview(h)).previewId, p.previewId);
});

test('preview lifetime never exceeds its grant and returned data cannot corrupt cached results', async () => {
  const h = harness(); h.set({expiresAt: 1_800_000_001_000}); const p = await preview(h);
  assert.equal(p.expiresAt, 1_800_000_001_000);
  p.rows[0].supplierId = 'tampered';
  const saved = await h.core.callTool('fixture-only', 'lab_get_preview', {previewId: p.previewId});
  assert.equal(saved.rows[0].supplierId, 'fixture-supplier-a');
  saved.rows.length = 0;
  assert.equal((await h.core.callTool('fixture-only', 'lab_get_preview', {previewId: p.previewId})).rows.length, 6);
});

test('only synthetic fixture tools exist; caller cannot inject rows, stores or financial commands', async () => {
  const h = harness(); const tools = await h.core.listTools('fixture-only');
  assert.deepEqual(tools.map(t => t.name), ['lab_connection_status', 'lab_preview_bank_rows', 'lab_get_preview']);
  assert.ok(tools.every(t => t.annotations.readOnlyHint && !t.annotations.destructiveHint));
  tools[0].inputSchema.properties.storeId = {};
  assert.deepEqual((await h.core.listTools('fixture-only'))[0].inputSchema.properties, {});
  await rejected(() => h.core.callTool('fixture-only', 'lab_confirm_settlement'), 'UNKNOWN_TOOL');
  for (const extra of [{rows: []}, {storeId: 'other'}, {download_url: 'https://example.com/file'}]) {
    await rejected(() => h.core.callTool('fixture-only', 'lab_preview_bank_rows', {fixtureId: FIXTURE_ID, ...extra}), 'INVALID_ARGUMENTS');
  }
  await rejected(() => h.core.callTool('fixture-only', 'lab_preview_bank_rows', {fixtureId: 'real-bank-file'}), 'UNKNOWN_FIXTURE');
  const status = await h.core.callTool('fixture-only', 'lab_connection_status');
  assert.equal(status.accountLinkingImplemented, false);
  assert.equal(status.financialWritesEnabled, false);
});

test('strict date and EUR parsing reject rollovers, locale ambiguity, signs and floats', () => {
  assert.equal(strictIsoDate('2024-02-29'), '2024-02-29');
  for (const date of ['2026-02-29', '2026-02-31', '2026-00-01', '2026-13-01', '2026-12-00', '13/12/2026', '2026-1-01', null]) assert.equal(strictIsoDate(date), null);
  assert.equal(euroCents('0.01'), 1);
  assert.equal(euroCents('999999999.99'), 99999999999);
  for (const amount of ['-250.00', '+250.00', '250,00', '1,250.00', '250', '0.00', 'NaN', '1e2', '1.001', 250, null]) assert.equal(euroCents(amount), null);
});

test('empty beneficiary stays unresolved and equal-value distinct transfers remain distinct', () => {
  const fixture = syntheticFixture();
  const original = fixture.rows[0];
  const rows = [{...original, beneficiary: ''}, {...original, reference: 'distinct-1'}, {...original, reference: 'distinct-2'}];
  const results = previewSyntheticRows(rows, fixture.suppliers);
  assert.deepEqual(results.map(r => r.status), ['PENDING', 'MATCHED', 'MATCHED']);
  assert.equal(results[0].supplierId, null);
  assert.equal(previewSyntheticRows([{...original, direction: 'UNKNOWN'}], fixture.suppliers)[0].reason, 'INVALID_DIRECTION');
  assert.equal(previewSyntheticRows([{...original, amount: '-250.00'}], fixture.suppliers)[0].reason, 'INVALID_AMOUNT_OR_CURRENCY');
});

test('repeated or conflicting transaction identities never generate a match', () => {
  const fixture = syntheticFixture(); const row = fixture.rows[0];
  assert.deepEqual(previewSyntheticRows([row, {...row, amount: '251.00'}], fixture.suppliers).map(r => r.status), ['DUPLICATE', 'DUPLICATE']);
  assert.throws(() => previewSyntheticRows(Array(101).fill(row), fixture.suppliers), {code: 'INVALID_FIXTURE'});
});

test('configuration is fixed at creation and production binding is rejected', async () => {
  assert.throws(() => createLabPreviewCore({binding: {...binding, environment: 'PRODUCTION'}, authorize: async () => null}), {code: 'INVALID_CONFIGURATION'});
  for (const options of [{ttlMs: 0}, {capacity: 0}, {capacity: 101}]) assert.throws(() => harness(options), {code: 'INVALID_CONFIGURATION'});
  const mutable = {...binding};
  const core = createLabPreviewCore({binding: mutable, authorize: async () => ({grantId: 'fixture-grant',
    audience: LAB_AUDIENCE, revoked: false, expiresAt: Date.now() + 60_000, environment: binding.environment,
    companyId: binding.companyId, storeId: binding.storeId, subject: binding.actorId, scopes: ['lab:preview']})});
  mutable.storeId = 'other-store';
  assert.equal((await core.callTool(null, 'lab_connection_status')).storeId, binding.storeId);
});
