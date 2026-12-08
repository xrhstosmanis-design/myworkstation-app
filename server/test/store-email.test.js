import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { createStoreEmailRouter } from '../src/routes/store-email.js';
import { connectStoreMailbox, isStoreMailboxRequest, messageContent } from '../src/services/store-email.js';

test('staff middleware only delegates defined mailbox reads', () => {
  assert.equal(isStoreMailboxRequest('GET', '/api/store-email/psychiko/messages/m1/attachments/0'), true);
  assert.equal(isStoreMailboxRequest('POST', '/api/store-email/psychiko/messages'), false);
  assert.equal(isStoreMailboxRequest('GET', '/api/store-email/psychiko/other'), false);
});

test('rejects credentials for a different Gmail mailbox before reading mail', async () => {
  const calls = [];
  await assert.rejects(connectStoreMailbox({ address: 'store@example.com' }, async url => {
    calls.push(url);
    return Response.json(url.endsWith('/token') ? { access_token: 'test' } : { emailAddress: 'personal@example.com' });
  }), { status: 502 });
  assert.equal(calls.length, 2);
});

test('walks nested MIME parts and preserves document references', () => {
  const attachment = { filename: 'invoice.pdf', body: { attachmentId: 'ref', size: 12 } };
  const message = { payload: { parts: [
    { parts: [{ mimeType: 'text/plain', body: { data: Buffer.from('Δοκιμή').toString('base64url') } }] },
    attachment,
  ] } };
  assert.deepEqual(messageContent(message), { attachments: [attachment], text: 'Δοκιμή', html: '' });
});

test('owners, managers, explicitly granted operators and Super Admin can read only the pilot store', async t => {
  const owner = { tokenType: 'BACKOFFICE_USER', sessionId: 's', companyId: 'company', role: 'OWNER', id: 'owner' };
  const pos = { tokenType: 'STORE_OPERATOR', operatorSessionId: 'p', storeId: 'psychiko', permissions: ['STORE_EMAIL_READ'] };
  const staff = { ...owner, staffAccess: true, role: 'EMPLOYEE' };
  const users = {
    owner, outsider: { ...owner, companyId: 'another' }, support: { ...owner, supportContext: {} },
    admin: { ...owner, id: 'admin', companyId: 'another', isSuperAdmin: true, platformRole: 'SUPER_ADMIN' },
    pos, cashier: { ...pos, permissions: [] }, posElsewhere: { ...pos, storeId: 'another' },
    manager: { ...staff, id: 'manager' }, employee: { ...staff, id: 'employee' }, delegate: { ...staff, id: 'delegate' },
  };
  const db = {
    store: { findFirst: async () => ({ companyId: 'company' }) },
    user: { findUnique: async ({ where }) => ({ role: where.id === 'admin' ? 'SUPER_ADMIN' : 'OWNER' }) },
    $queryRaw: async (segments, userId) => segments.join('').includes('"UserSession"') ||
      ['manager', 'delegate'].includes(userId) ? [{}] : [],
  };
  const app = express();
  app.use((req, res, next) => { req.user = users[req.get('actor')]; next(); });
  const calls = [];
  app.use('/api/store-email', createStoreEmailRouter(db, {
    PSYCHIKO_EMAIL_STORE_ID: 'psychiko', PSYCHIKO_EMAIL_ADDRESS: 'store@example.com',
    PSYCHIKO_GMAIL_CLIENT_ID: 'client', PSYCHIKO_GMAIL_CLIENT_SECRET: 'secret', PSYCHIKO_GMAIL_REFRESH_TOKEN: 'refresh',
  }, async () => async path => {
    calls.push(path);
    const isArchived = path.includes('archived');
    return { id: 'm1', labelIds: isArchived ? [] : ['INBOX'], payload: {
      parts: [{ filename: 'invoice.pdf', body: { data: 'cGRm', size: 3 } }],
    } };
  }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const get = (actor, path) => fetch('http://127.0.0.1:' + server.address().port + '/api/store-email/' + path,
    { headers: { actor } });
  for (const actor of ['owner', 'admin', 'pos', 'manager', 'delegate']) {
    assert.equal((await get(actor, 'psychiko/status')).status, 200, actor);
  }
  for (const actor of ['outsider', 'support', 'cashier', 'posElsewhere', 'employee']) {
    assert.equal((await get(actor, 'psychiko/messages/m1/attachments/0')).status, 403, actor);
  }
  assert.equal((await get('admin', 'other/messages/m1')).status, 404);
  assert.equal(calls.length, 0);
  assert.equal((await get('pos', 'psychiko/messages/archived/attachments/0')).status, 404);
  const response = await get('pos', 'psychiko/messages/m1/attachments/0');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), { filename: 'invoice.pdf', data: 'cGRm' });
});
