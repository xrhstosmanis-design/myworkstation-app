import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeClient} from '../src/integrations/claude-workstation/native-client.js';

// 31/12/2026: το mws_confirm του κανόνα συνοδευτικού κατηγορίας έκανε PUT σε διαδρομή εκτός λίστας και αποτύγχανε πάντα.
const grant = {kind: 'SUPER_ADMIN', identity: {authorization: 'Bearer t'}};
test('PUT category companion is allowed; other owner-products PUT stays blocked', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {calls.push([String(url), init.method]); return new Response(JSON.stringify({ok: true}), {status: 200, headers: {'content-type': 'application/json'}});};
  const call = createNativeClient({nativeOrigin: 'http://127.0.0.1:9', fetchImpl});
  const r = await call(grant, {method: 'PUT', path: '/api/owner-products/category-companion', body: {storeId: 's', categoryId: 'c', relatedProductId: null, quantity: 1, confirmed: true}});
  assert.equal(r.ok, true);
  assert.deepEqual(calls, [['http://127.0.0.1:9/api/owner-products/category-companion', 'PUT']]);
  await assert.rejects(() => call(grant, {method: 'PUT', path: '/api/owner-products/bulk-card'}), e => e.code === 'MWS_TOOL_INVALID');
});
