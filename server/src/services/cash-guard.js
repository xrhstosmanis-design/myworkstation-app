// 23/12/2026 — «Ασφάλεια ταμείου» (αυτοματισμός Claude, απόφαση ιδιοκτήτη MyWorkStation).
// Άμεση ειδοποίηση ΜΟΝΟ όταν κάτι ξεφεύγει, όχι καθημερινή αναφορά (αυτή υπάρχει ήδη στο module
// «Ασυνήθιστες Κινήσεις Χειριστών»). Κάθε 5′, για καταστήματα με ενεργό «Σύνδεση με Claude», ελέγχει τα συμβάντα
// POS των τελευταίων 30′ και στέλνει email στον ιδιοκτήτη/υπεύθυνους για:
//   - ακύρωση καλαθιού ≥ 20 €, αφαίρεση/μείωση ποσότητας ≥ 15 € σε μία κίνηση, μείωση τιμής ≥ 5 €,
//   - επιστροφή ≥ 20 €, διαφορά ταμείου στο κλείσιμο βάρδιας ≥ 10 €,
//   - ≥ 6 αφαιρέσεις/ακυρώσεις του ίδιου χειριστή μέσα σε 60′.
// Όπου το κατάστημα έχει κάμερα και υπάρχει συμβάν βίντεο για την κίνηση, το email το λέει (το απόσπασμα
// ανοίγει από το BackOffice → Βίντεο). Τίποτα δεν αλλάζει· οι ενδείξεις δεν αποδεικνύουν λάθος ή κακή πρόθεση.
// Χωρίς AI, χωρίς σχήμα (StoreOperatorAudit CASH_GUARD_ALERT με τα κλειδιά ήδη ειδοποιημένων κινήσεων).
import {randomUUID} from 'node:crypto';
import {automationRecipients} from './automation-recipients.js';

export const CASH_GUARD_ALERT = 'CASH_GUARD_ALERT';
export const CASH_GUARD_LIMITS = Object.freeze({cancel: 20, removal: 15, priceDown: 5, ret: 20, shiftVariance: 10, burstCount: 6, burstMinutes: 60});
const num = v => (typeof v === 'number' && Number.isFinite(v)) ? v : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

export function returnValue(details) {
  const items = Array.isArray(details?.items) ? details.items : [];
  let sum = 0;
  for (const i of items) sum += num(i?.lineTotal) ?? (num(i?.totalCents) !== null ? num(i.totalCents) / 100 : 0);
  return r2(Math.abs(sum || num(details?.total) || 0));
}

// Μία κίνηση POS → ειδοποίηση ή null.
export function flagAction(a, L = CASH_GUARD_LIMITS) {
  const d = a.details || {}, diff = num(d.difference);
  const base = {key: 'A:' + a.id, sourceType: 'PosSaleActionAudit', sourceId: a.id, at: a.createdAt, operator: a.actorName || d.actorName || '—'};
  if (a.actionType === 'CART_CANCEL') {
    const total = Math.abs(num(d.total) || 0);
    if (total >= L.cancel) return {...base, kind: 'CANCEL', amount: r2(total), text: `Ακύρωση καλαθιού ${total.toFixed(2)} € (${(Array.isArray(d.items) ? d.items.length : 0)} είδη)`};
  }
  if ((a.actionType === 'CART_ITEM_REMOVE' || a.actionType === 'CART_QTY_CHANGE') && diff !== null && -diff >= L.removal)
    return {...base, kind: 'REMOVAL', amount: r2(-diff), text: `Αφαίρεση ${(-diff).toFixed(2)} € · ${d.productName || ''}`.trim()};
  if (a.actionType === 'PRICE_CHANGE' && diff !== null && -diff >= L.priceDown)
    return {...base, kind: 'PRICE_DOWN', amount: r2(-diff), text: `Μείωση τιμής ${num(d.oldPrice) ?? '?'} → ${num(d.newPrice) ?? '?'} € (−${(-diff).toFixed(2)} €) · ${d.productName || ''}`.trim()};
  if (['RETURN_ITEMS', 'RETURN', 'SCANNED_CASH_RETURN'].includes(a.actionType)) {
    const v = returnValue(d);
    if (v >= L.ret) return {...base, kind: 'RETURN', amount: v, text: `Επιστροφή ${v.toFixed(2)} €`};
  }
  return null;
}

// 25/12/2026 (Διαδόχου, 3 ψευδείς ειδοποιήσεις σε μία βραδιά): μείωση/αφαίρεση του ίδιου είδους λίγα δευτερόλεπτα
// μετά το χτύπημά του είναι διόρθωση διπλού barcode ή αλλαγή γνώμης στο καλάθι, όχι ύποπτη κίνηση.
// Δεν μετρά στον κανόνα «πολλές αφαιρέσεις»· η μεμονωμένη αφαίρεση ≥ 15 € και η ακύρωση καλαθιού μετρούν πάντα.
export const QUICK_CORRECTION_SECONDS = 10;
const opKey = a => a.actorId || 'name:' + (a.actorName || a.details?.actorName || '');
export function isQuickCorrection(a, addsByKey, seconds = QUICK_CORRECTION_SECONDS) {
  if (a.actionType !== 'CART_ITEM_REMOVE' && a.actionType !== 'CART_QTY_CHANGE') return false;
  const pid = a.details?.productId; if (!pid) return false;
  const t = new Date(a.createdAt).getTime();
  return (addsByKey.get(opKey(a) + '|' + pid) || []).some(x => x <= t && t - x <= seconds * 1000);
}

export function flagBursts(actions, now, L = CASH_GUARD_LIMITS) {
  const since = new Date(now.getTime() - L.burstMinutes * 60_000), by = new Map(), adds = new Map();
  for (const a of actions) {
    const up = a.actionType === 'CART_ITEM_ADD' || (a.actionType === 'CART_QTY_CHANGE' && (num(a.details?.difference) ?? 0) > 0);
    if (!up || !a.details?.productId) continue;
    const k = opKey(a) + '|' + a.details.productId;
    if (!adds.has(k)) adds.set(k, []);
    adds.get(k).push(new Date(a.createdAt).getTime());
  }
  for (const a of actions) {
    if (new Date(a.createdAt) < since) continue;
    const isRemoval = a.actionType === 'CART_CANCEL' || a.actionType === 'CART_ITEM_REMOVE' || (a.actionType === 'CART_QTY_CHANGE' && (num(a.details?.difference) ?? 0) < 0);
    if (!isRemoval || isQuickCorrection(a, adds)) continue;
    const op = opKey(a);
    if (!by.has(op)) by.set(op, {name: a.actorName || a.details?.actorName || '—', list: []});
    by.get(op).list.push(a);
  }
  const out = [];
  const bucket = Math.floor(now.getTime() / (L.burstMinutes * 60_000));
  for (const [op, g] of by) if (g.list.length >= L.burstCount) {
    const value = r2(g.list.reduce((s, a) => s + (a.actionType === 'CART_CANCEL' ? Math.abs(num(a.details?.total) || 0) : Math.abs(num(a.details?.difference) || 0)), 0));
    out.push({key: `B:${op}:${bucket}`, kind: 'BURST', operator: g.name, at: g.list[g.list.length - 1].createdAt, amount: value,
      text: `${g.list.length} αφαιρέσεις/ακυρώσεις σε ${L.burstMinutes}′ (${value.toFixed(2)} €)`});
  }
  return out;
}

export function flagShift(s, L = CASH_GUARD_LIMITS) {
  const v = num(s.variance);
  if (v === null || Math.abs(v) < L.shiftVariance) return null;
  return {key: 'S:' + s.id, kind: 'SHIFT', sourceType: 'CashShiftSession', sourceId: s.id, at: s.closedAt, operator: s.closedByName || '—', amount: r2(v),
    text: `Κλείσιμο βάρδιας${s.terminalPos ? ' ' + s.terminalPos : ''} με ${v > 0 ? 'πλεόνασμα' : 'έλλειμμα'} ${Math.abs(v).toFixed(2)} €`};
}

const clean = v => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
const time = d => new Intl.DateTimeFormat('el-GR', {timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', hour12: false}).format(new Date(d));
export function cashGuardEmail({storeName, alerts}) {
  const subject = `${clean(storeName)} · Ασφάλεια ταμείου · ${alerts.length} ${alerts.length === 1 ? 'ένδειξη' : 'ενδείξεις'}`.slice(0, 250);
  const text = [`Ασφάλεια ταμείου — ${clean(storeName)}`, '', 'Μόλις έγιναν κινήσεις που ξεφεύγουν από το συνηθισμένο:', '',
    ...alerts.map(a => `- ${time(a.at)} · ${clean(a.operator)} · ${clean(a.text)}${a.video ? ' · 🎥 υπάρχει βίντεο (BackOffice → Βίντεο)' : ''}`), '',
    'Οι ενδείξεις δεν αποδεικνύουν λάθος ή κακή πρόθεση· βοηθούν να ελέγξετε έγκαιρα. Για λεπτομέρειες πείτε στον Claude:',
    `«Δείξε μου τις ασυνήθιστες κινήσεις του ${clean(storeName)} σήμερα».`].join('\n');
  return {subject, text};
}

export async function runCashGuard(db, {store, send, now = new Date()}) {
  const since = new Date(now.getTime() - 30 * 60_000), burstSince = new Date(now.getTime() - CASH_GUARD_LIMITS.burstMinutes * 60_000);
  const actions = await db.$queryRaw`SELECT "id","actionType","actorId","actorName","details","createdAt" FROM "PosSaleActionAudit"
    WHERE "storeId"=${store.id} AND "companyId"=${store.companyId} AND "createdAt">=${burstSince}
      AND "actionType" IN ('CART_ITEM_ADD','CART_CANCEL','CART_ITEM_REMOVE','CART_QTY_CHANGE','PRICE_CHANGE','RETURN_ITEMS','RETURN','SCANNED_CASH_RETURN')
    ORDER BY "createdAt" LIMIT 10000`;
  const shifts = await db.$queryRaw`SELECT "id","variance","closedAt","closedByName","terminalPos" FROM "CashShiftSession"
    WHERE "storeId"=${store.id} AND "companyId"=${store.companyId} AND "status"='CLOSED' AND "closedAt">=${since} LIMIT 50`;
  const found = [...actions.filter(a => new Date(a.createdAt) >= since).map(a => flagAction(a)).filter(Boolean),
    ...flagBursts(actions, now), ...shifts.map(s => flagShift(s)).filter(Boolean)];
  if (!found.length) return {alerts: 0};
  const seenRows = await db.$queryRaw`SELECT DISTINCT jsonb_array_elements_text("details"->'keys') AS k FROM "StoreOperatorAudit"
    WHERE "storeId"=${store.id} AND "eventType"=${CASH_GUARD_ALERT} AND "createdAt">=${new Date(now.getTime() - 3 * 3_600_000)}`;
  const seen = new Set(seenRows.map(r => r.k));
  const fresh = found.filter(a => !seen.has(a.key));
  if (!fresh.length) return {alerts: 0};
  const sources = fresh.filter(a => a.sourceId).map(a => a.sourceId);
  const videos = sources.length ? await db.$queryRaw`SELECT "sourceId" FROM "VideoOperationalEvent" WHERE "companyId"=${store.companyId} AND "storeId"=${store.id}
      AND "sourceId"=ANY(${sources}::text[])` : [];
  const withVideo = new Set(videos.map(v => v.sourceId));
  for (const a of fresh) a.video = Boolean(a.sourceId && withVideo.has(a.sourceId));
  fresh.sort((a, b) => new Date(a.at) - new Date(b.at));
  const recipients = (await automationRecipients(db, {companyId: store.companyId, storeId: store.id}));
  const id = randomUUID();
  await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${id},${store.companyId},${store.id},NULL,'SYSTEM_CASH_GUARD',${CASH_GUARD_ALERT},${JSON.stringify({keys: fresh.map(a => a.key),
      alerts: fresh.map(({key, sourceType, sourceId, kind, amount, at, operator, video}) => ({key, sourceType, sourceId, kind, amount, at, operator, video})),
      emailStatus: recipients.length ? 'ATTEMPTING' : 'RECIPIENT_UNAVAILABLE'})}::jsonb)`;
  if (!recipients.length) return {alerts: fresh.length, sent: 0};
  const mail = cashGuardEmail({storeName: store.name, alerts: fresh});
  let accepted = 0;
  for (const to of recipients) {
    try {const x = await send({companyId: store.companyId, storeId: store.id, to, ...mail}); if (x?.accepted?.length) accepted++;} catch {/* ασαφές */}
  }
  await db.$executeRaw`UPDATE "StoreOperatorAudit" SET "details"="details"||jsonb_build_object('emailStatus',${accepted === recipients.length ? 'ACCEPTED' : 'UNKNOWN'}::text,'recipients',${recipients.length}::int)
    WHERE "id"=${id}`;
  return {alerts: fresh.length, sent: accepted};
}

export function createCashGuardScheduler({db, work, send, moduleGate, intervalMs = 5 * 60_000, now = () => new Date()}) {
  let timer = null, inflight = false;
  work.onStop(() => clearInterval(timer));
  async function sweep() {
    if (inflight || work.stopping) return;
    inflight = true;
    try {
      const stores = await db.$queryRaw`SELECT s."id",s."name",s."companyId" FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" AND c."active"
        WHERE s."active" ORDER BY s."id" LIMIT 2000`;
      const on = await moduleGate.enabled(stores.map(s => s.id));
      for (const store of stores) {
        if (work.stopping) break;
        if (!on.has(store.id)) continue;
        try {await runCashGuard(db, {store, send, now: now()});} catch (error) {console.error('CASH_GUARD_STORE_FAILED', store.id, error?.message || error);}
      }
    } finally {inflight = false;}
  }
  return {sweep, start() {
    if (timer || work.stopping) return;
    timer = setInterval(() => {if (!work.stopping && !inflight) work.track(sweep()).catch(() => console.error('CASH_GUARD_SWEEP_FAILED'));}, intervalMs);
    timer.unref?.();
  }};
}
