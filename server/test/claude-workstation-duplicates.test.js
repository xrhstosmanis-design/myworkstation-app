import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
function stub(duplicate) {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path.endsWith('/duplicate-check')) return {ok: true, status: 200, data: {duplicate}};
    if (r.path.endsWith('/not-duplicate')) return {ok: true, status: 201, data: {ok: true, auditId: 'a1'}};
    return {ok: false, status: 404};};
  return {calls, ctx: {native, confirmations: createConfirmations()}};
}

test('duplicate check names the other document; confirm-not-duplicate only for that exact pair, after approval', async () => {
  const {calls, ctx} = stub({code: 'INVOICE_DUPLICATE_REVIEW_REQUIRED', message: 'Πιθανό διπλό', documentId: 'doc2', orderId: 'o2', documentNumber: '01 170687', documentDate: '2026-12-18', totalGross: 245.6});
  const c = await callClaudeTool(grant(), 'mws_invoice_duplicate_check', {storeId: 'st1', orderId: 'o1'}, ctx);
  assert.equal(c.duplicate.kind, 'DRAFT'); assert.equal(c.duplicate.otherDocumentId, 'doc2'); assert.equal(c.duplicate.number, '01 170687');
  const wrong = await callClaudeTool(grant(), 'mws_prepare_confirm_not_duplicate', {storeId: 'st1', orderId: 'o1', originalMark: '400000999888', otherDocumentId: 'doc9', reason: 'Διαφορετικά τιμολόγια, ίδια Veev'}, ctx);
  assert.equal(wrong.ok, false);
  const p = await callClaudeTool(grant(), 'mws_prepare_confirm_not_duplicate', {storeId: 'st1', orderId: 'o1', originalMark: '400000999888', otherDocumentId: 'doc2', reason: 'Διαφορετικά τιμολόγια, ίδια Veev'}, ctx);
  assert.equal(p.ok, true);
  assert.equal(calls.filter(x => x.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.done, 'NOT_DUPLICATE');
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  const posts = calls.filter(x => x.method === 'POST');
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].body, {storeId: 'st1', otherDocumentId: 'doc2', reason: 'Διαφορετικά τιμολόγια, ίδια Veev', mark: '400000999888'});
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_confirm_not_duplicate', {storeId: 'st1', orderId: 'o1', originalMark: '400000999888', otherDocumentId: 'doc2', reason: 'λίγο'}, ctx), {code: 'MWS_INVALID_ARGUMENTS'});
  const staff = await callClaudeTool(grant('STAFF'), 'mws_prepare_confirm_not_duplicate', {storeId: 'st1', orderId: 'o1', originalMark: '400000999888', otherDocumentId: 'doc2', reason: 'Διαφορετικά τιμολόγια'}, ctx);
  assert.equal(staff.ok, false);
});

test('myDATA duplicate is reported with MARK and acknowledged by mydataDocumentId', async () => {
  const {calls, ctx} = stub({code: 'INVOICE_LINE_IDENTITY_REVIEW', message: 'Πιθανό διπλό POS/myDATA', mydataDocumentId: 'm5', series: '01', documentNumber: '166479', issueDate: '2026-12-15', totalGross: 120, mark: '400000111', linkedOrderId: 'o5'});
  const c = await callClaudeTool(grant(), 'mws_invoice_duplicate_check', {storeId: 'st1', orderId: 'o1'}, ctx);
  assert.equal(c.duplicate.kind, 'MYDATA'); assert.equal(c.duplicate.mark, '400000111'); assert.equal(c.duplicate.number, '01 166479');
  const p = await callClaudeTool(grant(), 'mws_prepare_confirm_not_duplicate', {storeId: 'st1', orderId: 'o1', originalMark: '400000999888', mydataDocumentId: 'm5', reason: 'Άλλο τιμολόγιο του ίδιου προμηθευτή'}, ctx);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(calls.find(x => x.method === 'POST').body.mydataDocumentId, 'm5');
});
