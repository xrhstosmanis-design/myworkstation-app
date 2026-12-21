import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';
import {loadPurchaseOriginals} from '../src/routes/purchase-order-originals.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});

test('§10: originals of an INVOICED order come from the any-status route (photos + myDATA PDF)', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path.endsWith('/invoice-assistant/source')) return {ok: false, status: 404, message: 'Δεν υπάρχει ενεργό πρόχειρο POS'};
    if (r.path.endsWith('/originals')) return {ok: true, status: 200, data: {status: 'INVOICED', invoiceNumber: '112.274', printedTotal: 342.88,
      pages: [{index: 0, kind: 'MYDATA_PDF', filename: 'a.pdf', mimeType: 'application/pdf', dataUrl: 'data:application/pdf;base64,JVBERg=='}]}};
    return {ok: false, status: 404};};
  const r = await callClaudeTool(grant(), 'mws_invoice_originals', {storeId: 'st1', orderId: 'o1'}, {native, confirmations: createConfirmations()});
  assert.equal(r.ok, true); assert.equal(r.orderStatus, 'INVOICED'); assert.equal(r.pages[0].kind, 'PDF myDATA'); assert.equal(r.documentNumber, '112.274');
  assert.ok(calls.some(c => c.path === '/api/purchase-orders/o1/originals' && c.query.storeId === 'st1'));
});

test('loadPurchaseOriginals: any status, photos first then myDATA PDF, scoped to store', async () => {
  const db = {$queryRaw: async strings => {const sql = strings.join('?');
    if (sql.includes('FROM "PurchaseOrder" o')) return [{id: 'o1', status: 'FINAL', invoiceNumber: 'Τ-1', sourceDocumentId: 'd1'}];
    if (sql.includes('FROM "AiReaderJob" j')) return [{id: 'a1', filename: 'p1.jpg', mimeType: 'image/jpeg', contentData: 'data:image/jpeg;base64,AA'}];
    if (sql.includes('FROM "MyDataInboundDocument" m')) return [{id: 'a2', filename: 'm.pdf', mimeType: 'application/pdf', contentData: 'data:application/pdf;base64,AA'}];
    if (sql.includes('FROM "PurchaseDocument"')) return [{documentNumber: 'Τ-1', totalGross: '10.5', status: 'DRAFT'}];
    return [];}};
  const r = await loadPurchaseOriginals(db, 'c1', 'o1', 'st1');
  assert.deepEqual(r.pages.map(p => p.kind), ['PHOTO', 'MYDATA_PDF']); assert.equal(r.printedTotal, 10.5); assert.equal(r.status, 'FINAL');
});

test('§8: myDATA prefill only for drafts without lines, one native call per draft after approval', async () => {
  const calls = [];
  const det = {e1: {order: {id: 'e1', status: 'NEW', invoiceNumber: 'Σ-1'}, lines: []}, f1: {order: {id: 'f1', status: 'NEW'}, lines: [{id: 'l1'}]}};
  const native = async (g, r) => {calls.push(r);
    const m = r.path.match(/^\/api\/purchase-orders\/([^/]+)\/detail$/);
    if (m) return {ok: true, status: 200, data: {...det[m[1]], totals: {}}};
    if (r.path.endsWith('/prefill')) return {ok: true, status: 200, data: {lineCount: 7}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_mydata_prefill', {storeId: 'st1', orderIds: ['e1', 'f1']}, ctx);
  assert.equal(p.drafts.length, 1); assert.match(p.notAllowed[0].why, /γραμμές/);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.filled, 1); assert.deepEqual(calls.find(c => c.method === 'POST').body, {storeId: 'st1'});
});
