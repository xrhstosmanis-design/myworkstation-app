import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
function stub() {
  const calls = [];
  const db = {p1: {id: 'p1', name: 'ΝΕΡΟ', sku: '1', salePrice: '0.50', vatRate: 13, vatVerified: true, stores: [{storeId: 'st1', storeName: 'Α', salePrice: '0.50', active: true}, {storeId: 'st2', storeName: 'Β', salePrice: '0.60', active: true}]}};
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/owner-products/catalog') return {ok: true, status: 200, data: db[r.query.productId] ? [db[r.query.productId]] : []};
    const m = r.path.match(/^\/api\/owner-products\/([^/]+)\/prices$/);
    if (m && r.method === 'PATCH') {const p = db[m[1]]; p.salePrice = String(r.body.basePrice); if (r.body.vatRate !== undefined) p.vatRate = r.body.vatRate;
      for (const s of r.body.stores) Object.assign(p.stores.find(x => x.storeId === s.storeId), {salePrice: String(s.salePrice), active: s.active});
      return {ok: true, status: 200, data: {ok: true}};}
    return {ok: false, status: 404};};
  return {calls, db, ctx: {native, confirmations: createConfirmations()}};
}

test('product update STORE: only that store is sent; nothing before approval; replay is safe', async () => {
  const {calls, ctx} = stub();
  const p = await callClaudeTool(grant(), 'mws_prepare_product_update', {storeId: 'st1', items: [{productId: 'p1', salePrice: 0.7}, {productId: 'nope', active: false}]}, ctx);
  assert.equal(p.count, 1); assert.equal(p.changes[0].before.salePrice, 0.5); assert.equal(p.changes[0].after.salePrice, 0.7); assert.equal(p.notAllowed.length, 1);
  assert.equal(calls.filter(c => c.method === 'PATCH').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.done, 1);
  const patch = calls.find(c => c.method === 'PATCH');
  assert.deepEqual(patch.body, {basePrice: 0.5, stores: [{storeId: 'st1', active: true, salePrice: 0.7}]});
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(calls.filter(c => c.method === 'PATCH').length, 1);
});

test('product update ALL_STORES with VAT; stale card refused; staff refused', async () => {
  const {calls, db, ctx} = stub();
  const p = await callClaudeTool(grant(), 'mws_prepare_product_update', {storeId: 'st1', scope: 'ALL_STORES', items: [{productId: 'p1', salePrice: 0.8, vatRate: 24}]}, ctx);
  assert.match(p.changes[0].note, /ΦΠΑ/);
  db.p1.stores[1].salePrice = '0.65';
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.failed, 1); assert.match(done.results[0].why, /άλλαξε/);
  assert.equal(calls.filter(c => c.method === 'PATCH').length, 0);
  const q = await callClaudeTool(grant(), 'mws_prepare_product_update', {storeId: 'st1', scope: 'ALL_STORES', items: [{productId: 'p1', salePrice: 0.8, vatRate: 24}]}, ctx);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: q.confirmationId}, ctx);
  assert.deepEqual(calls.find(c => c.method === 'PATCH').body, {basePrice: 0.8, vatRate: 24, vatVerified: true, stores: [{storeId: 'st1', active: true, salePrice: 0.8}, {storeId: 'st2', active: true, salePrice: 0.8}]});
  assert.equal((await callClaudeTool(grant('STAFF'), 'mws_prepare_product_update', {storeId: 'st1', items: [{productId: 'p1', active: false}]}, ctx)).ok, false);
});

test('retail by percent with cost/margin preview; below-cost warning; only existing stores touched', async () => {
  const {calls, db, ctx} = stub();
  db.p1.costPrice = '0.40';
  const p = await callClaudeTool(grant(), 'mws_prepare_product_update', {storeId: 'st1', scope: 'ALL_STORES', items: [{productId: 'p1', changePercent: 10}]}, ctx);
  assert.equal(p.changes[0].after.salePrice, 0.55); assert.equal(p.changes[0].costPrice, 0.4);
  assert.ok(p.changes[0].after.margin.marginPercent > p.changes[0].before.margin.marginPercent);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.deepEqual(calls.find(c => c.method === 'PATCH').body, {basePrice: 0.55, stores: [{storeId: 'st1', active: true, salePrice: 0.55}, {storeId: 'st2', active: true, salePrice: 0.66}]});
  const low = await callClaudeTool(grant(), 'mws_prepare_product_update', {storeId: 'st1', items: [{productId: 'p1', salePrice: 0.3}]}, ctx);
  assert.match(low.changes[0].warning, /κόστος/); assert.equal(low.belowCost, 1);
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_product_update', {storeId: 'st1', items: [{productId: 'p1', salePrice: 1, changePercent: 5}]}, ctx), {code: 'MWS_INVALID_ARGUMENTS'});
});
