import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';
import {createNativeClient} from '../src/integrations/claude-workstation/native-client.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
function stub({devices = [{id: 'd1', name: 'Ταμείο', status: 'ONLINE'}]} = {}) {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path.endsWith('/devices') && r.method === 'GET') return {ok: true, status: 200, data: {devices, maximumDevices: 4}};
    if (r.path.endsWith('/devices') && r.method === 'POST') return {ok: true, status: 201, data: {id: 'd9', name: r.body.name, pairing: 'P'.repeat(43), pairingExpiresAt: 'x'}};
    if (r.path.endsWith('/quote')) return r.body.barcode === '5201111111111' ? {ok: true, status: 200, data: {name: 'Νερό', price: 0.5}} : {ok: false, status: 404, message: 'Δεν βρέθηκε'};
    if (r.path.endsWith('/shelf-checks') && r.method === 'GET') return {ok: true, status: 200, data: {checks: [{barcode: '5201111111111', name: 'Νερό', observedCents: 40, activeCents: 50, status: 'PRINT_REQUIRED'}]}};
    if (r.path.endsWith('/shelf-checks') && r.method === 'PUT') return {ok: true, status: 200, data: {status: r.body.cents === 50 ? 'MATCH' : 'PRINT_REQUIRED'}};
    if (r.method === 'DELETE') return {ok: true, status: 204, data: null};
    if (r.path.endsWith('/catalog-changes') || r.path.endsWith('/daily-report')) return {ok: true, status: 200, data: {}};
    return {ok: false, status: 404};};
  return {calls, ctx: {native, publicOrigin: 'https://mws.example', confirmations: createConfirmations()}};
}

test('price checker overview + quote; staff refused', async () => {
  const {ctx} = stub();
  const o = await callClaudeTool(grant(), 'mws_price_checker_overview', {storeId: 'st1'}, ctx);
  assert.equal(o.devices.list[0].name, 'Ταμείο'); assert.equal(o.shelfLabels.needNewLabel[0].activePrice, 0.5);
  const q = await callClaudeTool(grant(), 'mws_price_checker_quote', {storeId: 'st1', barcodes: ['5201111111111', '5209999999999']}, ctx);
  assert.equal(q.quotes[0].price, 0.5); assert.equal(q.quotes[1].found, false);
  assert.equal((await callClaudeTool(grant('STAFF'), 'mws_price_checker_overview', {storeId: 'st1'}, ctx)).ok, false);
});

test('add device returns pairing link only after approval; limit of 4 respected', async () => {
  const {calls, ctx} = stub();
  const p = await callClaudeTool(grant(), 'mws_prepare_price_checker', {storeId: 'st1', action: 'addDevice', name: 'Είσοδος'}, ctx);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.match(done.pairingLink, /^https:\/\/mws\.example\/price-checker\.html#/);
  const full = stub({devices: [1, 2, 3, 4].map(i => ({id: 'd' + i, name: 'x', status: 'ONLINE'}))});
  assert.equal((await callClaudeTool(grant(), 'mws_prepare_price_checker', {storeId: 'st1', action: 'addDevice', name: 'Ε'}, full.ctx)).ok, false);
});

test('shelf prices: preview compares with active price, only known barcodes recorded; untrack + remove device', async () => {
  const {calls, ctx} = stub();
  const p = await callClaudeTool(grant(), 'mws_prepare_price_checker', {storeId: 'st1', action: 'shelfPrices', shelfPrices: [{barcode: '5201111111111', price: 0.4}, {barcode: '5209999999999', price: 1}]}, ctx);
  assert.equal(p.preview[0].result, 'Θέλει νέα ετικέτα'); assert.match(p.preview[1].result, /Δεν βρέθηκε/);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.deepEqual(done.needNewLabel, ['5201111111111']);
  assert.deepEqual(calls.filter(c => c.method === 'PUT').map(c => c.body), [{barcode: '5201111111111', cents: 40}]);
  const r = await callClaudeTool(grant(), 'mws_prepare_price_checker', {storeId: 'st1', action: 'removeDevice', deviceId: 'd1'}, ctx);
  assert.equal((await callClaudeTool(grant(), 'mws_confirm', {confirmationId: r.confirmationId}, ctx)).done, 'PRICE_CHECKER_REMOVE_DEVICE');
});

test('native client allows PUT/DELETE only on the Price Checker paths added', async () => {
  const native = createNativeClient({nativeOrigin: 'http://127.0.0.1:1', fetchImpl: async () => new Response('{}', {status: 200})});
  const owner = {kind: 'OWNER', identity: {authorization: 'Bearer x'}};
  await assert.rejects(native(owner, {method: 'PUT', path: '/api/stores/st1'}));
  await assert.rejects(native(owner, {method: 'DELETE', path: '/api/price-checker/stores/st1'}));
  assert.equal((await native(owner, {method: 'PUT', path: '/api/price-checker/stores/st1/shelf-checks', body: {}})).ok, true);
  assert.equal((await native(owner, {method: 'DELETE', path: '/api/price-checker/stores/st1/devices/d1'})).ok, true);
});
