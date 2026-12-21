import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
const orders = {o1: {id: 'o1', status: 'NEW', invoiceNumber: 'ΠΡΟΜ-1', supplierName: 'ΤΡΑΠΕΖΑ', totals: {gross: 2.48}}, o2: {id: 'o2', status: 'FINAL', invoiceNumber: 'Τ-2'},
  o3: {id: 'o3', status: 'ARCHIVED', invoiceNumber: 'Τ-3', totals: {gross: 10}}};
function stub() {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    const m = r.path.match(/^\/api\/purchase-orders\/([^/]+)\/detail$/);
    if (m) return orders[m[1]] ? {ok: true, status: 200, data: {order: orders[m[1]], lines: [], totals: orders[m[1]].totals || {gross: 0}}} : {ok: false, status: 404};
    if (r.path.endsWith('-batch')) return {ok: true, status: 200, data: {ok: true, done: r.body.orderIds.length, refused: 0, results: r.body.orderIds.map(orderId => ({orderId, ok: true}))}};
    return {ok: false, status: 404};};
  return {calls, ctx: {native, confirmations: createConfirmations()}};
}

test('archive: only drafts are offered, reason required, one batch call after approval, replay-safe', async () => {
  const {calls, ctx} = stub();
  const p = await callClaudeTool(grant(), 'mws_prepare_archive_purchase_invoices', {storeId: 'st1', orderIds: ['o1', 'o2', 'o9'], reason: 'προμήθεια τράπεζας'}, ctx);
  assert.equal(p.ok, true); assert.equal(p.count, 1); assert.equal(p.notAllowed.length, 2); assert.equal(p.totalGross, 2.48);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.done, 1);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  const posts = calls.filter(c => c.method === 'POST');
  assert.equal(posts.length, 1); assert.equal(posts[0].path, '/api/purchase-orders/archive-batch');
  assert.deepEqual(posts[0].body, {storeId: 'st1', orderIds: ['o1'], reason: 'προμήθεια τράπεζας'});
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_archive_purchase_invoices', {storeId: 'st1', orderIds: ['o1'], reason: 'x'}, ctx), {code: 'MWS_INVALID_ARGUMENTS'});
  const staff = await callClaudeTool(grant('STAFF'), 'mws_prepare_archive_purchase_invoices', {storeId: 'st1', orderIds: ['o1'], reason: 'δοκιμή'}, ctx);
  assert.equal(staff.ok, false);
});

test('restore=true offers only archived invoices and calls unarchive-batch', async () => {
  const {calls, ctx} = stub();
  const p = await callClaudeTool(grant(), 'mws_prepare_archive_purchase_invoices', {storeId: 'st1', orderIds: ['o1', 'o3'], reason: 'λάθος αρχειοθέτηση', restore: true}, ctx);
  assert.equal(p.count, 1); assert.equal(p.invoices[0].orderId, 'o3');
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(calls.find(c => c.method === 'POST').path, '/api/purchase-orders/unarchive-batch');
});

test('draft as expense: expense document + approval, then archive with reason; credit notes refused', async () => {
  const calls = [];
  const det = {e1: {order: {id: 'e1', status: 'NEW', invoiceNumber: 'ΠΡΟΜ-7', supplierName: 'ΤΡΑΠΕΖΑ ΠΕΙΡΑΙΩΣ', invoiceIssueDate: '2026-12-01'}, totals: {net: 2, vat: 0.48, gross: 2.48}},
    c1: {order: {id: 'c1', status: 'NEW', isCreditNote: true, invoiceIssueDate: '2026-12-01'}, totals: {net: 1, vat: 0.24, gross: 1.24}}};
  const native = async (g, r) => {calls.push(r);
    const m = r.path.match(/^\/api\/purchase-orders\/([^/]+)\/detail$/);
    if (m) return {ok: true, status: 200, data: {...det[m[1]], lines: []}};
    if (r.path.endsWith('/expense-documents')) return {ok: true, status: 201, data: {id: 'expense_x'}};
    if (r.path.endsWith('/approve')) return {ok: true, status: 200, data: {status: 'APPROVED'}};
    if (r.path.endsWith('/archive-batch')) return {ok: true, status: 200, data: {results: r.body.orderIds.map(orderId => ({orderId, ok: true}))}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_drafts_as_expense', {storeId: 'st1', orderIds: ['e1', 'c1'], reason: 'προμήθεια τράπεζας'}, ctx);
  assert.equal(p.count, 1); assert.match(p.notAllowed[0].why, /Πιστωτικό/);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.expenses, 1); assert.equal(done.archived, 1);
  const posts = calls.filter(c => c.method === 'POST').map(c => c.path);
  assert.deepEqual(posts, ['/api/transactions/stores/st1/expense-documents', '/api/transactions/stores/st1/expense-documents/expense_x/approve', '/api/purchase-orders/archive-batch']);
  const body = calls.find(c => c.path.endsWith('/expense-documents')).body;
  assert.deepEqual(body, {documentNumber: 'ΠΡΟΜ-7', documentDate: '2026-12-01', issuer: 'ΤΡΑΠΕΖΑ ΠΕΙΡΑΙΩΣ', description: 'προμήθεια τράπεζας', totalNet: 2, totalVat: 0.48, totalGross: 2.48, idempotencyKey: 'claude-expense-e1'});
});
