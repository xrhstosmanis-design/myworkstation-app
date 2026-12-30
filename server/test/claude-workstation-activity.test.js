import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';

const grant = {kind: 'OWNER', displayName: 'Δ', identity: {userId: 'u', companyId: 'c', authorization: 'Bearer n'}};
const item = (id, extra = {}) => ({id, storeId: 'st1', createdAt: '2026-12-29T10:01:53Z', eventType: 'SALE', description: 'Hell', amount: 2.5, actorName: 'Λεωνίδας', shiftId: 'a', sourceType: 'StoreTransaction', ...extra});

test('activity: summary for all, one page of rows, only this store and shift', async () => {
  const items = [...Array.from({length: 130}, (_, i) => item('s' + i)), item('v', {eventType: 'CART_CANCEL', actorName: 'Νίκος', amount: 1}), item('o', {shiftId: 'b'}), item('x', {storeId: 'st2'})];
  const calls = [], ctx = {native: async (g, r) => {calls.push(r); return {ok: true, status: 200, data: {items}};}};
  const r = await callClaudeTool(grant, 'mws_store_activity', {storeId: 'st1', from: '2026-12-29', sessionId: 'a', operator: 'Λεων'}, ctx);
  assert.equal(r.count, 131); assert.equal(r.shown, 100); assert.equal(r.nextOffset, 100); assert.equal(r.events[0].at, '2026-12-29 12:01:53');
  assert.deepEqual(r.byType, [{type: 'SALE', count: 130, amount: 325}, {type: 'CART_CANCEL', count: 1, amount: 1}]);
  const next = await callClaudeTool(grant, 'mws_store_activity', {storeId: 'st1', from: '2026-12-29', sessionId: 'a', offset: 100}, ctx);
  assert.equal(next.shown, 31); assert.equal(next.nextOffset, undefined);
  assert.equal(calls[0].query.to, '2026-12-29'); assert.equal(calls[0].query.operatorId, 'Λεων'); assert.ok(calls.every(c => c.method === 'GET'));
  for (const args of [{from: '2026-12-01', to: '2026-12-20'}, {from: '2026-12-29', timeFrom: '14:00', timeTo: '12:00'}, {from: 'χθες'}, {from: '2026-12-29', offset: -1}])
    await assert.rejects(callClaudeTool(grant, 'mws_store_activity', {storeId: 'st1', ...args}, ctx), e => e.code === 'MWS_INVALID_ARGUMENTS');
});

test('pending: open by default, only this store; refusal is explained', async () => {
  let query; const task = {id: 't', storeId: 'st1', status: 'OPEN', title: 'Λάμπα', body: 'Κάηκε η λάμπα', senderName: 'Νίκος', createdAt: '2026-12-29T10:00:00Z'};
  const r = await callClaudeTool(grant, 'mws_store_pending', {storeId: 'st1'}, {native: async (g, q) => {query = q.query; return {ok: true, status: 200, data: {rows: [task, {...task, storeId: 'st2'}]}};}});
  assert.equal(query.status, 'OPEN'); assert.equal(r.count, 1); assert.equal(r.pending[0].open, true); assert.equal(r.pending[0].createdAt, '2026-12-29 12:00:00');
  const no = await callClaudeTool(grant, 'mws_store_pending', {storeId: 'st1'}, {native: async () => ({ok: false, status: 403})});
  assert.equal(no.ok, false); assert.match(no.reason, /Κέντρο Εκκρεμοτήτων/);
});
