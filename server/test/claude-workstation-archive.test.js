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
  const p = await callClaudeTool(grant(), 'mws_prepare_archive_purchase_invoices', {storeId: 'st1', orderIds: ['o1', 'o2', 'o9'], reason: 'προμήθεια τράπεζας', reasonCategory: 'NOT_MERCHANDISE'}, ctx);
  assert.equal(p.ok, true); assert.equal(p.count, 1); assert.equal(p.notAllowed.length, 2); assert.equal(p.totalGross, 2.48);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.done, 1);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  const posts = calls.filter(c => c.method === 'POST');
  assert.equal(posts.length, 1); assert.equal(posts[0].path, '/api/purchase-orders/archive-batch');
  assert.deepEqual(posts[0].body, {storeId: 'st1', orderIds: ['o1'], reason: 'Δεν είναι εμπόρευμα: προμήθεια τράπεζας'});
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_archive_purchase_invoices', {storeId: 'st1', orderIds: ['o1'], reason: 'x', reasonCategory: 'OLD'}, ctx), {code: 'MWS_INVALID_ARGUMENTS'});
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

test('value-only credit notes: only draft credit notes, one native call after approval, staff refused', async () => {
  const calls = [];
  const det = {k1: {order: {id: 'k1', status: 'NEW', isCreditNote: true, invoiceNumber: 'ΠΙΣΤ-9', supplierName: 'ΜΑΡΚΟΣ', invoiceIssueDate: '2026-12-10'}, totals: {net: -10, vat: -2.4, gross: -12.4}},
    i1: {order: {id: 'i1', status: 'NEW', invoiceNumber: 'Τ-1', supplierName: 'ΜΑΡΚΟΣ'}, totals: {net: 1, vat: 0.24, gross: 1.24}}};
  const native = async (g, r) => {calls.push(r);
    const m = r.path.match(/^\/api\/purchase-orders\/([^/]+)\/detail$/);
    if (m) return {ok: true, status: 200, data: {...det[m[1]], lines: []}};
    if (r.path === '/api/purchase-orders/value-only-credit') return {ok: true, status: 200, data: {ok: true, done: 1, refused: 0, results: [{orderId: 'k1', ok: true, creditDocumentId: 'cd1'}]}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const staff = await callClaudeTool(grant('STAFF'), 'mws_prepare_value_credit_notes', {storeId: 'st1', orderIds: ['k1'], reason: 'έκπτωση τζίρου', category: 'TURNOVER_DISCOUNT'}, ctx);
  assert.equal(staff.ok, false);
  const p = await callClaudeTool(grant(), 'mws_prepare_value_credit_notes', {storeId: 'st1', orderIds: ['k1', 'i1'], reason: 'έκπτωση τζίρου', category: 'TURNOVER_DISCOUNT'}, ctx);
  assert.equal(p.count, 1); assert.equal(p.totalGross, 12.4); assert.match(p.notAllowed[0].why, /Δεν είναι πιστωτικό/);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.done, 1); assert.equal(done.results[0].creditDocumentId, 'cd1');
  const post = calls.find(c => c.method === 'POST');
  assert.deepEqual(post.body, {storeId: 'st1', orderIds: ['k1'], reason: 'έκπτωση τζίρου', category: 'TURNOVER_DISCOUNT'});
});

test('archivePaid is sent only when asked, never on restore', async () => {
  const {calls, ctx} = stub(), base = {storeId: 'st1', reason: 'πριν από την απογραφή'};
  const run = async extra => {const p = await callClaudeTool(grant(), 'mws_prepare_archive_purchase_invoices', {...base, ...extra}, ctx); await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx); return {p, body: calls.filter(c => c.method === 'POST').at(-1).body};};
  assert.equal(Object.hasOwn((await run({orderIds: ['o1'], reasonCategory: 'OLD'})).body, 'archivePaid'), false);
  const paid = await run({orderIds: ['o1'], reasonCategory: 'OLD', archivePaid: true});
  assert.equal((await run({orderIds: ['o1'], reasonCategory: 'OLD', archivePaid: 'true'})).body.archivePaid, true);
  assert.equal(Object.hasOwn((await run({orderIds: ['o1'], reasonCategory: 'OLD', archivePaid: 'false'})).body, 'archivePaid'), false);
  assert.equal(paid.body.archivePaid, true); assert.match(paid.p.effect, /πληρωμή τους μένει/);
  assert.equal(Object.hasOwn((await run({orderIds: ['o3'], restore: true, archivePaid: true})).body, 'archivePaid'), false);
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_archive_purchase_invoices', {...base, orderIds: ['o1'], reasonCategory: 'OLD', archivePaid: 'ναι'}, ctx), {code: 'MWS_INVALID_ARGUMENTS'});
});

test('supplier expense rule: preview names the supplier, one native call after approval, staff refused, category required', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/supplier-expense-rules' && r.method === 'GET') return {ok: true, status: 200, data: {rules: [], supplier: r.query.supplierId === 'sup1' ? {id: 'sup1', name: 'ΚΕΝΤΡΟ ΚΙΝΗΤΗΣ', taxId: '094507530'} : null}};
    if (r.path === '/api/supplier-expense-rules' && r.method === 'POST') return {ok: true, status: 200, data: {ok: true, supplierName: 'ΚΕΝΤΡΟ ΚΙΝΗΤΗΣ', category: r.body.category, removed: false}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_supplier_expense_rule', {storeId: 'st1', supplierId: 'sup1', category: 'TELECOM', reason: 'κάρτες PAYSAFE'}, ctx);
  assert.equal(p.ok, true); assert.equal(p.supplier.name, 'ΚΕΝΤΡΟ ΚΙΝΗΤΗΣ'); assert.equal(p.category, 'Τηλεφωνία/Internet');
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.ok, true); assert.equal(done.category, 'Τηλεφωνία/Internet');
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  const posts = calls.filter(c => c.method === 'POST');
  assert.equal(posts.length, 1); assert.deepEqual(posts[0].body, {storeId: 'st1', supplierId: 'sup1', category: 'TELECOM', reason: 'κάρτες PAYSAFE'});
  assert.equal((await callClaudeTool(grant(), 'mws_prepare_supplier_expense_rule', {storeId: 'st1', supplierId: 'nope', category: 'TELECOM', reason: 'κάρτες'}, ctx)).ok, false);
  assert.equal((await callClaudeTool(grant(), 'mws_prepare_supplier_expense_rule', {storeId: 'st1', supplierId: 'sup1', reason: 'κάρτες'}, ctx)).ok, false);
  assert.equal((await callClaudeTool(grant('STAFF'), 'mws_prepare_supplier_expense_rule', {storeId: 'st1', supplierId: 'sup1', category: 'TELECOM', reason: 'κάρτες'}, ctx)).ok, false);
});
