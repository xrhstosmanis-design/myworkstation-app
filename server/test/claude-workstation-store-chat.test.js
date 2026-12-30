import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';
import {createNativeClient} from '../src/integrations/claude-workstation/native-client.js';

const grant = {kind: 'OWNER', displayName: 'Χρήστος', identity: {userId: 'u', companyId: 'c', sessionId: 's', authorization: 'Bearer n'}};
const rows = [{id: 'm2', createdAt: '2026-12-29T18:30:00Z', senderName: 'Νίκος', topic: 'INVOICE', category: 'INVOICE', body: 'Πληρώθηκε ΜΆΝΤΖΙΛΑΣ', hasAttachment: true, attachmentName: 'a.jpg', attachmentMimeType: 'image/jpeg'},
  {id: 'm1', createdAt: '2026-12-29T08:00:00Z', senderName: 'Λεωνίδας', topic: 'GENERAL', category: 'GENERAL', body: 'Καλημέρα'}];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
function fake(post = {ok: true, status: 201, data: {ok: true, id: 'new'}}) {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.method === 'POST') return post;
    if (r.path.endsWith('/bad/attachment')) return {ok: false, status: 404};
    if (r.path.endsWith('/attachment')) return {ok: true, status: 200, bytes: PNG, mimeType: 'image/png'};
    return {ok: true, status: 200, data: {store: {name: 'ΔΙΑΔΟΧΟΥ'}, rows, interactionsAvailable: true}};};
  return {calls, ctx: {native, confirmations: createConfirmations()}};
}

test('chat of a day: oldest first, Greek time, search without accents, nothing written', async () => {
  const f = fake(), r = await callClaudeTool(grant, 'mws_store_chat', {storeId: 'st1', from: '2026-12-29'}, f.ctx);
  assert.deepEqual(r.messages.map(m => [m.messageId, m.at]), [['m1', '2026-12-29 10:00'], ['m2', '2026-12-29 20:30']]);
  assert.equal(f.calls[0].query.to, '2026-12-29'); assert.equal(r.messages[1].file.name, 'a.jpg');
  const q = await callClaudeTool(grant, 'mws_store_chat', {storeId: 'st1', from: '2026-12-29', q: 'μαντζιλας'}, f.ctx);
  assert.deepEqual(q.messages.map(m => m.messageId), ['m2']); assert.ok(f.calls.every(c => c.method === 'GET'));
});

test('photos come as pictures; a missing one is named', async () => {
  const f = fake(), r = await callClaudeTool(grant, 'mws_store_chat', {storeId: 'st1', messageIds: ['m2', 'bad']}, f.ctx);
  assert.equal(r._content.length, 1); assert.equal(r._content[0].mimeType, 'image/jpeg'); assert.deepEqual(r.files.map(x => x.shown), [true, false]);
  assert.ok(f.calls.every(c => c.chatFile === true));
});

test('message: preview sends nothing, confirm sends exactly the previewed text once', async () => {
  const f = fake(), text = 'Καλημέρα σας!\n1) Φωτογραφία TORA.';
  const p = await callClaudeTool(grant, 'mws_prepare_chat_message', {storeId: 'st1', text}, f.ctx);
  assert.equal(p.preview.text, text); assert.equal(p.preview.store, 'ΔΙΑΔΟΧΟΥ'); assert.equal(p.preview.from, 'Χρήστος'); assert.equal(f.calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant, 'mws_confirm', {confirmationId: p.confirmationId}, f.ctx);
  assert.equal(done.ok, true); assert.equal(done.messageId, 'new');
  await callClaudeTool(grant, 'mws_confirm', {confirmationId: p.confirmationId}, f.ctx);
  const posts = f.calls.filter(c => c.method === 'POST');
  assert.equal(posts.length, 1); assert.deepEqual(posts[0].body, {body: text, topic: 'GENERAL'}); assert.equal(posts[0].path, '/api/store-chat/stores/st1/messages');
});

test('unclear send is not repeated; read-only staff and bad input are refused', async () => {
  const f = fake({ok: false, status: 503}), p = await callClaudeTool(grant, 'mws_prepare_chat_message', {storeId: 'st1', text: 'α'}, f.ctx);
  assert.equal((await callClaudeTool(grant, 'mws_confirm', {confirmationId: p.confirmationId}, f.ctx)).outcome, 'UNKNOWN');
  await callClaudeTool(grant, 'mws_confirm', {confirmationId: p.confirmationId}, f.ctx); assert.equal(f.calls.filter(c => c.method === 'POST').length, 1);
  const reader = {native: async () => ({ok: true, status: 200, data: {permissions: {}, interactionsAvailable: false}}), confirmations: createConfirmations()};
  assert.equal((await callClaudeTool(grant, 'mws_prepare_chat_message', {storeId: 'st1', text: 'α'}, reader)).ok, false);
  for (const args of [{from: '2026-12-01', to: '2027-02-01'}, {from: '2026-12-29', topic: 'X'}, {messageIds: ['../x']}, {messageIds: []}])
    await assert.rejects(callClaudeTool(grant, 'mws_store_chat', {storeId: 'st1', ...args}, f.ctx), e => e.code === 'MWS_INVALID_ARGUMENTS');
});

test('file bytes only from the chat attachment route; the day filter is in the native query', async () => {
  const client = createNativeClient({nativeOrigin: 'http://127.0.0.1:1', fetchImpl: async () => new Response(PNG, {headers: {'content-type': 'image/png'}})});
  const r = await client(grant, {method: 'GET', path: '/api/store-chat/stores/st1/messages/chat-1-a.b/attachment', chatFile: true});
  assert.deepEqual(r.bytes, PNG);
  await assert.rejects(client(grant, {method: 'GET', path: '/api/stores', chatFile: true}), e => e.code === 'MWS_TOOL_INVALID');
  const route = await readFile(new URL('../src/routes/store-chat.js', import.meta.url), 'utf8');
  assert.match(route, /candidate\."createdAt">=\(\$\{dayFrom\}::timestamptz AT TIME ZONE 'UTC'\)/);
});

const isolated = () => {try {const u = new URL(process.env.DATABASE_URL); return process.env.NODE_ENV === 'test' && ['localhost', '127.0.0.1', 'postgres'].includes(u.hostname) && /test/i.test(u.pathname);} catch {return false;}};
test('day bounds in PostgreSQL follow Greek time and stay optional', {skip: !isolated()}, async () => {
  const {PrismaClient} = await import('@prisma/client'), {greeceRangeDate} = await import('../../shared/greece-time.mjs'), db = new PrismaClient();
  try {
    const ask = (from, to) => db.$queryRaw`SELECT x."id" FROM (VALUES ('before',TIMESTAMP '2026-12-28 21:59:00'),('in',TIMESTAMP '2026-12-28 22:00:00'),('late',TIMESTAMP '2026-12-29 21:59:59'),('after',TIMESTAMP '2026-12-29 22:00:00')) x("id","createdAt")
      WHERE (${from}::timestamptz IS NULL OR x."createdAt">=(${from}::timestamptz AT TIME ZONE 'UTC')) AND (${to}::timestamptz IS NULL OR x."createdAt"<=(${to}::timestamptz AT TIME ZONE 'UTC')) ORDER BY x."createdAt"`;
    assert.deepEqual((await ask(greeceRangeDate('2026-12-29'), greeceRangeDate('2026-12-29', true))).map(r => r.id), ['in', 'late']);
    assert.equal((await ask(null, null)).length, 4);
  } finally {await db.$disconnect();}
});
