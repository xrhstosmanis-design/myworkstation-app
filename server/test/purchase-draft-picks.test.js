import test from 'node:test';
import assert from 'node:assert/strict';
import {createPurchaseDraftPicksHandler} from '../src/routes/purchase-draft-picks.js';
import {bulkOffset, pickDrafts} from '../src/integrations/claude-workstation/bulk-pick.js';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

test('ALL token: only a single exact token means bulk', () => {
  assert.equal(bulkOffset(['ALL']), 0); assert.equal(bulkOffset(['ALL+50']), 50);
  for (const v of [['ALL', 'x'], ['all'], ['o1'], ['ALL+'], [], null]) assert.equal(bulkOffset(v), null);
});
test('draft picks: owner roles only, scoped to company and store, at most 50', async () => {
  let values; const db = {$queryRaw: async (s, ...v) => {values = v; return [{id: 'o1', total: 7}, {id: 'o2', total: 7}];}};
  const run = async (user, query) => {let out, status = 200, err; const res = {json: b => {out = b;}, sendStatus: s => {status = s;}};
    await createPurchaseDraftPicksHandler({db})({user, query}, res, e => {err = e;}); return {out, status, err};};
  const owner = {role: 'OWNER', companyId: 'c1'};
  const r = await run(owner, {storeId: 's1', kind: 'CREDIT', offset: '50', limit: '50'});
  assert.deepEqual(r.out, {ok: true, kind: 'CREDIT', offset: 50, total: 7, orderIds: ['o1', 'o2']});
  assert.deepEqual(values, ['c1', 's1', true, true, 50, 50]);
  assert.equal((await run({...owner, staffAccess: true}, {storeId: 's1', kind: 'INVOICE'})).status, 403);
  assert.equal((await run({...owner, tokenType: 'STORE_OPERATOR'}, {storeId: 's1', kind: 'INVOICE'})).status, 403);
  assert.ok((await run(owner, {storeId: 's1', kind: 'INVOICE', limit: '51'})).err);
  assert.equal((await pickDrafts(async () => ({ok: false, status: 403}), {})).ok, false);
});
test('value credits with ["ALL"]: picks the store credits, previews each one, writes nothing', async () => {
  const calls = []; const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/purchase-draft-picks') return {ok: true, status: 200, data: {orderIds: [], total: 0}};
    return {ok: false, status: 404};};
  const p = await callClaudeTool({kind: 'OWNER', displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind: 'OWNER', authorization: 'Bearer n'}},
    'mws_prepare_value_credit_notes', {storeId: 'st1', orderIds: ['ALL'], reason: 'δοκιμή', category: 'OTHER'}, {native, confirmations: createConfirmations()});
  assert.equal(p.ok, false); assert.equal(calls.length, 1); assert.deepEqual(calls[0].query, {storeId: 'st1', kind: 'CREDIT', offset: '0', limit: '50'});
});
