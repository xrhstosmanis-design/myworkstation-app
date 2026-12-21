import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
test('set supplier mappings: preview shows current, skips identical, one native call after approval', async () => {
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
  assert.equal(p.count, 2); assert.equal(p.changes[0].change, 'Αλλαγή είδους'); assert.equal(p.changes[0].currentProduct, 'ΝΕΡΟ');
  assert.equal(p.changes[1].supplierItemCode, 'NEW7'); assert.equal(p.skipped.length, 2);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.done, 2);
  assert.deepEqual(calls.find(c => c.method === 'POST').body.mappings, [{supplierId: 's1', supplierItemCode: 'X1', productId: 'p2'}, {supplierId: 's1', supplierItemCode: 'NEW7', productId: 'p1', unitsPerPackage: 24}]);
  assert.equal((await callClaudeTool(grant('STAFF'), 'mws_prepare_set_supplier_mappings', {storeId: 'st1', reason: 'δοκιμή', mappings: [{supplierId: 's1', supplierCode: 'A', productId: 'p1'}]}, ctx)).ok, false);
});
