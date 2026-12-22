import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';
import {promotionBody, promotionWindow, resultingPrice, overlapsOf} from '../src/integrations/claude-workstation/promotion-tools.js';

// 22/12/2026: προσφορές εταιρειών μέσω Claude (φυλλάδιο/Excel/υπαγόρευση).
const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
const catalog = {
  lays: {id: 'lays', name: "LAY'S ΑΛΑΤΙ 90ΓΡ", sku: '100', salePrice: '2.00', active: true, stores: [{storeId: 'st1', storeName: 'Α', salePrice: '2.20', active: true}, {storeId: 'st2', storeName: 'Β', salePrice: null, active: true}]},
  cola: {id: 'cola', name: 'COCA-COLA 330', sku: '200', salePrice: '1.20', active: true, stores: [{storeId: 'st1', storeName: 'Α', salePrice: '1.20', active: true}, {storeId: 'st2', storeName: 'Β', salePrice: '1.30', active: true}]},
  only1: {id: 'only1', name: 'ΜΟΝΟ ΣΤΟ Α', salePrice: '3', active: true, stores: [{storeId: 'st1', storeName: 'Α', salePrice: '3', active: true}]},
  old: {id: 'old', name: 'ΑΝΕΝΕΡΓΟ', salePrice: '1', active: false, stores: [{storeId: 'st1'}, {storeId: 'st2'}]},
};
const existing = [{id: 'e1', name: 'Παλιά', productId: 'cola', productName: 'COCA-COLA 330', promotionType: 'GIFT', active: true,
  validFrom: '2026-12-20T00:00:00.000Z', validUntil: '2027-01-10T21:59:00.000Z', saleQuantity: 2, bonusQuantity: 1, stores: [{id: 'st2', name: 'Β'}]}];

function harness() {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/owner-products/catalog') return {ok: true, status: 200, data: catalog[r.query.productId] ? [catalog[r.query.productId]] : []};
    if (r.path === '/api/price-catalog/promotions/scoped') return {ok: true, status: 200, data: {items: existing}};
    if (r.path === '/api/price-catalog/promotions/scoped/batch') return {ok: true, status: 201, data: {created: r.body.items.length, storeIds: ['st1', 'st2'], posActive: true}};
    return {ok: false, status: 404};};
  return {calls, ctx: {native, confirmations: createConfirmations()}};
}

test('promotion bodies match the scoped batch contract', () => {
  const w = promotionWindow('2027-01-01', '2027-01-31');
  assert.deepEqual(w, {validFrom: '2027-01-01T00:00', validUntil: '2027-01-31T23:59'});
  assert.equal(promotionWindow('2027-01-01').validUntil, null);
  assert.throws(() => promotionWindow('2027-02-01', '2027-01-01'));
  const percent = promotionBody({productId: 'p', name: 'n', kind: 'PERCENT', value: 20}, ['s'], w);
  assert.deepEqual([percent.promotionType, percent.offerMode, percent.discountPercent, percent.productIds], ['LEAFLET', 'DISCOUNT_PERCENT', 20, ['p']]);
  assert.equal(promotionBody({productId: 'p', kind: 'AMOUNT', value: 0.5}, ['s'], w).discountAmount, 0.5);
  assert.equal(promotionBody({productId: 'p', kind: 'FIXED_PRICE', value: 1.5}, ['s'], w).offerPrice, 1.5);
  const gift = promotionBody({productId: 'p', kind: 'BUY_X_GET_Y', buyQuantity: 2, freeQuantity: 1}, ['s'], w);
  assert.deepEqual([gift.promotionType, gift.saleQuantity, gift.bonusQuantity, gift.discountPercent, gift.giftProductIds], ['GIFT', 2, 1, 100, []]);
  assert.equal(resultingPrice({kind: 'PERCENT', value: 20}, 2.2), 1.76);
  assert.equal(resultingPrice({kind: 'BUY_X_GET_Y', buyQuantity: 2, freeQuantity: 1}, 1.2), 0.8);
  assert.equal(overlapsOf({...gift, productIds: ['cola'], storeIds: ['st2'], validFrom: '2027-01-05T00:00', validUntil: null}, existing).length, 1);
  assert.equal(overlapsOf({...gift, productIds: ['cola'], storeIds: ['st1'], validFrom: '2027-01-05T00:00', validUntil: null}, existing).length, 0);
});

test('prepare shows prices, skips overlaps/missing/inactive and confirms one atomic batch', async () => {
  const {calls, ctx} = harness();
  const p = await callClaudeTool(grant(), 'mws_prepare_promotions', {storeIds: ['st1', 'st2'], company: 'PepsiCo', title: 'Ιανουάριος',
    validFrom: '2027-01-01', validUntil: '2027-01-31', lines: [
      {productId: 'lays', kind: 'PERCENT', value: 20, printed: "Lay's 90g -20%"},
      {productId: 'cola', kind: 'BUY_X_GET_Y', buyQuantity: 2, freeQuantity: 1},
      {productId: 'only1', kind: 'FIXED_PRICE', value: 2.5},
      {productId: 'old', kind: 'AMOUNT', value: 0.2},
      {productId: 'nope', kind: 'PERCENT', value: 10}]}, ctx);
  assert.equal(p.ok, true);
  assert.equal(p.count, 1);
  assert.equal(p.offers[0].product, "LAY'S ΑΛΑΤΙ 90ΓΡ");
  assert.deepEqual(p.offers[0].prices.map(x => [x.price, x.offer]), [[2.2, 1.76], [2, 1.6]]);
  assert.deepEqual(p.skipped.map(x => x.line), [2, 3, 4, 5]);
  assert.match(p.skipped[0].why.join(' '), /Επικαλύπτεται/);
  assert.match(p.skipped[1].why.join(' '), /δεν υπάρχει σε 1/);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.deepEqual([done.ok, done.count], [true, 1]);
  const post = calls.filter(c => c.method === 'POST');
  assert.equal(post.length, 1);
  assert.equal(post[0].path, '/api/price-catalog/promotions/scoped/batch');
  assert.deepEqual(post[0].body.items[0], {productIds: ['lays'], name: "PepsiCo · Ιανουάριος · LAY'S ΑΛΑΤΙ 90ΓΡ", storeIds: ['st1', 'st2'], active: true,
    validFrom: '2027-01-01T00:00', validUntil: '2027-01-31T23:59', promotionType: 'LEAFLET', offerMode: 'DISCOUNT_PERCENT', discountPercent: 20});
});

test('prepare refuses staff, invalid shapes and a fixed price not below the list price', async () => {
  const {ctx} = harness();
  assert.equal((await callClaudeTool(grant('STAFF'), 'mws_prepare_promotions', {storeIds: ['st1'], company: 'X Co', validFrom: '2027-01-01', lines: [{productId: 'lays', kind: 'PERCENT', value: 10}]}, ctx)).ok, false);
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_promotions', {storeIds: ['st1'], company: 'X Co', validFrom: '2027-01-01', lines: [{productId: 'lays', kind: 'BUY_X_GET_Y', value: 1}]}, ctx));
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_promotions', {storeIds: ['st1'], company: 'X Co', validFrom: '2027-01-01', lines: [{productId: 'lays', kind: 'PERCENT', value: 100}]}, ctx));
  const p = await callClaudeTool(grant(), 'mws_prepare_promotions', {storeIds: ['st1'], company: 'X Co', validFrom: '2027-01-01', lines: [{productId: 'lays', kind: 'FIXED_PRICE', value: 2.2}]}, ctx);
  assert.equal(p.ok, false);
  assert.match(p.rows[0].why.join(' '), /δεν είναι χαμηλότερη/);
});

test('list shows only the store and the requested status', async () => {
  const {ctx} = harness();
  const all = await callClaudeTool(grant(), 'mws_promotions', {storeId: 'st2', status: 'ALL'}, ctx);
  assert.deepEqual([all.count, all.items[0].type], [1, '2+1 δώρο']);
  assert.equal((await callClaudeTool(grant(), 'mws_promotions', {storeId: 'st1', status: 'ALL'}, ctx)).count, 0);
});

test('native batch route is one transaction with the shared overlap guard and same-product bundles', async () => {
  const {readFile} = await import('node:fs/promises');
  const route = await readFile(new URL('../src/routes/price-catalog-promotion-guard.js', import.meta.url), 'utf8');
  const at = route.indexOf('router.post("/promotions/scoped/batch"');
  assert.ok(at > 0);
  const body = route.slice(at, route.indexOf('router.patch(', at));
  assert.match(body, /\.max\(200\)|batchBody\.parse/);
  assert.match(body, /prisma\.\$transaction\(tx=>createScopedPromotionBatch\(req\.user,items,tx,\{allowSameProductBundles:true\}\)/);
  assert.match(body, /routeError\(/);
  assert.ok(route.indexOf('router.use(requireAccess)') < at, 'staff writes stay refused by requireAccess');
});
