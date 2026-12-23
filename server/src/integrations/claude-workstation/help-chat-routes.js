// 23/12/2026 — Routes του chat βοήθειας (βλ. help-chat-core.js).
// Ταυτότητα: ο ίδιος native bearer της οθόνης (BackOffice) → authority.fromAuthorization, όπως ο σύνδεσμος.
// Δεν δημιουργείται ποτέ JWT και δεν γίνεται δεκτή ταυτότητα από το σώμα του αιτήματος.
import express from 'express';
import {listClaudeTools, callClaudeTool} from './tools.js';
import {HELP_EVENT, HELP_ESCALATED, HELP_RESOLVED, HELP_MODES, THREAD_ID, toolsForMode, runHelpTurn, newThreadId} from './help-chat-core.js';

const ID = /^[A-Za-z0-9_-]{1,180}$/;
const CONFIRMATION = /^mwsc_cf_[A-Za-z0-9_-]{24}$/;
const athensToday = now => new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Athens'}).format(new Date(now()));
const bad = (res, status, error) => res.status(status).json({error});

export function createHelpChatRouter({authority, native, platform, moduleGate, confirmations, store: helpStore, db, anthropic, manual,
  model = 'claude-sonnet-5-5', now = Date.now, limitPerHour = 40}) {
  const router = express.Router();
  const usage = new Map();
  const ctxBase = {native, platform, moduleGate, confirmations, helpChat: true};
  const wrapped = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res)).catch(next);

  async function scope(req, res, {requireModule = true} = {}) {
    let grant;
    try {grant = await authority.fromAuthorization(req.get('authorization') || '');}
    catch (error) {bad(res, error?.status === 503 ? 503 : 401, 'Η σύνδεση έληξε. Συνδεθείτε ξανά.'); return null;}
    const storeId = req.params.storeId;
    if (!ID.test(storeId || '')) {bad(res, 400, 'Μη έγκυρο κατάστημα.'); return null;}
    const [row] = await db.$queryRaw`SELECT s."id",s."name",s."companyId" FROM "Store" s WHERE s."id"=${storeId} AND s."active"=TRUE LIMIT 1`;
    if (!row || (grant.kind !== 'SUPER_ADMIN' && row.companyId !== grant.identity.companyId)) {bad(res, 404, 'Δεν βρέθηκε το κατάστημα.'); return null;}
    if (grant.kind === 'STAFF') {
      // Το προσωπικό: μόνο καταστήματα που του έχει δώσει ο ιδιοκτήτης (ίδιος έλεγχος με το BackOffice).
      const me = await native(grant, {method: 'GET', path: '/api/backoffice-staff/me'});
      if (!me.ok || !(me.data?.stores || []).some(s => s.id === storeId)) {bad(res, 403, 'Δεν έχετε πρόσβαση σε αυτό το κατάστημα.'); return null;}
    }
    if (requireModule && grant.kind !== 'SUPER_ADMIN' && !(await moduleGate.enabled([storeId])).has(storeId)) {
      bad(res, 403, 'Η Βοήθεια Claude είναι διαθέσιμη μόνο σε καταστήματα με ενεργό module «Σύνδεση με Claude».'); return null;
    }
    const user = {id: grant.identity.userId, name: grant.displayName, kind: grant.kind};
    return {grant, store: {id: row.id, name: row.name, companyId: row.companyId}, user};
  }
  const add = (s, eventType, details) => helpStore.add({companyId: s.store.companyId, storeId: s.store.id, actorId: s.user.id, eventType,
    details: {...details, by: {userId: s.user.id, name: s.user.name, kind: s.user.kind}}});
  const asMessage = r => ({id: r.id, at: r.createdAt, type: r.eventType === HELP_EVENT ? r.details?.role : r.eventType === HELP_ESCALATED ? 'escalated' : 'resolved',
    text: r.details?.text ?? r.details?.note ?? '', mode: r.details?.mode ?? null, by: r.details?.by?.name ?? null,
    actions: r.details?.actions ?? undefined, result: r.details?.result ?? undefined});

  router.get('/api/claude-help/stores/:storeId/status', wrapped(async (req, res) => {
    const s = await scope(req, res, {requireModule: false}); if (!s) return;
    const moduleOn = s.grant.kind === 'SUPER_ADMIN' || (await moduleGate.enabled([s.store.id])).has(s.store.id);
    res.json({available: moduleOn && Boolean(anthropic), moduleActive: moduleOn, providerConfigured: Boolean(anthropic), user: s.user, store: {id: s.store.id, name: s.store.name}});
  }));

  router.get('/api/claude-help/stores/:storeId/threads', wrapped(async (req, res) => {
    const s = await scope(req, res); if (!s) return;
    const all = s.grant.kind !== 'STAFF';
    res.json({threads: await helpStore.threadsOf(s.store.id, s.user.id, all)});
  }));

  router.get('/api/claude-help/stores/:storeId/threads/:threadId', wrapped(async (req, res) => {
    const s = await scope(req, res); if (!s) return;
    if (!THREAD_ID.test(req.params.threadId)) return bad(res, 400, 'Μη έγκυρη συνομιλία.');
    const rows = await helpStore.thread(s.store.id, req.params.threadId);
    if (s.grant.kind === 'STAFF' && rows.length && rows[0].details?.by?.userId !== s.user.id) return bad(res, 404, 'Δεν βρέθηκε η συνομιλία.');
    res.json({threadId: req.params.threadId, messages: rows.map(asMessage)});
  }));

  router.post('/api/claude-help/stores/:storeId/ask', express.json({limit: '32kb'}), wrapped(async (req, res) => {
    const s = await scope(req, res); if (!s) return;
    if (!anthropic) return bad(res, 503, 'Η Βοήθεια Claude δεν έχει ρυθμιστεί ακόμα στον server.');
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const mode = HELP_MODES.includes(req.body?.mode) ? req.body.mode : 'GUIDE';
    if (!message || message.length > 4000) return bad(res, 400, 'Γράψτε το πρόβλημα (έως 4.000 χαρακτήρες).');
    let threadId = req.body?.threadId;
    if (threadId !== undefined && !THREAD_ID.test(String(threadId))) return bad(res, 400, 'Μη έγκυρη συνομιλία.');
    const prior = threadId ? await helpStore.thread(s.store.id, threadId) : [];
    if (threadId && s.grant.kind === 'STAFF' && prior.length && prior[0].details?.by?.userId !== s.user.id) return bad(res, 404, 'Δεν βρέθηκε η συνομιλία.');
    threadId = threadId || newThreadId();
    const hour = Math.floor(now() / 3_600_000), key = `${s.user.id}:${hour}`, used = (usage.get(key) || 0) + 1;
    if (used > limitPerHour) return bad(res, 429, 'Πολλά μηνύματα μέσα σε μία ώρα. Δοκιμάστε σε λίγο ή στείλτε στον διαχειριστή.');
    usage.set(key, used); if (usage.size > 5000) usage.clear();
    // Ενέργειες μόνο αφού ο χρήστης έχει ήδη πάρει οδηγίες στην ίδια συνομιλία («Δεν λύθηκε»).
    const effectiveMode = mode === 'ACT' && prior.some(r => r.details?.role === 'assistant') ? 'ACT' : 'GUIDE';
    await add(s, HELP_EVENT, {threadId, role: 'user', text: message, mode: effectiveMode});
    const history = prior.filter(r => r.eventType === HELP_EVENT && ['user', 'assistant'].includes(r.details?.role) && r.details?.text)
      .map(r => ({role: r.details.role, text: r.details.text}));
    const ctx = {...ctxBase};
    const turn = await runHelpTurn({anthropic, tools: toolsForMode(listClaudeTools(), effectiveMode), manual, mode: effectiveMode, store: s.store, user: s.user,
      today: athensToday(now), history, message, model, callTool: (name, args) => callClaudeTool(s.grant, name, args, ctx)});
    const actions = turn.pending.map(p => ({confirmationId: p.confirmationId, action: p.action, tool: p.tool, expiresInMinutes: p.expiresInMinutes, preview: p.preview}));
    await add(s, HELP_EVENT, {threadId, role: 'assistant', text: turn.text, mode: effectiveMode, tools: turn.used.slice(0, 40),
      ...(actions.length ? {actions: actions.map(({preview, ...a}) => a)} : {})});
    res.json({threadId, mode: effectiveMode, reply: turn.text, actions});
  }));

  router.post('/api/claude-help/stores/:storeId/confirm', express.json({limit: '8kb'}), wrapped(async (req, res) => {
    const s = await scope(req, res); if (!s) return;
    const {threadId, confirmationId} = req.body || {};
    if (!THREAD_ID.test(String(threadId || '')) || !CONFIRMATION.test(String(confirmationId || ''))) return bad(res, 400, 'Μη έγκυρη ενέργεια.');
    // Μόνο ενέργεια που ετοίμασε ο Claude σε ΑΥΤΗ τη συνομιλία για ΑΥΤΟ το κατάστημα.
    const rows = await helpStore.thread(s.store.id, threadId);
    if (s.grant.kind === 'STAFF' && rows[0]?.details?.by?.userId !== s.user.id) return bad(res, 404, 'Δεν βρέθηκε η συνομιλία.');
    if (!rows.some(r => (r.details?.actions || []).some(a => a.confirmationId === confirmationId))) return bad(res, 404, 'Η ενέργεια δεν βρέθηκε σε αυτή τη συνομιλία.');
    let result;
    try {result = await callClaudeTool(s.grant, 'mws_confirm', {confirmationId}, {...ctxBase});}
    catch (error) {result = {ok: false, code: error?.code || 'MWS_CONFIRM_FAILED', reason: error?.code === 'MWS_CONFIRMATION_NOT_FOUND' ? 'Η προετοιμασία έληξε (30′). Ζητήστε την ξανά.' : 'Η ενέργεια δεν ολοκληρώθηκε. Ελέγξτε στο MyWorkStation πριν δοκιμάσετε ξανά.'};}
    const ok = result?.ok === true;
    const text = ok ? 'Η ενέργεια εκτελέστηκε.' : (result?.reason || 'Η ενέργεια δεν ολοκληρώθηκε.');
    await add(s, HELP_EVENT, {threadId, role: 'action', text, confirmationId, result: {ok, done: result?.done ?? null, code: result?.code ?? null}});
    res.json({ok, text, result});
  }));

  router.post('/api/claude-help/stores/:storeId/escalate', express.json({limit: '8kb'}), wrapped(async (req, res) => {
    const s = await scope(req, res, {requireModule: false}); if (!s) return;
    const {threadId} = req.body || {};
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 2000) : '';
    if (!THREAD_ID.test(String(threadId || ''))) return bad(res, 400, 'Μη έγκυρη συνομιλία.');
    const rows = await helpStore.thread(s.store.id, threadId);
    if (!rows.length || (s.grant.kind === 'STAFF' && rows[0].details?.by?.userId !== s.user.id)) return bad(res, 404, 'Δεν βρέθηκε η συνομιλία.');
    if (rows.some(r => r.eventType === HELP_ESCALATED) && !rows.some(r => r.eventType === HELP_RESOLVED)) return res.json({ok: true, alreadyOpen: true});
    const title = rows.find(r => r.details?.role === 'user')?.details?.text?.slice(0, 300) || '';
    const id = await add(s, HELP_ESCALATED, {threadId, title, note});
    res.json({ok: true, escalationId: id});
  }));

  // ---------- Super Admin: όλα τα αιτήματα όλων των καταστημάτων ----------
  async function superAdmin(req, res) {
    try {
      const grant = await authority.fromAuthorization(req.get('authorization') || '');
      if (grant.kind !== 'SUPER_ADMIN') {bad(res, 403, 'Μόνο για Super Admin.'); return null;}
      return grant;
    } catch {bad(res, 401, 'Η σύνδεση έληξε.'); return null;}
  }
  router.get('/api/claude-help/admin/requests', wrapped(async (req, res) => {
    if (!await superAdmin(req, res)) return;
    const status = ['OPEN', 'RESOLVED', 'ALL'].includes(req.query.status) ? req.query.status : 'OPEN';
    const rows = await helpStore.escalations(status);
    res.json({status, requests: rows.map(r => ({id: r.id, storeId: r.storeId, storeName: r.storeName, companyName: r.companyName, at: r.createdAt,
      threadId: r.details?.threadId, title: r.details?.title, note: r.details?.note, by: r.details?.by?.name, byKind: r.details?.by?.kind,
      resolvedAt: r.resolvedAt || null, resolution: r.resolution || null}))});
  }));
  router.get('/api/claude-help/admin/stores/:storeId/threads/:threadId', wrapped(async (req, res) => {
    if (!await superAdmin(req, res)) return;
    if (!ID.test(req.params.storeId) || !THREAD_ID.test(req.params.threadId)) return bad(res, 400, 'Μη έγκυρο αίτημα.');
    const rows = await helpStore.thread(req.params.storeId, req.params.threadId);
    res.json({threadId: req.params.threadId, messages: rows.map(asMessage)});
  }));
  router.post('/api/claude-help/admin/requests/:id/resolve', express.json({limit: '8kb'}), wrapped(async (req, res) => {
    const grant = await superAdmin(req, res); if (!grant) return;
    if (!/^[0-9a-f-]{36}$/.test(req.params.id)) return bad(res, 400, 'Μη έγκυρο αίτημα.');
    const [e] = await db.$queryRaw`SELECT "id","companyId","storeId","details" FROM "StoreOperatorAudit" WHERE "id"=${req.params.id} AND "eventType"=${HELP_ESCALATED} LIMIT 1`;
    if (!e) return bad(res, 404, 'Δεν βρέθηκε το αίτημα.');
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 2000) : '';
    await helpStore.add({companyId: e.companyId, storeId: e.storeId, actorId: grant.identity.userId, eventType: HELP_RESOLVED,
      details: {threadId: e.details?.threadId, escalationId: e.id, note, by: {userId: grant.identity.userId, name: grant.displayName, kind: 'SUPER_ADMIN'}}});
    res.json({ok: true});
  }));

  router.use('/api/claude-help', (error, _req, res, _next) => {
    if (error?.message === 'CLAUDE_HELP_PROVIDER' || error?.name === 'TimeoutError') return bad(res, 503, 'Ο Claude δεν απαντά αυτή τη στιγμή. Δοκιμάστε ξανά σε λίγο.');
    console.error('CLAUDE_HELP_ERROR', error?.message || error);
    return bad(res, 500, 'Η Βοήθεια Claude δεν ολοκληρώθηκε.');
  });
  return router;
}
