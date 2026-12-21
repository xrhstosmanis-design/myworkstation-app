import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
const detail = (id, extra = {}) => ({order: {id, status: 'NEW', supplierId: 'sup', supplierName: 'Π', invoiceNumber: 'Τ-' + id, reopenVersion: 0, ...extra},
  lines: [{id: id + '-l1', productId: 'p1', quantity: 2, unitCost: 1, grossAmount: 2.48}, {id: id + '-l2', productId: null, quantity: 1, unitCost: 0, grossAmount: 0}], totals: {gross: 2.48}});

test('21/12 no-stock finalize: invoice → FINAL (must await) then INVOICED excluding every stock line; credit → value credit; reason required', async () => {
  const calls = [];
  const headers = {inv: {documentType: 'INVOICE', documentStatus: 'DRAFT'}, cr: {documentType: 'CREDIT_NOTE', documentStatus: 'DRAFT'}, raw: {}};
  const native = async (g, r) => {calls.push(r);
    let m = r.path.match(/^\/api\/purchase-orders\/([^/]+)\/detail$/); if (m) return {ok: true, status: 200, data: detail(m[1])};
    m = r.path.match(/^\/api\/purchase-orders\/([^/]+)\/printed-total$/); if (m) return {ok: true, status: 200, data: headers[m[1]]};
    if (r.method === 'PATCH' && r.body.status === 'FINAL') return {ok: true, status: 200, data: {status: 'FINAL', awaitingInvoice: true}};
    if (r.method === 'PATCH' && r.body.status === 'INVOICED') return {ok: true, status: 200, data: {status: 'INVOICED'}};
    if (r.path === '/api/purchase-orders/value-only-credit') return {ok: true, status: 200, data: {results: r.body.orderIds.map(orderId => ({orderId, ok: true, creditDocumentId: 'cd'}))}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const missing = await callClaudeTool(grant(), 'mws_prepare_finalize_purchase_drafts', {storeId: 'st', orderIds: ['inv'], postStock: false}, ctx);
  assert.equal(missing.ok, false); assert.match(missing.reason, /αιτιολογία/);
  const staff = await callClaudeTool(grant('STAFF'), 'mws_prepare_finalize_purchase_drafts', {storeId: 'st', orderIds: ['inv'], postStock: false, stockReason: 'εμπόρευμα αλλού'}, ctx);
  assert.equal(staff.ok, false);
  const p = await callClaudeTool(grant(), 'mws_prepare_finalize_purchase_drafts', {storeId: 'st', orderIds: ['inv', 'cr', 'raw'], postStock: false, stockReason: 'Παραδόθηκε σε άλλο κατάστημα'}, ctx);
  assert.equal(p.ok, true); assert.equal(p.count, 2); assert.equal(p.skipped[0].orderId, 'raw'); assert.match(p.skipped[0].reason, /κινούσε απόθεμα/);
  assert.ok(!calls.some(c => c.method !== 'GET'));
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.invoiced, 2); assert.equal(done.failed, 0);
  const patches = calls.filter(c => c.method === 'PATCH');
  assert.deepEqual(patches.map(c => c.body.status), ['FINAL', 'INVOICED']);
  assert.equal(patches[0].body.requireAwaitingInvoice, true);
  assert.deepEqual(patches[1].body.excludeStockLineIds, ['inv-l1']); assert.equal(patches[1].body.stockExclusionReason, 'Παραδόθηκε σε άλλο κατάστημα');
  const credit = calls.find(c => c.path === '/api/purchase-orders/value-only-credit');
  assert.deepEqual(credit.body.orderIds, ['cr']); assert.match(credit.body.reason, /Χωρίς κίνηση αποθήκης/);
});

test('21/12 no-stock finalize stops before invoicing when the finalize did not stay awaiting invoice', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path.endsWith('/detail')) return {ok: true, status: 200, data: detail('inv')};
    if (r.path.endsWith('/printed-total')) return {ok: true, status: 200, data: {documentType: 'INVOICE', documentStatus: 'DRAFT'}};
    if (r.method === 'PATCH') return {ok: false, status: 409, message: 'Η οριστικοποίηση αυτού του τιμολογίου θα καταχωρούσε απόθεμα.'};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_finalize_purchase_drafts', {storeId: 'st', orderIds: ['inv'], postStock: false, stockReason: 'δείγματα'}, ctx);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.failed, 1); assert.equal(calls.filter(c => c.method === 'PATCH').length, 1);
});

test('21/12 no-stock invoicing: only orders still awaiting invoice; every stock line excluded with the reason', async () => {
  const calls = [];
  const det = {a: detail('a', {status: 'FINAL', awaitingInvoice: true}), b: detail('b', {status: 'FINAL', awaitingInvoice: false})};
  const native = async (g, r) => {calls.push(r);
    const m = r.path.match(/^\/api\/purchase-orders\/([^/]+)\/detail$/); if (m) return {ok: true, status: 200, data: det[m[1]]};
    if (r.method === 'PATCH') return {ok: true, status: 200, data: {status: 'INVOICED'}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_invoice_purchase_orders', {storeId: 'st', orderIds: ['a', 'b'], postStock: false, stockReason: 'Επιστροφή στον προμηθευτή'}, ctx);
  assert.equal(p.count, 1); assert.equal(p.postsStockCount, 0); assert.match(p.skipped[0].reason, /ήδη καταχωριστεί/);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.invoiced, 1);
  const patch = calls.find(c => c.method === 'PATCH');
  assert.deepEqual(patch.body, {status: 'INVOICED', excludeStockLineIds: ['a-l1'], stockExclusionReason: 'Επιστροφή στον προμηθευτή'});
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_invoice_purchase_orders', {storeId: 'st', orderIds: ['a'], stockReason: 'x x x x x'}, ctx));
});
