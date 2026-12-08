import { Router } from 'express';
import { liveStaff } from '../services/backoffice-staff-access.js';
import { attachmentData, connectStoreMailbox, mailboxError, messageContent, messageSummary } from '../services/store-email.js';

export function createStoreEmailRouter(db, env = process.env, connect = connectStoreMailbox) {
  const router = Router();
  const config = {
    storeId: env.PSYCHIKO_EMAIL_STORE_ID, address: env.PSYCHIKO_EMAIL_ADDRESS,
    clientId: env.PSYCHIKO_GMAIL_CLIENT_ID, clientSecret: env.PSYCHIKO_GMAIL_CLIENT_SECRET,
    refreshToken: env.PSYCHIKO_GMAIL_REFRESH_TOKEN,
  };
  const connected = Boolean(config.address && config.clientId && config.clientSecret && config.refreshToken);

  async function authorize(user, storeId) {
    const denied = () => mailboxError(403, 'Δεν έχεις πρόσβαση στο email του καταστήματος.');
    if (user?.tokenType === 'STORE_OPERATOR') {
      if (!user.operatorSessionId || !config.storeId || storeId !== config.storeId ||
          user.storeId !== storeId || !user.permissions?.includes('STORE_EMAIL_READ')) throw denied();
      return;
    }
    if (user?.tokenType !== 'BACKOFFICE_USER' || !user.sessionId || user.supportContext || user.androidChatRemembered) throw denied();
    if (!config.storeId || storeId !== config.storeId) throw mailboxError(404, 'Η ενότητα δεν είναι διαθέσιμη για το κατάστημα.');
    const store = await db.store.findFirst({ where: { id: storeId, active: true, company: { active: true } }, select: { companyId: true } });
    if (!store) throw denied();
    if (!user.staffAccess) {
      const account = await db.user.findUnique({ where: { id: user.id }, select: { role: true } });
      if (user.isSuperAdmin && user.platformRole === 'SUPER_ADMIN' && account?.role === 'SUPER_ADMIN') return;
      if (user.companyId === store.companyId && user.role === 'OWNER' && account?.role === 'OWNER') return;
      throw denied();
    }
    if (user.companyId !== store.companyId) throw denied();
    if (user.staffAccess !== true) throw denied();
    await liveStaff(db, user);
    const grant = await db.$queryRaw`SELECT 1 FROM "BackofficeStaffGrant" WHERE "userId"=${user.id}
      AND "storeId"=${storeId} AND "companyId"=${store.companyId} AND "active"=TRUE
      AND ("profile"='MANAGER' OR "capabilities" ? 'store-email.read') LIMIT 1`;
    if (!grant.length) throw denied();
  }

  const handle = (action, requiresMailbox = true) => async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      await authorize(req.user, req.params.storeId);
      if (req.params.messageId && !/^[a-zA-Z0-9_-]{1,128}$/.test(req.params.messageId)) throw mailboxError(404, 'Το email δεν βρέθηκε.');
      if (requiresMailbox && !connected) throw mailboxError(503, 'Το email του καταστήματος περιμένει σύνδεση.');
      const get = requiresMailbox ? await connect(config) : null;
      res.json(await action(req, get));
    } catch (error) {
      res.status(error.status || 502).json({ error: error.status ? error.message : 'Η ανάγνωση email απέτυχε. Δοκίμασε ξανά.' });
    }
  };

  router.get('/:storeId/status', handle(async () => ({ connected, address: config.address || null }), false));
  router.get('/:storeId/messages', handle(async (req, get) => {
    const query = new URLSearchParams({ labelIds: 'INBOX', maxResults: '15' });
    if (typeof req.query.pageToken === 'string') query.set('pageToken', req.query.pageToken.slice(0, 1000));
    if (req.query.attachments === '1') query.set('q', 'has:attachment');
    const page = await get('/messages?' + query);
    const messages = await Promise.all((page.messages || []).map(async ({ id }) =>
      messageSummary(await get('/messages/' + encodeURIComponent(id) + '?format=metadata&metadataHeaders=From&metadataHeaders=Subject'))));
    return { messages, nextPageToken: page.nextPageToken || null };
  }));
  function readInboxMessage(get, messageId) {
    return get('/messages/' + messageId + '?format=full').then(message => {
      if (!message.labelIds?.includes('INBOX')) throw mailboxError(404, 'Το email δεν βρέθηκε στα εισερχόμενα.');
      return message;
    });
  }
  router.get('/:storeId/messages/:messageId', handle(async ({ params }, get) => {
    const message = await readInboxMessage(get, params.messageId);
    const { attachments, text, html } = messageContent(message);
    return { ...messageSummary(message), text, html,
      attachments: attachments.map((part, index) => ({ index, name: part.filename, size: part.body.size })) };
  }));
  router.get('/:storeId/messages/:messageId/attachments/:index', handle(async ({ params }, get) => {
    if (!/^\d{1,5}$/.test(params.index)) throw mailboxError(404, 'Το συνημμένο δεν βρέθηκε.');
    const message = await readInboxMessage(get, params.messageId);
    return attachmentData(get, params.messageId, messageContent(message).attachments[Number(params.index)]);
  }));
  return router;
}
