import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool, listClaudeTools} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';
import {requestUuid} from '../src/integrations/claude-workstation/product-tools.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
const options = {vatDepartments: [{id: 'v13', description: 'ΦΠΑ 13%', vatRate: '13', cashRegisterDepartment: 2}, {id: 'v24', description: 'ΦΠΑ 24%', vatRate: '24'}],
  taxonomy: {categories: [{id: 'cat1', name: 'ΝΕΡΑ'}], subcategories: [{id: 'sub1', categoryId: 'cat1', name: 'ΕΜΦΙΑΛΩΜΕΝΑ'}]}, brands: [], suppliers: [{id: 'sp1', name: 'FRESH SNACK AE'}]};

function stub({archive = [], mergePreview} = {}) {
  const calls = [];
  const native = async (g, r) => {
    calls.push(r);
    if (r.path === '/api/owner-products/new-card/options') return {ok: true, status: 200, data: options};
    if (r.path === '/api/inventory-archive') return {ok: true, status: 200, data: {items: archive}};
    if (r.path === '/api/owner-products/new-card') return {ok: true, status: 201, data: {id: 'p-new', sku: '10123', idempotent: false}};
    if (r.path === '/api/owner-products/merge/preview') return {ok: true, status: 200, data: mergePreview};
    if (r.path === '/api/owner-products/merge/confirm') return {ok: true, status: 200, data: {ok: true, targetId: 'a', merged: 1, combinedStock: 15}};
    return {ok: false, status: 404};
  };
  return {calls, ctx: {native, confirmations: createConfirmations()}};
}
const writes = calls => calls.filter(c => c.method === 'POST' && !c.path.endsWith('/merge/preview'));

test('product tools are listed; prepares are read-only', () => {
  const names = listClaudeTools().map(t => t.name);
  for (const n of ['mws_product_card_options', 'mws_prepare_new_product', 'mws_prepare_merge_products']) assert.ok(names.includes(n), n);
});

test('new product: validated against native options, no write before confirm, stable requestId on replay', async () => {
  const {calls, ctx} = stub();
  const p = await callClaudeTool(grant(), 'mws_prepare_new_product', {storeId: 'st1', name: 'ΝΕΡΟ ΖΑΓΟΡΙ 500ML', vatDepartmentId: 'v13', salePrice: 0.5, costPrice: 0.18,
    categoryId: 'cat1', subcategoryId: 'sub1', barcodes: [{barcode: '5201234567890'}], supplierId: 'sp1', supplierCode: 'ZAG500'}, ctx);
  assert.equal(p.ok, true); assert.equal(p.vat, 'ΦΠΑ 13% (13%)'); assert.equal(p.active, true); assert.equal(p.openingStock, 0);
  assert.equal(writes(calls).length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.productId, 'p-new');
  const again = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(again.replay, true);
  const w = writes(calls); assert.equal(w.length, 1);
  const body = w[0].body;
  assert.match(body.requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(body.vatDepartmentId, 'v13'); assert.equal(body.vatRate, 13); assert.equal(body.openingStock, 0);
  assert.deepEqual(body.barcodes, [{barcode: '5201234567890', unitMultiplier: 1, salePrice: null, name: null}]);
  assert.deepEqual(body.supplierCodes, [{supplierId: 'sp1', supplierCode: 'ZAG500'}]);
});

test('new product: unknown VAT department, foreign subcategory and existing barcode are refused before confirm', async () => {
  const {calls, ctx} = stub({archive: [{productId: 'p9', name: 'ΝΕΡΟ 500ML', barcode: '5201219000118'}]});
  const vat = await callClaudeTool(grant(), 'mws_prepare_new_product', {storeId: 'st1', name: 'Χ ΝΕΟ', vatDepartmentId: 'zzz', salePrice: 1}, ctx);
  assert.equal(vat.ok, false); assert.equal(vat.vatDepartments.length, 2);
  const sub = await callClaudeTool(grant(), 'mws_prepare_new_product', {storeId: 'st1', name: 'Χ ΝΕΟ', vatDepartmentId: 'v24', salePrice: 1, subcategoryId: 'sub1'}, ctx);
  assert.equal(sub.ok, false);
  const dup = await callClaudeTool(grant(), 'mws_prepare_new_product', {storeId: 'st1', name: 'Χ ΝΕΟ', vatDepartmentId: 'v13', salePrice: 1, barcodes: [{barcode: '5201219000118'}]}, ctx);
  assert.equal(dup.ok, false); assert.equal(dup.existing[0].productId, 'p9');
  const zero = await callClaudeTool(grant(), 'mws_prepare_new_product', {storeId: 'st1', name: 'Χ ΝΕΟ', vatDepartmentId: 'v13', salePrice: 0}, ctx);
  assert.equal(zero.active, false);
  assert.equal(writes(calls).length, 0);
});

test('merge: native blockers stop it; clean preview → confirm with previewHash, reason and stable requestId', async () => {
  const rows = [{id: 'a', name: 'ΝΕΡΟ 500ML', unit: 'PIECE', currentStock: 10, salePrice: '0.5', vatRate: '13'}, {id: 'b', name: 'ΝΕΡΟ 0,5', unit: 'PIECE', currentStock: 5, salePrice: '0.5', vatRate: '13'}];
  const blocked = stub({mergePreview: {rows, blockers: ['Υπάρχει ανοικτή απογραφή με επιλεγμένο είδος.'], previewHash: 'h'.repeat(64), combinedStock: 15, barcodes: []}});
  const b = await callClaudeTool(grant(), 'mws_prepare_merge_products', {storeId: 'st1', productIds: ['a', 'b'], targetId: 'a', reason: 'Διπλή καρτέλα'}, blocked.ctx);
  assert.equal(b.ok, false); assert.match(b.blockers[0], /απογραφή/);
  const {calls, ctx} = stub({mergePreview: {rows, blockers: [], previewHash: 'h'.repeat(64), combinedStock: 15, barcodes: [{barcode: '1'}]}});
  const bad = await callClaudeTool(grant(), 'mws_prepare_merge_products', {storeId: 'st1', productIds: ['a', 'b'], targetId: 'z', reason: 'Διπλή'}, ctx);
  assert.equal(bad.ok, false);
  const p = await callClaudeTool(grant(), 'mws_prepare_merge_products', {storeId: 'st1', productIds: ['a', 'b'], targetId: 'a', reason: 'Διπλή καρτέλα'}, ctx);
  assert.equal(p.ok, true); assert.equal(p.keep.productId, 'a'); assert.equal(p.merged[0].productId, 'b'); assert.equal(p.combinedStock, 15);
  assert.equal(writes(calls).length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.merged, 1);
  const w = writes(calls); assert.equal(w.length, 1);
  assert.deepEqual({...w[0].body, requestId: 'x'}, {storeId: 'st1', productIds: ['a', 'b'], targetId: 'a', previewHash: 'h'.repeat(64), reason: 'Διπλή καρτέλα', requestId: 'x', confirm: true});
  assert.equal(requestUuid('k'), requestUuid('k')); assert.notEqual(requestUuid('k'), requestUuid('l'));
});

test('§5 bulk new products: same checks per item, existing barcode refused, missing barcode flagged, one approval', async () => {
  const {createConfirmations} = await import('../src/integrations/claude-workstation/confirmations.js');
  const {callClaudeTool} = await import('../src/integrations/claude-workstation/tools.js');
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/owner-products/new-card/options') return {ok: true, status: 200, data: {vatDepartments: [{id: 'v13', description: 'Τρόφιμα', vatRate: 13, active: true}], categories: [], subcategories: [], productCompanies: [], suppliers: []}};
    if (r.path === '/api/inventory-archive') return {ok: true, status: 200, data: {items: r.query.q === '5200000000001' ? [{barcode: '5200000000001', productId: 'x', name: 'Υπάρχει'}] : []}};
    if (r.path === '/api/owner-products/new-card') return {ok: true, status: 201, data: {id: 'new-' + calls.length, sku: '100'}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const g = {kind: 'OWNER', displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind: 'OWNER', authorization: 'Bearer n'}};
  const p = await callClaudeTool(g, 'mws_prepare_new_products', {storeId: 'st1', products: [
    {name: 'Νέο Α', vatDepartmentId: 'v13', salePrice: 1, barcodes: [{barcode: '5201234567890'}]},
    {name: 'Νέο Β', vatDepartmentId: 'v13', salePrice: 2},
    {name: 'Υπάρχον', vatDepartmentId: 'v13', salePrice: 3, barcodes: [{barcode: '5200000000001'}]}]}, ctx);
  assert.equal(p.ok, true, JSON.stringify(p)); assert.equal(p.products.length, 2); assert.equal(p.refused.length, 1); assert.deepEqual(p.withoutBarcode, ['Νέο Β']);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(g, 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.created, 2); assert.deepEqual(done.withoutBarcode, ['Νέο Β']);
  const ids = calls.filter(c => c.method === 'POST').map(c => c.body.requestId);
  assert.equal(new Set(ids).size, 2);
});
