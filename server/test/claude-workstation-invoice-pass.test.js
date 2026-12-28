import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
test('InvoicePass tools: nothing is sent before approval, one call after it, staff refused', async () => {
  const calls = [], native = async (_g, r) => {calls.push(r); return r.method === 'GET' ? {ok: true, data: {store: 'ΚΑΤ', devices: [{deviceId: 'd1', name: 'Laptop'}], batches: [{batchId: 'b1', status: 'DONE'}]}} : {ok: true, data: {batchId: 'b2', status: 'READY'}};};
  const ctx = {native, confirmations: createConfirmations()}, body = {invoices: [{Label: 'ΠΡΟΜΗΘΕΥΤΗΣ', Number: '1', Date: '01/12/2026', Gross: 10.1, Lines: [{}]}]};
  const p = await callClaudeTool(grant(), 'mws_prepare_invoicepass', {storeId: 'kat', action: 'sendBatch', content: JSON.stringify(body)}, ctx);
  assert.equal(p.count, 1); assert.equal(p.totalGross, 10.1); assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  for (let i = 0; i < 2; i++) assert.equal((await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx)).batchId, 'b2');
  const posts = calls.filter(c => c.method === 'POST');
  assert.equal(posts.length, 1); assert.equal(posts[0].path, '/api/invoicepass/stores/kat/batches'); assert.deepEqual(posts[0].body, body);
  assert.equal((await callClaudeTool(grant(), 'mws_prepare_invoicepass', {storeId: 'kat', action: 'cancelBatch', batchId: 'b1'}, ctx)).ok, false);
  assert.equal((await callClaudeTool(grant(), 'mws_prepare_invoicepass', {storeId: 'kat', action: 'sendBatch', content: '{'}, ctx)).ok, false);
  const read = await callClaudeTool(grant(), 'mws_prepare_invoicepass', {storeId: 'kat', action: 'requestRead', what: ['items']}, ctx);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: read.confirmationId}, ctx);
  assert.deepEqual([calls.at(-1).path, calls.at(-1).body], ['/api/invoicepass/stores/kat/reads', {what: ['items']}]);
  await callClaudeTool(grant(), 'mws_invoicepass_read', {storeId: 'kat', readId: 'r1', set: 'items', q: 'ΚΕΦΙΡ', limit: 5}, ctx);
  assert.equal(calls.at(-1).path, `/api/invoicepass/stores/kat/reads/r1?set=items&q=${encodeURIComponent('ΚΕΦΙΡ')}&limit=5`);
  assert.equal((await callClaudeTool(grant('STAFF'), 'mws_invoicepass_read', {storeId: 'kat', readId: 'r1'}, ctx)).ok, false);
  assert.equal((await callClaudeTool(grant('STAFF'), 'mws_invoicepass_overview', {storeId: 'kat'}, ctx)).ok, false);
  assert.equal((await callClaudeTool(grant(), 'mws_invoicepass_overview', {storeId: 'kat'}, ctx)).store, 'ΚΑΤ');
});
