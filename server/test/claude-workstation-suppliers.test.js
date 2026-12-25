import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
function stub({existing = null, aade = 'ok'} = {}) {
  const calls = [], state = {existing};
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/commerce/vat-lookup') {
      if (r.query.localOnly === '1') return {ok: true, status: 200, data: {valid: Boolean(state.existing), existingSupplier: state.existing}};
      if (r.query.official === '1') return aade === 'ok' ? {ok: true, status: 200, data: {valid: true, taxId: r.query.taxId, name: 'ΜΑΡΚΟΣ  Α.Ε.', address: 'ΟΔΟΣ 1 10431 ΑΘΗΝΑ', city: 'ΑΘΗΝΑ', existingSupplier: null}}
        : {ok: false, status: 409, message: 'Δεν έχει ενεργοποιηθεί'};
      return {ok: true, status: 200, data: {valid: true, name: 'MARKOS SA', address: 'ATHINA', existingSupplier: null}};
    }
    if (r.method === 'POST' && r.path === '/api/commerce/suppliers') {state.existing = {id: 'sup9', name: r.body.name}; return {ok: true, status: 201, data: {id: 'sup9', name: r.body.name}};}
    return {ok: false, status: 404};};
  return {calls, ctx: {native, confirmations: createConfirmations()}};
}

test('new supplier: AADE data, created only after approval, replay does not duplicate', async () => {
  const {calls, ctx} = stub();
  const p = await callClaudeTool(grant(), 'mws_prepare_new_supplier', {storeId: 'st1', taxId: '094 019 245', name: 'αγνοείται'}, ctx);
  assert.equal(p.ok, true); assert.equal(p.supplier.name, 'ΜΑΡΚΟΣ Α.Ε.'); assert.equal(p.supplier.taxId, '094019245'); assert.equal(p.source, 'ΑΑΔΕ');
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.supplierId, 'sup9');
  assert.deepEqual(calls.find(c => c.method === 'POST').body, {name: 'ΜΑΡΚΟΣ Α.Ε.', taxId: '094019245', address: 'ΟΔΟΣ 1 10431 ΑΘΗΝΑ', city: 'ΑΘΗΝΑ'});
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(calls.filter(c => c.method === 'POST').length, 1);
});

test('new supplier: existing VAT returns the existing one; VIES fallback; staff and bad VAT refused', async () => {
  const a = stub({existing: {id: 'sup1', name: 'ΥΠΑΡΧΩΝ', taxId: '094019245'}});
  const e = await callClaudeTool(grant(), 'mws_prepare_new_supplier', {storeId: 'st1', taxId: '094019245'}, a.ctx);
  assert.equal(e.exists, true); assert.equal(e.supplier.id, 'sup1'); assert.equal(e.confirmationId, undefined);
  const b = stub({aade: 'off'});
  const v = await callClaudeTool(grant(), 'mws_prepare_new_supplier', {storeId: 'st1', taxId: '094019245'}, b.ctx);
  assert.equal(v.source, 'VIES'); assert.equal(v.supplier.name, 'MARKOS SA');
  assert.equal((await callClaudeTool(grant('STAFF'), 'mws_prepare_new_supplier', {storeId: 'st1', taxId: '094019245'}, b.ctx)).ok, false);
  assert.match((await callClaudeTool(grant(), 'mws_prepare_new_supplier', {storeId: 'st1', taxId: '12345'}, b.ctx)).reason, /9 ψηφία/);
});

test('λίστα 2 §6: new supplier is assigned to drafts without supplier; existing supplier is offered for assignment', async () => {
  const calls = [], orders = {d1: {id: 'd1', status: 'NEW', supplierId: null, invoiceNumber: 'Σ-1'}, d2: {id: 'd2', status: 'NEW', supplierId: 'x', invoiceNumber: 'Σ-2'}};
  let existing = null;
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/commerce/vat-lookup') return r.query.localOnly === '1' ? {ok: true, status: 200, data: {existingSupplier: existing}}
      : {ok: true, status: 200, data: {valid: true, name: 'ΣΙΓΜΑ ΑΤΤΙΚΗΣ', existingSupplier: null}};
    const m = r.path.match(/^\/api\/purchase-orders\/([^/]+)\/detail$/);
    if (m) return {ok: true, status: 200, data: {order: orders[m[1]], lines: []}};
    if (r.method === 'POST' && r.path === '/api/commerce/suppliers') {existing = {id: 'sNew', name: r.body.name}; return {ok: true, status: 201, data: {id: 'sNew', name: r.body.name}};}
    if (r.method === 'PATCH') return {ok: true, status: 200, data: {}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_new_supplier', {storeId: 'st1', taxId: '094019245', assignToOrderIds: ['d1', 'd2']}, ctx);
  assert.equal(p.assignTo.length, 1); assert.equal(p.notAssignable[0].orderId, 'd2');
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.supplierId, 'sNew'); assert.deepEqual(done.assigned, [{orderId: 'd1', ok: true}]);
  assert.deepEqual(calls.find(c => c.method === 'PATCH'), {method: 'PATCH', path: '/api/purchase-orders/d1', body: {supplierId: 'sNew'}, storeId: 'st1'});
  orders.d3 = {id: 'd3', status: 'NEW', supplierId: null};
  const q = await callClaudeTool(grant(), 'mws_prepare_new_supplier', {storeId: 'st1', taxId: '094019245', assignToOrderIds: ['d3']}, ctx);
  assert.equal(q.exists, true); assert.ok(q.confirmationId);
  const d = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: q.confirmationId}, ctx);
  assert.equal(d.done, 'ASSIGN_SUPPLIER');
});

test('ΔΡΑΚΟΥ: same-name supplier without ΑΦΜ gets the ΑΦΜ instead of a duplicate, and drafts are assigned', async () => {
  const calls = [];
  const sup = [{id: 'old', name: 'Μουχαλής  Α.Ε.', taxId: null, active: true}, {id: 'other', name: 'ΑΛΛΟΣ', taxId: null, active: true}];
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/commerce/vat-lookup') return r.query.localOnly === '1' ? {ok: true, status: 200, data: {existingSupplier: null}}
      : {ok: true, status: 200, data: {valid: true, name: 'ΜΟΥΧΑΛΗΣ Α.Ε.', existingSupplier: null}};
    if (r.method === 'GET' && r.path === '/api/commerce/suppliers') return {ok: true, status: 200, data: sup};
    const m = r.path.match(/^\/api\/purchase-orders\/([^/]+)\/detail$/);
    if (m) return {ok: true, status: 200, data: {order: {id: m[1], status: 'NEW', supplierId: null}}};
    if (r.method === 'PATCH') return {ok: true, status: 200, data: {id: 'old', name: 'Μουχαλής  Α.Ε.'}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_new_supplier', {storeId: 'st1', taxId: '999211633', assignToOrderIds: ['d1']}, ctx);
  assert.equal(p.exists, true); assert.equal(p.supplier.id, 'old'); assert.ok(p.confirmationId);
  const d = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(d.done, 'SET_SUPPLIER_TAX_ID'); assert.equal(d.ok, true);
  assert.deepEqual(calls.find(c => c.method === 'PATCH' && c.path.includes('suppliers')).body, {taxId: '999211633'});
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  sup.push({id: 'dup', name: 'ΜΟΥΧΑΛΗΣ ΑΕ', taxId: '', active: true});
  const q = await callClaudeTool(grant(), 'mws_prepare_new_supplier', {storeId: 'st1', taxId: '999211633'}, ctx);
  assert.equal(q.ok, false); assert.equal(q.candidates.length, 2);
});
