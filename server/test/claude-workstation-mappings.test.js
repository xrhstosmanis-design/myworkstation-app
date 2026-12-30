import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
test('set supplier mappings: preview shows current, identical card is an explicit confirmation, one native call after approval', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/commerce/supplier-item-mappings') return {ok: true, status: 200, data: [{supplierItemCode: 'x1', productId: 'p1', productName: 'ΝΕΡΟ', unitsPerPackage: null}, {supplierItemCode: 'X2', productId: 'p2', productName: 'ΧΥΜΟΣ', unitsPerPackage: '6'}]};
    if (r.path === '/api/owner-products/catalog') return {ok: true, status: 200, data: {p1: [{id: 'p1', name: 'ΝΕΡΟ'}], p2: [{id: 'p2', name: 'ΧΥΜΟΣ'}]}[r.query.productId] || []};
    if (r.path === '/api/commerce/supplier-item-mappings/set') return {ok: true, status: 200, data: {ok: true, done: 2, unchanged: 0, refused: 0, results: r.body.mappings.map(m => ({...m, ok: true}))}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_set_supplier_mappings', {storeId: 'st1', reason: 'διόρθωση', mappings: [
    {supplierId: 's1', supplierCode: 'X1', productId: 'p2'}, {supplierId: 's1', supplierCode: 'x2', productId: 'p2', unitsPerPackage: 6},
    {supplierId: 's1', supplierCode: 'new 7', productId: 'p1', unitsPerPackage: 24}, {supplierId: 's1', supplierCode: 'Z', productId: 'p9'}]}, ctx);
  assert.equal(p.count, 3); assert.equal(p.changes[0].change, 'Αλλαγή είδους'); assert.equal(p.changes[0].currentProduct, 'ΝΕΡΟ');
  assert.equal(p.changes[1].change, 'Ίδια κάρτα: επιβεβαίωση'); assert.equal(p.changes[2].supplierItemCode, 'NEW7'); assert.equal(p.skipped.length, 1);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.done, 2);
  assert.deepEqual(calls.find(c => c.method === 'POST').body.mappings, [{supplierId: 's1', supplierItemCode: 'X1', productId: 'p2'}, {supplierId: 's1', supplierItemCode: 'X2', productId: 'p2', unitsPerPackage: 6}, {supplierId: 's1', supplierItemCode: 'NEW7', productId: 'p1', unitsPerPackage: 24}]);
  assert.equal((await callClaudeTool(grant('STAFF'), 'mws_prepare_set_supplier_mappings', {storeId: 'st1', reason: 'δοκιμή', mappings: [{supplierId: 's1', supplierCode: 'A', productId: 'p1'}]}, ctx)).ok, false);
});

test('apply saved mappings: many drafts, preview only, then one native call per draft with exactly what was shown', async () => {
  const calls = [];
  const need = (orderId, issueDate, codes = ['MAPPING']) => ({orderId, invoiceNumber: orderId, supplierId: 's-' + orderId, supplierName: 'Σ', issueDate, needs: codes.map(code => ({code}))});
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/commerce/invoice-readiness') return {ok: true, status: 200, data: {needs: [need('o1', '2026-12-02'), need('o2', '2026-12-05'), need('old', '2026-11-30'), need('nosup', '2026-12-03', ['SUPPLIER', 'MAPPING']), need('photo', '2026-12-04', ['ORIGINAL']), need('none', '2026-12-06')]}};
    if (r.path === '/api/commerce/supplier-item-mappings') return {ok: true, status: 200, data: [{supplierItemCode: 'a', unitsPerPackage: r.query.supplierId === 's-o1' ? '24' : null}]};
    const id = r.path.split('/')[3];
    if (r.body?.confirmed) return id === 'o2' ? {ok: false, status: 409, message: 'Άλλαξε'} : {ok: true, status: 200, data: {applied: r.body.confirmed.length}};
    return {ok: true, status: 200, data: {matches: id === 'none' ? [] : [{id: `${id}-l`, supplierCode: 'A', description: 'COLA', productId: 'p', productName: 'COLA 330', invoiceUnit: 'PIECE', stockUnitsPerInvoiceUnit: 1, quantity: 2}]}};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_apply_saved_mappings', {storeId: 'st1', from: '2026-12-01'}, ctx);
  assert.equal(p.invoices, 2); assert.equal(p.lines, 2); assert.equal(p.checked, 3);
  assert.deepEqual(p.checkUnits.map(x => [x.orderId, x.mappedUnits]), [['o1', 24]]);
  assert.equal(calls.filter(c => c.body?.confirmed).length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.ok, false); assert.equal(done.invoices, 1); assert.equal(done.lines, 1); assert.deepEqual(done.failed.map(f => f.orderId), ['o2']);
  assert.deepEqual(calls.find(c => c.body?.confirmed && c.path.includes('/o1/')).body, {storeId: 'st1', confirmed: [{id: 'o1-l', productId: 'p', invoiceUnit: 'PIECE', stockUnitsPerInvoiceUnit: 1}]});
  assert.equal((await callClaudeTool(grant('STAFF'), 'mws_prepare_apply_saved_mappings', {storeId: 'st1'}, ctx)).ok, false);
  assert.equal((await callClaudeTool(grant('OWNER'), 'mws_supplier_mapping_suggestions', {storeId: 'st1'}, ctx)).ok, false);
});
