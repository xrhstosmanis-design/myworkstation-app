// 26/12/2026 (αίτημα ιδιοκτήτη MyWorkStation) — «Εβδομαδιαία αναφορά BackOffice».
// Κάθε Δευτέρα ο ιδιοκτήτης καταστήματος με ενεργό module «Σύνδεση με Claude» λαμβάνει PDF: τι έκανε κάθε χρήστης
// του BackOffice, πόσο χρόνο είχε ενέργειες και πόσο ήταν συνδεδεμένος χωρίς καταγεγραμμένη ενέργεια.
//  - Κλειστό αρχικά. Το ανοίγει μόνο ο Ιδιοκτήτης (ή Super Admin με υποστήριξη), ανά κατάστημα.
//  - Καμία καταγραφή πριν ο ίδιος ο χρήστης δει την ενημέρωση (ισχύει στον server, όχι μόνο στην οθόνη).
//  - Μετρά μόνο αιτήματα που ξεκίνησαν από άνθρωπο. Οι αυτόματες ανανεώσεις οθονών δεν μετρούν ως ενέργεια.
//    Δεν καταγράφεται οθόνη, πληκτρολόγηση ή περιεχόμενο.
//  - Το κενό ονομάζεται «χωρίς καταγεγραμμένη ενέργεια»: δεν αποδεικνύει ότι ο εργαζόμενος δεν εργαζόταν.
//  - Τα στοιχεία τα βλέπει μόνο ο ιδιοκτήτης. Διαγράφονται μετά από 90 ημέρες.
// Καμία αλλαγή σχήματος: "StoreOperatorAudit", μία γραμμή ανά χρήστη/κατάστημα/ημέρα.
import {z} from 'zod';
import {randomUUID} from 'node:crypto';
import {authorizeStaffAdmin} from './backoffice-staff-accounts.js';
import {staffError} from './backoffice-staff-access.js';
import {operatorActivityAutomatic, operatorActivityLabel, operatorActivityRequests} from '../../../shared/operator-activity.mjs';

export const ACTIVITY_SETTINGS = 'BACKOFFICE_ACTIVITY_SETTINGS';
export const ACTIVITY_NOTICE = 'BACKOFFICE_ACTIVITY_NOTICE_SEEN';
export const ACTIVITY_DAY = 'BACKOFFICE_ACTIVITY_DAY';
export const ACTIVITY_REPORT = 'BACKOFFICE_ACTIVITY_REPORT';
export const ACTIVITY_ACTOR = 'SYSTEM_BACKOFFICE_ACTIVITY';
export const IDLE_AFTER_MINUTES = 10;       // κενό πάνω από αυτό δεν μετρά ως ενεργός χρόνος
export const PRESENCE_COVERS_MINUTES = 6;   // σήμα «ανοιχτή σελίδα» ανά 5′
export const RETENTION_DAYS = 90;
const DAY_MS = 86_400_000;

const athens = new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
export function athensClock(at) {
  const p = Object.fromEntries(athens.formatToParts(at).map(x => [x.type, x.value]));
  return {day: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute)};
}
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
// Η Δευτέρα της εβδομάδας που περιέχει την ημέρα.
export const mondayOf = day => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

// Λεπτά ημέρας με ενέργεια / με ανοιχτή σελίδα → χρόνοι και κενά.
export function summarizeDay({actions = [], presence = []}) {
  const sorted = a => [...new Set(a.map(Number).filter(m => Number.isInteger(m) && m >= 0 && m < 1440))].sort((x, y) => x - y);
  const acts = sorted(actions), all = sorted([...actions, ...presence]);
  const active = new Uint8Array(1441), connected = new Uint8Array(1441);
  const fill = (target, from, to) => {for (let m = from; m < Math.min(to, 1440); m++) target[m] = 1;};
  acts.forEach((m, i) => {const next = acts[i + 1]; fill(active, m, next !== undefined && next - m <= IDLE_AFTER_MINUTES ? next : m + 1);});
  all.forEach((m, i) => {const next = all[i + 1]; fill(connected, m, next !== undefined && next - m <= PRESENCE_COVERS_MINUTES ? next : m + 1);});
  let activeMinutes = 0, connectedMinutes = 0, start = null; const gaps = [];
  for (let m = 0; m <= 1440; m++) {
    const on = active[m] || connected[m], idle = connected[m] && !active[m];
    if (active[m]) activeMinutes++;
    if (on) connectedMinutes++;
    if (idle && start === null) start = m;
    if (!idle && start !== null) {if (m - start >= IDLE_AFTER_MINUTES) gaps.push([start, m]); start = null;}
  }
  return {activeMinutes, connectedMinutes, idleMinutes: connectedMinutes - activeMinutes, first: all[0] ?? null, last: all.at(-1) ?? null, gaps};
}

// ---------- Ρυθμίσεις ----------
const settingsInput = z.object({enabled: z.boolean(), email: z.string().trim().toLowerCase().email().max(254).optional(), staffInformed: z.boolean().optional()}).strict();

export async function readSettings(db, storeIds) {
  if (!storeIds.length) return new Map();
  const rows = await db.$queryRaw`SELECT DISTINCT ON ("storeId") "storeId","companyId","details" FROM "StoreOperatorAudit"
    WHERE "storeId"=ANY(${storeIds}::text[]) AND "eventType"=${ACTIVITY_SETTINGS} ORDER BY "storeId","createdAt" DESC,"id" DESC`;
  return new Map(rows.map(r => [r.storeId, {companyId: r.companyId, enabled: r.details?.enabled === true, email: r.details?.email || null, enabledAt: r.details?.enabledAt || null}]));
}

async function ownStore(db, user, storeId) {
  await authorizeStaffAdmin(db, user);
  if (typeof storeId !== 'string' || !storeId || storeId.length > 200) throw staffError(400, 'STAFF_STORE_INVALID', 'Μη έγκυρο κατάστημα.');
  const [store] = await db.$queryRaw`SELECT "id","name","companyId" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${user.companyId} AND "active" LIMIT 1`;
  if (!store) throw staffError(404, 'STAFF_STORE_INVALID', 'Δεν βρέθηκε ενεργό κατάστημα της εταιρείας.');
  return store;
}

export async function getActivitySettings(db, user, storeId, {moduleGate}) {
  const store = await ownStore(db, user, storeId);
  const moduleActive = (await moduleGate.enabled([store.id])).has(store.id);
  const saved = (await readSettings(db, [store.id])).get(store.id);
  const [owner] = await db.$queryRaw`SELECT lower(trim("email")) AS "email" FROM "User" WHERE "companyId"=${store.companyId} AND "role"::text='OWNER' AND trim("email")<>'' ORDER BY "createdAt" LIMIT 1`;
  const people = await noticeState(db, store, saved?.enabledAt);
  return {storeId: store.id, moduleActive, enabled: moduleActive && saved?.enabled === true, email: saved?.email || owner?.email || '', enabledAt: saved?.enabled ? saved.enabledAt : null,
    people: people.map(p => ({name: p.fullName, informed: Boolean(p.seenAt)})), idleAfterMinutes: IDLE_AFTER_MINUTES, retentionDays: RETENTION_DAYS};
}

export async function setActivitySettings(db, user, storeId, body, {moduleGate, now = new Date()}) {
  const parsed = settingsInput.safeParse(body || {});
  if (!parsed.success) throw staffError(400, 'ACTIVITY_SETTINGS_INVALID', 'Έλεγξε το email του ιδιοκτήτη.');
  const input = parsed.data, store = await ownStore(db, user, storeId);
  const saved = (await readSettings(db, [store.id])).get(store.id);
  if (input.enabled) {
    if (!(await moduleGate.enabled([store.id])).has(store.id)) throw staffError(403, 'MODULE_DISABLED', 'Η αναφορά χρειάζεται ενεργό module «Σύνδεση με Claude» σε αυτό το κατάστημα.');
    if (!input.email) throw staffError(400, 'ACTIVITY_SETTINGS_INVALID', 'Συμπλήρωσε το email του ιδιοκτήτη.');
    if (!saved?.enabled && input.staffInformed !== true) throw staffError(400, 'ACTIVITY_STAFF_NOTICE_REQUIRED', 'Επιβεβαίωσε ότι οι εργαζόμενοι θα ενημερωθούν πριν αρχίσει η καταγραφή.');
  }
  // Νέα ενεργοποίηση = νέα ενημέρωση των εργαζομένων. Η αλλαγή email δεν την επαναλαμβάνει.
  const enabledAt = input.enabled ? (saved?.enabled && saved.enabledAt) || now.toISOString() : null;
  await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${randomUUID()},${store.companyId},${store.id},NULL,${user.id},${ACTIVITY_SETTINGS},${JSON.stringify({enabled: input.enabled, email: input.email || saved?.email || null, enabledAt})}::jsonb)`;
  return getActivitySettings(db, user, storeId, {moduleGate});
}

// ---------- Ενημέρωση εργαζομένων ----------
async function noticeState(db, store, enabledAt) {
  return db.$queryRaw`SELECT a."userId",u."fullName",(SELECT MAX(n."createdAt") FROM "StoreOperatorAudit" n WHERE n."storeId"=${store.id} AND n."eventType"=${ACTIVITY_NOTICE}
      AND n."details"->>'userId'=a."userId" AND n."createdAt">=${enabledAt ? new Date(enabledAt) : new Date('9999-01-01')}) AS "seenAt"
    FROM "BackofficeStaffAccount" a JOIN "BackofficeStaffGrant" g ON g."userId"=a."userId" AND g."companyId"=a."companyId" AND g."active"
    JOIN "User" u ON u."id"=a."userId" WHERE a."companyId"=${store.companyId} AND a."active" AND g."storeId"=${store.id} ORDER BY u."fullName" LIMIT 500`;
}

const isStaff = user => user?.tokenType === 'BACKOFFICE_USER' && Boolean(user.id && user.companyId) && !user.isSuperAdmin && !user.supportContext && (user.staffAccess === true || user.role === 'EMPLOYEE');

export async function pendingNotice(db, user, {moduleGate}) {
  if (!isStaff(user)) return {stores: []};
  const stores = await db.$queryRaw`SELECT s."id",s."name",s."companyId" FROM "BackofficeStaffGrant" g JOIN "Store" s ON s."id"=g."storeId" AND s."companyId"=g."companyId" AND s."active"
    WHERE g."userId"=${user.id} AND g."companyId"=${user.companyId} AND g."active" ORDER BY s."name" LIMIT 200`;
  const settings = await readSettings(db, stores.map(s => s.id)), on = await moduleGate.enabled(stores.map(s => s.id)), pending = [];
  for (const s of stores) {
    const set = settings.get(s.id);
    if (!set?.enabled || !on.has(s.id)) continue;
    if (!(await noticeSeenAt(db, s.id, user.id, set.enabledAt))) pending.push({id: s.id, name: s.name});
  }
  return {stores: pending, idleAfterMinutes: IDLE_AFTER_MINUTES, retentionDays: RETENTION_DAYS};
}
async function noticeSeenAt(db, storeId, userId, enabledAt) {
  const [row] = await db.$queryRaw`SELECT MIN("createdAt") AS "at" FROM "StoreOperatorAudit" WHERE "storeId"=${storeId} AND "eventType"=${ACTIVITY_NOTICE}
    AND "details"->>'userId'=${userId} AND "createdAt">=${new Date(enabledAt || 0)}`;
  return row?.at ? new Date(row.at) : null;
}
export async function acknowledgeNotice(db, user, ctx) {
  const {stores} = await pendingNotice(db, user, ctx);
  for (const s of stores) await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${randomUUID()},${user.companyId},${s.id},NULL,${ACTIVITY_ACTOR},${ACTIVITY_NOTICE},${JSON.stringify({userId: user.id})}::jsonb)`;
  return {ok: true, stores: stores.length};
}

// ---------- Καταγραφή ----------
export function createActivityRecorder({db, work, moduleGate, now = () => new Date(), intervalMs = 60_000}) {
  let pending = new Map(), timer = null, flushing = null;
  const lastStore = new Map(); // εταιρικές λειτουργίες χωρίς κατάστημα: μετρούν στο τελευταίο κατάστημα του χρήστη
  const mark = (user, storeId, kind) => {
    const at = now(), {day, minute} = athensClock(at), key = JSON.stringify([user.companyId, storeId, user.id, day]);
    if (!pending.has(key)) {if (pending.size >= 5000) return; pending.set(key, new Map());}
    const marks = pending.get(key), entry = marks.get(minute) || {at, kinds: new Set()};
    entry.kinds.add(kind); marks.set(minute, entry);
  };
  function middleware(req, res, next) {
    res.once('finish', () => {
      try {
        const user = req.user;
        if (res.statusCode >= 400 || !isStaff(user)) return;
        const path = String(req.originalUrl || '').split('?')[0];
        if (path.startsWith('/api/auth/') || path === '/api/backoffice-staff/activity-notice') return;
        const header = req.get('x-backoffice-store-id') || '', person = JSON.stringify([user.companyId, user.id]);
        if (header.length > 200) return;
        if (header) {if (lastStore.size > 5000) lastStore.clear(); lastStore.set(person, header);}
        const storeId = header || lastStore.get(person) || '';
        if (path === '/api/backoffice-staff/activity-presence') return mark(user, storeId, 'p');
        if (req.get('x-mws-via') === 'claude' || req.get('x-mws-user-action') === '1') mark(user, storeId, 'a');
      } catch {/* η μέτρηση δεν επηρεάζει ποτέ την εργασία του χρήστη */}
    });
    next();
  }
  async function firstRecordedStore({companyId, userId}) {
    const rows = await db.$queryRaw`SELECT s."id" FROM "BackofficeStaffGrant" g JOIN "Store" s ON s."id"=g."storeId" AND s."companyId"=g."companyId" AND s."active"
      WHERE g."userId"=${userId} AND g."companyId"=${companyId} AND g."active" ORDER BY s."name",s."id" LIMIT 200`;
    const settings = await readSettings(db, rows.map(r => r.id)), on = await moduleGate.enabled(rows.map(r => r.id));
    return rows.find(r => settings.get(r.id)?.enabled && on.has(r.id))?.id || '';
  }
  async function write(batch) {
    const parsed = [...batch].map(([key, marks]) => {const [companyId, storeId, userId, day] = JSON.parse(key); return {companyId, storeId, userId, day, marks};});
    for (const p of parsed) if (!p.storeId) p.storeId = await firstRecordedStore(p);
    const ids = [...new Set(parsed.map(p => p.storeId).filter(Boolean))], settings = await readSettings(db, ids), on = await moduleGate.enabled(ids);
    for (const p of parsed) {
      const set = settings.get(p.storeId);
      if (!set?.enabled || set.companyId !== p.companyId || !on.has(p.storeId)) continue;
      const [grant] = await db.$queryRaw`SELECT 1 AS x FROM "BackofficeStaffGrant" WHERE "userId"=${p.userId} AND "companyId"=${p.companyId} AND "storeId"=${p.storeId} AND "active" LIMIT 1`;
      const seen = grant && await noticeSeenAt(db, p.storeId, p.userId, set.enabledAt);
      if (!seen) continue;
      const a = [], pr = [];
      for (const [minute, entry] of p.marks) if (entry.at >= seen) (entry.kinds.has('a') ? a : pr).push(minute);
      if (!a.length && !pr.length) continue;
      // Ατομική συγχώνευση: δύο διεργασίες δεν σβήνουν η μία τα λεπτά της άλλης.
      await db.$executeRaw`INSERT INTO "StoreOperatorAudit" AS t ("id","companyId","storeId","operatorId","actorId","eventType","details")
        VALUES (${`BOA:${p.storeId}:${p.userId}:${p.day}`},${p.companyId},${p.storeId},NULL,${ACTIVITY_ACTOR},${ACTIVITY_DAY},${JSON.stringify({userId: p.userId, day: p.day, a, p: pr})}::jsonb)
        ON CONFLICT ("id") DO UPDATE SET "details"=t."details"||jsonb_build_object(
          'a',(SELECT COALESCE(jsonb_agg(DISTINCT x),'[]'::jsonb) FROM jsonb_array_elements((t."details"->'a')||(EXCLUDED."details"->'a')) x),
          'p',(SELECT COALESCE(jsonb_agg(DISTINCT x),'[]'::jsonb) FROM jsonb_array_elements((t."details"->'p')||(EXCLUDED."details"->'p')) x))`;
    }
  }
  function flush() {
    if (flushing) return flushing;
    if (!pending.size) return Promise.resolve();
    const batch = pending; pending = new Map();
    flushing = write(batch).catch(error => console.error('BACKOFFICE_ACTIVITY_FLUSH_FAILED', error?.message || error)).finally(() => {flushing = null;});
    return flushing;
  }
  work.onStop(() => clearInterval(timer));
  return {middleware, flush, start() {
    if (timer || work.stopping) return;
    timer = setInterval(() => {if (!work.stopping) work.track(flush());}, intervalMs);
    timer.unref?.();
  }};
}

// ---------- Στοιχεία αναφοράς ----------
export async function readActivity(db, {store, from, to, enabledAt}) {
  const people = await noticeState(db, store, enabledAt);
  const rows = await db.$queryRaw`SELECT "details" FROM "StoreOperatorAudit" WHERE "storeId"=${store.id} AND "companyId"=${store.companyId} AND "eventType"=${ACTIVITY_DAY}
    AND "createdAt">=${new Date(Date.parse(`${from}T00:00:00Z`) - DAY_MS)} AND "details"->>'day'>=${from} AND "details"->>'day'<=${to} LIMIT 5000`;
  const known = new Map(people.map(p => [p.userId, p]));
  const missing = [...new Set(rows.map(r => r.details.userId))].filter(id => !known.has(id));
  if (missing.length) for (const u of await db.$queryRaw`SELECT "id" AS "userId","fullName" FROM "User" WHERE "id"=ANY(${missing}::text[]) AND "companyId"=${store.companyId}`) known.set(u.userId, {...u, seenAt: true});
  const work = await readWork(db, store, [...known.keys()], from, to);
  return [...known.values()].map(p => {
    const days = rows.filter(r => r.details.userId === p.userId).map(r => ({day: r.details.day, ...summarizeDay({actions: r.details.a, presence: r.details.p})})).sort((a, b) => a.day.localeCompare(b.day));
    const sum = key => days.reduce((n, d) => n + d[key], 0);
    return {name: p.fullName, informed: Boolean(p.seenAt), days, activeMinutes: sum('activeMinutes'), idleMinutes: sum('idleMinutes'), connectedMinutes: sum('connectedMinutes'), work: work.get(p.userId) || []};
  }).sort((a, b) => b.connectedMinutes - a.connectedMinutes || a.name.localeCompare(b.name, 'el'));
}

// «Τι έκανε»: πλήθη από τις εγγραφές που κρατούν ήδη οι ίδιες οι λειτουργίες (όπως το «Ιστορικό χειριστών»).
async function readWork(db, store, users, from, to) {
  const out = new Map(); if (!users.length) return out;
  const until = addDays(to, 1);
  const [has] = await db.$queryRaw`SELECT to_regclass('"PurchaseOrderPosting"') IS NOT NULL AS "postings",to_regclass('"WorkforceAuditLog"') IS NOT NULL AS "workforce",to_regclass('"StoreTransaction"') IS NOT NULL AS "transactions"`;
  const [bounds] = await db.$queryRaw`SELECT (${from}::date::timestamp AT TIME ZONE 'Europe/Athens') AS "from",(${until}::date::timestamp AT TIME ZONE 'Europe/Athens') AS "to"`;
  const rows = [
    ...await db.$queryRaw`SELECT 'STAFF' AS "kind","actorId","event","detail"->>'capability' AS "capability",COUNT(*)::int AS "count" FROM "BackofficeStaffAudit"
      WHERE "companyId"=${store.companyId} AND "actorId"=ANY(${users}::text[]) AND "detail"->>'storeId'=${store.id} AND "createdAt">=${bounds.from} AND "createdAt"<${bounds.to} GROUP BY 2,3,4`,
    ...await db.$queryRaw`SELECT 'STORE' AS "kind","actorId","eventType" AS "event","details"->>'capability' AS "capability",COUNT(DISTINCT COALESCE("details"->>'orderId',"id"))::int AS "count" FROM "StoreOperatorAudit"
      WHERE "companyId"=${store.companyId} AND "storeId"=${store.id} AND "actorId"=ANY(${users}::text[]) AND "createdAt">=${bounds.from} AND "createdAt"<${bounds.to}
        AND "eventType" NOT LIKE 'STORE_CHAT_%' AND NOT ("eventType"=ANY(${[...operatorActivityAutomatic]}::text[])) GROUP BY 2,3,4`,
    ...(has?.postings ? await db.$queryRaw`SELECT 'STORE' AS "kind",p."postedByUserId" AS "actorId",'INVOICE_POSTED' AS "event",NULL AS "capability",COUNT(*)::int AS "count" FROM "PurchaseOrderPosting" p
      JOIN "PurchaseOrder" o ON o."id"=p."orderId" AND o."companyId"=p."companyId" WHERE p."companyId"=${store.companyId} AND o."storeId"=${store.id} AND p."postedByUserId"=ANY(${users}::text[]) AND p."postedAt">=${bounds.from} AND p."postedAt"<${bounds.to} GROUP BY 2` : []),
    ...(has?.workforce ? await db.$queryRaw`SELECT 'WORKFORCE' AS "kind","actorUserId" AS "actorId","action" AS "event",NULL AS "capability",COUNT(*)::int AS "count" FROM "WorkforceAuditLog"
      WHERE "companyId"=${store.companyId} AND "storeId"=${store.id} AND "actorUserId"=ANY(${users}::text[]) AND "action" NOT LIKE 'STORE_CHAT_%'
        AND "createdAt">=(${bounds.from}::timestamptz AT TIME ZONE 'UTC') AND "createdAt"<(${bounds.to}::timestamptz AT TIME ZONE 'UTC') GROUP BY 2,3` : []),
    ...(has?.transactions ? await db.$queryRaw`SELECT 'TRANSACTION' AS "kind","actorId","type" AS "event",NULL AS "capability",COUNT(*)::int AS "count" FROM "StoreTransaction"
      WHERE "companyId"=${store.companyId} AND "storeId"=${store.id} AND "actorId"=ANY(${users}::text[]) AND "createdAt">=${bounds.from} AND "createdAt"<${bounds.to} GROUP BY 2,3` : []),
  ];
  for (const r of rows) {
    const label = operatorActivityLabel(r.kind, r.event, r.capability) + (operatorActivityRequests.includes(r.event) ? ' (αίτημα)' : '');
    if (!out.has(r.actorId)) out.set(r.actorId, new Map());
    const m = out.get(r.actorId); m.set(label, (m.get(label) || 0) + Number(r.count));
  }
  return new Map([...out].map(([id, m]) => [id, [...m].map(([label, count]) => ({label, count})).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'el'))]));
}

export async function previewActivity(db, user, storeId, {moduleGate, now = new Date()}) {
  const store = await ownStore(db, user, storeId);
  if (!(await moduleGate.enabled([store.id])).has(store.id)) throw staffError(403, 'MODULE_DISABLED', 'Η αναφορά χρειάζεται ενεργό module «Σύνδεση με Claude» σε αυτό το κατάστημα.');
  const set = (await readSettings(db, [store.id])).get(store.id), to = athensClock(now).day, from = addDays(to, -6);
  return {from, to, enabledAt: set?.enabledAt || null, people: await readActivity(db, {store, from, to, enabledAt: set?.enabledAt})};
}

// ---------- Εβδομαδιαίο email ----------
const clean = v => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
export const greekDay = day => day.split('-').reverse().join('/');
export const hours = minutes => `${Math.floor(minutes / 60)}ω ${String(minutes % 60).padStart(2, '0')}λ`;
export const clock = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const ACTIVITY_EXPLANATION = `Ενεργός χρόνος: διαστήματα με ενέργειες στο BackOffice, με κενό έως ${IDLE_AFTER_MINUTES} λεπτά. «Χωρίς καταγεγραμμένη ενέργεια»: η σελίδα ήταν ανοιχτή αλλά δεν έγινε κάτι στο πρόγραμμα. `
  + 'Δεν σημαίνει ότι ο εργαζόμενος δεν εργαζόταν: μπορεί να παραλάμβανε εμπόρευμα, να μιλούσε με προμηθευτή ή να εξυπηρετούσε πελάτη. Ρωτήστε πριν βγάλετε συμπέρασμα.';

export function activityEmail({stores, from, to}) {
  const names = stores.map(s => clean(s.name)), period = `${greekDay(from)} – ${greekDay(to)}`;
  const subject = `Εβδομαδιαία αναφορά BackOffice ${period} · ${names.length > 2 ? `${names.length} καταστήματα` : names.join(', ')}`.slice(0, 250);
  const text = [`Εβδομαδιαία αναφορά BackOffice, ${period}`, '',
    ...stores.flatMap(s => [clean(s.name), ...(s.people.length ? s.people.map(p => p.informed
      ? `- ${clean(p.name)}: ενεργός χρόνος ${hours(p.activeMinutes)}, χωρίς καταγεγραμμένη ενέργεια ${hours(p.idleMinutes)}`
      : `- ${clean(p.name)}: δεν έχει δει ακόμη την ενημέρωση, δεν καταγράφεται χρόνος`) : ['- Δεν υπάρχουν χρήστες BackOffice']), '']),
    'Αναλυτικά ανά ημέρα και τι έκανε ο καθένας: στο συνημμένο PDF.', '', ACTIVITY_EXPLANATION, '',
    'Η αναφορά περιέχει προσωπικά δεδομένα εργαζομένων και προορίζεται μόνο για τον ιδιοκτήτη.'].join('\n');
  return {subject, text};
}

export function activitySections({stores, from, to}) {
  const out = [{heading: `Περίοδος ${greekDay(from)} – ${greekDay(to)}`, text: ACTIVITY_EXPLANATION}];
  for (const s of stores) {
    const started = s.enabledAt && athensClock(new Date(s.enabledAt)).day > from ? `Ο χρόνος μετρά από ${greekDay(athensClock(new Date(s.enabledAt)).day)}, που ενεργοποιήθηκε η καταγραφή.` : null;
    out.push({heading: clean(s.name), text: started || (s.people.length ? null : 'Δεν υπάρχουν χρήστες BackOffice.')});
    for (const p of s.people) {
      const lines = p.informed ? [`Ενεργός χρόνος ${hours(p.activeMinutes)} · Χωρίς καταγεγραμμένη ενέργεια ${hours(p.idleMinutes)} · Σύνολο συνδεδεμένος ${hours(p.connectedMinutes)}`,
        ...(p.days.length ? p.days.map(d => `${greekDay(d.day)}  ${clock(d.first)}–${clock(d.last)}: ενεργός ${hours(d.activeMinutes)}, χωρίς ενέργεια ${hours(d.idleMinutes)}`
          + (d.gaps.length ? ` (${d.gaps.slice(0, 6).map(g => `${clock(g[0])}–${clock(g[1])}`).join(', ')}${d.gaps.length > 6 ? ` και ${d.gaps.length - 6} ακόμη` : ''})` : '')) : ['Δεν συνδέθηκε στο BackOffice αυτή την εβδομάδα.'])]
        : ['Δεν έχει δει ακόμη την ενημέρωση, οπότε δεν καταγράφεται χρόνος.'];
      lines.push(p.work.length ? `Τι έκανε: ${p.work.slice(0, 25).map(w => `${clean(w.label)} ${w.count}`).join(' · ')}${p.work.length > 25 ? ' · και άλλα' : ''}` : 'Τι έκανε: καμία καταχώριση ή αλλαγή.');
      out.push({heading: clean(p.name), text: lines.join('\n')});
    }
  }
  return out;
}

export async function runWeeklyActivity(db, {stores, send, buildPdf, now = new Date()}) {
  const today = athensClock(now), monday = mondayOf(today.day);
  if (today.day === monday && today.minute < 8 * 60 + 45) return {sent: 0};
  const from = addDays(monday, -7), to = addDays(monday, -1), settings = await readSettings(db, stores.map(s => s.id)), groups = new Map();
  for (const store of stores) {
    const set = settings.get(store.id);
    if (!set?.enabled || !set.email || !set.enabledAt || athensClock(new Date(set.enabledAt)).day > to) continue;
    // Καταγραφή ΠΡΙΝ την αποστολή, με σταθερό κλειδί: ποτέ δεύτερη αναφορά για την ίδια εβδομάδα.
    const claimed = await db.$queryRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${`BOA-R:${store.id}:${from}`},${store.companyId},${store.id},NULL,${ACTIVITY_ACTOR},${ACTIVITY_REPORT},${JSON.stringify({from, to, emailStatus: 'ATTEMPTING'})}::jsonb) ON CONFLICT ("id") DO NOTHING RETURNING "id"`;
    if (!claimed.length) continue;
    const key = JSON.stringify([store.companyId, set.email]);
    if (!groups.has(key)) groups.set(key, {email: set.email, stores: []});
    groups.get(key).stores.push({...store, enabledAt: set.enabledAt});
  }
  let sent = 0;
  for (const g of groups.values()) {
    let status = 'UNKNOWN';
    try {
      for (const s of g.stores) s.people = await readActivity(db, {store: s, from, to, enabledAt: s.enabledAt});
      const pdf = await buildPdf({title: 'Εβδομαδιαία αναφορά BackOffice', storeName: g.stores.length === 1 ? clean(g.stores[0].name) : `${g.stores.length} καταστήματα`, generatedAt: greekDay(today.day), sections: activitySections({stores: g.stores, from, to})});
      const r = await send({companyId: g.stores[0].companyId, storeId: g.stores[0].id, to: g.email, ...activityEmail({stores: g.stores, from, to}),
        pdf, filename: `Anafora_BackOffice_${from}_${to}.pdf`});
      if (r?.accepted?.length) {status = 'ACCEPTED'; sent++;}
    } catch (error) {console.error('BACKOFFICE_ACTIVITY_REPORT_FAILED', g.stores[0].id, error?.message || error);}
    await db.$executeRaw`UPDATE "StoreOperatorAudit" SET "details"="details"||jsonb_build_object('emailStatus',${status}::text) WHERE "id"=ANY(${g.stores.map(s => `BOA-R:${s.id}:${from}`)}::text[])`;
  }
  return {sent, from, to};
}

export async function purgeActivity(db, {storeIds, now = new Date()}) {
  return db.$executeRaw`DELETE FROM "StoreOperatorAudit" WHERE "storeId"=ANY(${storeIds}::text[]) AND "eventType"=${ACTIVITY_DAY} AND "actorId"=${ACTIVITY_ACTOR}
    AND "createdAt"<${new Date(now.getTime() - RETENTION_DAYS * DAY_MS)} AND "createdAt">=${new Date(now.getTime() - (RETENTION_DAYS + 60) * DAY_MS)}`;
}

export function createActivityReportScheduler({db, work, send, buildPdf, moduleGate, intervalMs = 10 * 60_000, now = () => new Date()}) {
  let timer = null, inflight = false, purged = null;
  work.onStop(() => clearInterval(timer));
  async function sweep() {
    if (inflight || work.stopping) return;
    inflight = true;
    try {
      const [ready] = await db.$queryRaw`SELECT to_regclass('"StorePaidModule"') IS NOT NULL AND to_regclass('"StoreOperatorAudit"') IS NOT NULL AND to_regclass('"BackofficeStaffGrant"') IS NOT NULL AS ok`;
      if (!ready?.ok) return;
      const stores = await db.$queryRaw`SELECT s."id",s."name",s."companyId" FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" AND c."active" WHERE s."active" ORDER BY s."companyId",s."name",s."id" LIMIT 2000`;
      const on = await moduleGate.enabled(stores.map(s => s.id));
      await runWeeklyActivity(db, {stores: stores.filter(s => on.has(s.id)), send, buildPdf, now: now()});
      const t = athensClock(now());
      // Η διαγραφή γίνεται και όπου η καταγραφή ή το module έχει κλείσει.
      if (purged !== t.day && t.minute >= 240) {await purgeActivity(db, {storeIds: stores.map(s => s.id), now: now()}); purged = t.day;}
    } finally {inflight = false;}
  }
  return {sweep, start() {
    if (timer || work.stopping) return;
    timer = setInterval(() => {if (!work.stopping && !inflight) work.track(sweep()).catch(error => console.error('BACKOFFICE_ACTIVITY_SWEEP_FAILED', error?.message || error));}, intervalMs);
    timer.unref?.();
  }};
}
