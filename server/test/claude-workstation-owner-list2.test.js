import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});

test('§1 printedTotal: preview from native, alone only, posts only after approval', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.method === 'GET' && r.path.endsWith('/printed-total')) return {ok: true, status: 200, data: {ok: true, preview: true, before: {totalGross: 335}, after: {totalGross: 342.88, totalNet: 278.77, totalVat: 64.11}, linesGross: 342.9}};
    if (r.method === 'POST' && r.path.endsWith('/printed-total')) return {ok: true, status: 200, data: {ok: true, before: {totalGross: 335}, after: {totalGross: 342.88}}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const mixed = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {storeId: 'st1', orderId: 'o1', reason: 'Χειρόγραφη είσπραξη', printedTotal: 342.88, finalizeOnly: true}, ctx);
  assert.equal(mixed.ok, false);
  const p = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {storeId: 'st1', orderId: 'o1', reason: 'Χειρόγραφη είσπραξη', printedTotal: 342.88}, ctx);
  assert.equal(p.before.totalGross, 335); assert.equal(p.after.totalGross, 342.88); assert.equal(p.warning, undefined);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.done, 'PURCHASE_PRINTED_TOTAL');
  assert.deepEqual(calls.find(c => c.method === 'POST').body, {storeId: 'st1', totalGross: 342.88, reason: 'Χειρόγραφη είσπραξη · Από Claude'});
});

test('§2 confirmNotDuplicate in bulk finalize: different number + MARK required, ack posted before finalize', async () => {
  const calls = [];
  const dup = {documentId: 'd2', documentNumber: '00 190762', totalGross: 95.16, message: 'Πιθανό διπλό'};
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/purchase-orders/o1/detail') return {ok: true, status: 200, data: {order: {id: 'o1', status: 'NEW', invoiceNumber: '01 166479', supplierId: 's1', supplierName: 'ΜΟΥΧΑΛΗΣ'}, lines: [{id: 'l1', productId: 'p1', quantity: 1, unitCost: 1}], totals: {gross: 95.16}}};
    if (r.path.endsWith('/duplicate-check')) return {ok: true, status: 200, data: {ok: true, invoiceNumber: '01 166479', duplicate: dup}};
    if (r.path.endsWith('/not-duplicate')) return {ok: true, status: 201, data: {ok: true, auditId: 'a1'}};
    if (r.method === 'PATCH') return {ok: true, status: 200, data: {status: 'FINAL'}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const noMark = await callClaudeTool(grant(), 'mws_prepare_finalize_purchase_drafts', {storeId: 'st1', orderIds: ['o1'], confirmNotDuplicate: [{orderId: 'o1', originalMark: '12', reason: 'Διαφορετικά τιμολόγια Μουχαλή'}]}, ctx);
  assert.equal(noMark.ok, false); assert.match(noMark.reason, /MARK/);
  const p = await callClaudeTool(grant(), 'mws_prepare_finalize_purchase_drafts', {storeId: 'st1', orderIds: ['o1'], confirmNotDuplicate: [{orderId: 'o1', originalMark: '400000222333', reason: 'Διαφορετικά τιμολόγια Μουχαλή'}]}, ctx);
  assert.equal(p.ok, true); assert.equal(p.notDuplicate[0].notDuplicateOf.number, '00 190762');
  assert.equal(calls.filter(c => c.method !== 'GET').length, 0);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  const writes = calls.filter(c => c.method !== 'GET');
  assert.equal(writes[0].path, '/api/purchase-orders/o1/not-duplicate'); assert.equal(writes[0].body.mark, '400000222333'); assert.equal(writes[0].body.otherDocumentId, 'd2');
  assert.equal(writes[1].method, 'PATCH');
  dup.documentNumber = '01-166479';
  const same = await callClaudeTool(grant(), 'mws_prepare_finalize_purchase_drafts', {storeId: 'st1', orderIds: ['o1'], confirmNotDuplicate: [{orderId: 'o1', originalMark: '400000222333', reason: 'Διαφορετικά τιμολόγια Μουχαλή'}]}, ctx);
  assert.equal(same.ok, false); assert.match(same.reason, /ίδιο αριθμό/);
});
