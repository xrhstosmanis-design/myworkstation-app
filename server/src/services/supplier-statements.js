// 26/12/2026 — Μηνιαίο αίτημα καρτέλας πελάτη στους προμηθευτές (αυτοματισμός Claude, απόφαση ιδιοκτήτη MyWorkStation).
// Την τελευταία ημέρα του μήνα (από 20:00 Ελλάδας), για κάθε κατάστημα με «Σύνδεση με Claude», στέλνει ΕΝΑ email στον
// ιδιοκτήτη/υπευθύνους: προμηθευτές με κίνηση τον μήνα, ποιοι έχουν email (έτοιμοι για αίτημα), ποιοι όχι, και τις αποκλίσεις
// MyWorkStation ↔ myDATA. Τα αιτήματα προς τους προμηθευτές φεύγουν ΜΟΝΟ με το «ναι» του ιδιοκτήτη στο Claude
// (mws_prepare_supplier_statement_requests → mws_confirm). Κάθε αίτημα έχει κωδικό στο θέμα για να αναγνωριστεί η απάντηση.
// Χωρίς αλλαγή σχήματος: StoreOperatorAudit SUPPLIER_STATEMENT_DIGEST / SUPPLIER_STATEMENT_REQUESTED.
import {randomBytes, randomUUID} from 'node:crypto';
import {automationRecipients} from './automation-recipients.js';
import {computeSupplierReconciliation} from './supplier-reconciliation.js';
import {storeAlias} from './store-alias.js';

export const STATEMENT_DIGEST = 'SUPPLIER_STATEMENT_DIGEST';
export const STATEMENT_REQUESTED = 'SUPPLIER_STATEMENT_REQUESTED';
const MONTHS = ['Ιανουάριο', 'Φεβρουάριο', 'Μάρτιο', 'Απρίλιο', 'Μάιο', 'Ιούνιο', 'Ιούλιο', 'Αύγουστο', 'Σεπτέμβριο', 'Οκτώβριο', 'Νοέμβριο', 'Δεκέμβριο'];
export const monthLabel = month => {const [y, m] = month.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`;};
const clean = v => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
const eur = n => Number(n || 0).toLocaleString('el-GR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' €';
const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
export const TOKEN_RE = /\[ΚΑΡΤΕΛΑ ([A-Z0-9]{8})\]/;
export const newToken = () => randomBytes(6).toString('base64').replace(/[^A-Za-z0-9]/g, '').toUpperCase().padEnd(8, 'X').slice(0, 8);

const athens = d => Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false})
  .formatToParts(d).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
// Τελευταία ημέρα του μήνα από 20:00 Ελλάδας → ο τρέχων μήνας· αλλιώς null.
export function digestMonth(now) {
  const p = athens(now), tomorrow = athens(new Date(now.getTime() + 24 * 3600_000));
  if (tomorrow.month === p.month || Number(p.hour) < 20) return null;
  return `${p.year}-${p.month}`;
}

// Ποιοι προμηθευτές είχαν κίνηση τον μήνα, με email ή χωρίς, και αν έχει ήδη σταλεί αίτημα.
export async function statementPlan(db, {companyId, storeId, month}) {
  const rec = await computeSupplierReconciliation(db, {companyId, storeId, month});
  const ids = [...new Set(rec.items.map(i => i.supplierId).filter(Boolean))];
  const sup = ids.length ? await db.$queryRaw`SELECT "id","name","email","taxId" FROM "Supplier" WHERE "companyId"=${companyId} AND "id"=ANY(${ids}::text[])` : [];
  const sent = ids.length ? await db.$queryRaw`SELECT DISTINCT "details"->>'supplierId' AS "supplierId" FROM "StoreOperatorAudit"
    WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "eventType"=${STATEMENT_REQUESTED} AND "details"->>'month'=${month}
      AND "details"->>'emailStatus' IN ('ACCEPTED','UNKNOWN','ATTEMPTING')` : [];
  const already = new Set(sent.map(s => s.supplierId)), byId = new Map(sup.map(s => [s.id, s]));
  const active = rec.items.filter(i => i.supplierId && (i.mydataCount || i.mwsCount));
  const row = i => {const s = byId.get(i.supplierId) || {}; const email = String(s.email || '').trim().toLowerCase();
    return {supplierId: i.supplierId, supplierName: s.name || i.supplierName, email: EMAIL.test(email) ? email : null, alreadyRequested: already.has(i.supplierId),
      mydataCount: i.mydataCount, mydataGross: i.mydataGross, mwsCount: i.mwsCount, mwsGross: i.mwsGross, balance: i.balance ?? null, issues: i.issues || 0};};
  const list = active.map(row);
  return {storeId, month, ready: list.filter(s => s.email && !s.alreadyRequested), requested: list.filter(s => s.alreadyRequested),
    withoutEmail: list.filter(s => !s.email && !s.alreadyRequested), issues: rec.items.filter(i => i.issues), reconciliation: rec};
}

export function statementRequestEmail({companyName, companyTaxId, storeName, supplierName, month, token, replyTo = null}) {
  const label = monthLabel(month);
  return {subject: `Αίτημα καρτέλας πελάτη · ${clean(companyName)} · ${label} [ΚΑΡΤΕΛΑ ${token}]`.slice(0, 250),
    text: [`Καλησπέρα σας,`, '',
      `Παρακαλούμε να μας στείλετε την καρτέλα πελάτη της επιχείρησης «${clean(companyName)}»${companyTaxId ? ` (ΑΦΜ ${clean(companyTaxId)})` : ''}${storeName ? `, κατάστημα ${clean(storeName)}` : ''}, για τον ${label}:`,
      'όλα τα τιμολόγια, τα πιστωτικά, τις πληρωμές και το υπόλοιπο στο τέλος του μήνα.', '',
      `Μπορείτε απλώς να απαντήσετε σε αυτό το email με συνημμένο PDF ή Excel, κρατώντας στο θέμα τον κωδικό [ΚΑΡΤΕΛΑ ${token}].`,
      ...(replyTo ? [`Η διεύθυνση email του καταστήματος είναι ${replyTo}.`] : []), '',
      `Ευχαριστούμε πολύ,`, clean(companyName), '',
      `(Το μήνυμα στάλθηκε μέσω MyWorkStation για λογαριασμό της επιχείρησης, προς ${clean(supplierName)}.)`].join('\n')};
}

// Αποστολή αιτημάτων (μόνο μετά από ρητό «ναι»). Ένα αίτημα ανά προμηθευτή και μήνα· καταγράφεται πριν σταλεί.
export async function sendStatementRequests(db, {companyId, storeId, month, supplierIds, send, actorId = null}) {
  const plan = await statementPlan(db, {companyId, storeId, month});
  const wanted = new Set(supplierIds), targets = plan.ready.filter(s => wanted.has(s.supplierId));
  const [company] = await db.$queryRaw`SELECT c."name",c."taxId",s."name" AS "storeName" FROM "Company" c JOIN "Store" s ON s."companyId"=c."id" WHERE c."id"=${companyId} AND s."id"=${storeId} LIMIT 1`;
  const results = [];
  for (const t of targets) {
    const token = newToken(), id = randomUUID();
    await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${id},${companyId},${storeId},NULL,${actorId || 'SYSTEM_SUPPLIER_STATEMENTS'},${STATEMENT_REQUESTED},${JSON.stringify({month, supplierId: t.supplierId,
        supplierName: t.supplierName, to: t.email, token, emailStatus: 'ATTEMPTING'})}::jsonb)`;
    const replyTo = storeAlias({id: storeId, name: company?.storeName});
    const mail = {...statementRequestEmail({companyName: company?.name || '', companyTaxId: company?.taxId || '', storeName: company?.storeName || '', supplierName: t.supplierName, month, token, replyTo}), ...(replyTo ? {replyTo} : {})};
    let status = 'UNKNOWN';
    try {const x = await send({companyId, storeId, to: t.email, ...mail}); if (x?.accepted?.length) status = 'ACCEPTED';} catch {/* ασαφές: δεν ξαναστέλνεται αυτόματα */}
    await db.$executeRaw`UPDATE "StoreOperatorAudit" SET "details"="details"||jsonb_build_object('emailStatus',${status}::text) WHERE "id"=${id}`;
    results.push({supplierId: t.supplierId, supplierName: t.supplierName, to: t.email, token, status});
  }
  const skipped = supplierIds.filter(id => !targets.some(t => t.supplierId === id)).map(id => {
    const s = [...plan.requested, ...plan.withoutEmail].find(x => x.supplierId === id);
    return {supplierId: id, supplierName: s?.supplierName || null, reason: s?.alreadyRequested ? 'Έχει ήδη σταλεί αίτημα για τον μήνα' : s ? 'Χωρίς email' : 'Χωρίς κίνηση τον μήνα'};
  });
  return {month, sent: results.filter(r => r.status === 'ACCEPTED').length, results, skipped};
}

export function statementDigestEmail({storeName, plan}) {
  const label = monthLabel(plan.month), active = plan.ready.length + plan.withoutEmail.length + plan.requested.length;
  const subject = `${clean(storeName)} · Προμηθευτές ${label} · ${active} με κίνηση · ${plan.issues.length} με απόκλιση`.slice(0, 250);
  const out = [`Προμηθευτές — ${clean(storeName)}, ${label}`, ''];
  out.push(`${active} προμηθευτές είχαν κίνηση τον μήνα.`);
  if (plan.ready.length) {out.push('', `✉️ ${plan.ready.length} έχουν email και είναι έτοιμοι για αίτημα καρτέλας πελάτη:`); for (const s of plan.ready.slice(0, 40)) out.push(`   - ${clean(s.supplierName)} (${s.email})`);}
  if (plan.withoutEmail.length) {out.push('', `❗ ${plan.withoutEmail.length} δεν έχουν email (συμπληρώστε το στην καρτέλα προμηθευτή ή πείτε στον Claude να τα βρει):`); for (const s of plan.withoutEmail.slice(0, 40)) out.push(`   - ${clean(s.supplierName)}`);}
  if (plan.issues.length) {
    out.push('', 'Αποκλίσεις MyWorkStation ↔ myDATA:');
    for (const i of plan.issues.slice(0, 25)) {
      out.push(`   ${clean(i.supplierName)}:`);
      for (const d of i.missingInMws.slice(0, 6)) out.push(`     - Λείπει από το MyWorkStation: ${clean(d.number)} της ${d.date?.split('-').reverse().join('/')} (${eur(d.gross)})`);
      for (const d of i.notInMydata.slice(0, 6)) out.push(`     - Δεν υπάρχει στο myDATA: ${clean(d.number)} της ${d.date?.split('-').reverse().join('/')} (${eur(d.gross)})`);
      for (const d of i.amountDiffs.slice(0, 6)) out.push(`     - Διαφορά ποσού στο ${clean(d.number)}: MyWorkStation ${eur(d.mwsGross)}, myDATA ${eur(d.mydataGross)}`);
    }
  }
  out.push('', `Για να σταλούν τα αιτήματα, πείτε στον Claude: «Στείλε τα αιτήματα καρτέλας του ${clean(storeName)} για ${label}».`,
    'Θα δείτε τη λίστα· τίποτα δεν στέλνεται στους προμηθευτές χωρίς το δικό σας «ναι». Όταν απαντήσουν, η καρτέλα συγκρίνεται αυτόματα.');
  return {subject, text: out.join('\n')};
}

export async function runStatementDigest(db, {store, send, now = new Date()}) {
  const month = digestMonth(now);
  if (!month) return {skipped: 'NOT_MONTH_END'};
  const [done] = await db.$queryRaw`SELECT 1 AS x FROM "StoreOperatorAudit" WHERE "storeId"=${store.id} AND "eventType"=${STATEMENT_DIGEST} AND "details"->>'month'=${month} LIMIT 1`;
  if (done) return {skipped: 'ALREADY_DONE'};
  const plan = await statementPlan(db, {companyId: store.companyId, storeId: store.id, month});
  const active = plan.ready.length + plan.withoutEmail.length + plan.requested.length;
  const recipients = active ? await automationRecipients(db, {companyId: store.companyId, storeId: store.id}) : [];
  const status = !active ? 'NOTHING' : recipients.length ? 'ATTEMPTING' : 'RECIPIENT_UNAVAILABLE', id = randomUUID();
  await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${id},${store.companyId},${store.id},NULL,'SYSTEM_SUPPLIER_STATEMENTS',${STATEMENT_DIGEST},${JSON.stringify({month, active, ready: plan.ready.length,
      withoutEmail: plan.withoutEmail.length, issues: plan.issues.length, emailStatus: status})}::jsonb)`;
  if (status !== 'ATTEMPTING') return {sent: 0, status};
  const mail = statementDigestEmail({storeName: store.name, plan});
  let accepted = 0;
  for (const to of recipients) {try {const x = await send({companyId: store.companyId, storeId: store.id, to, ...mail}); if (x?.accepted?.length) accepted++;} catch {/* ασαφές */}}
  await db.$executeRaw`UPDATE "StoreOperatorAudit" SET "details"="details"||jsonb_build_object('emailStatus',${accepted === recipients.length ? 'ACCEPTED' : 'UNKNOWN'}::text) WHERE "id"=${id}`;
  return {sent: accepted, status: 'SENT'};
}

export function createStatementScheduler({db, work, send, moduleGate, intervalMs = 15 * 60_000, now = () => new Date()}) {
  let timer = null, inflight = false;
  work.onStop(() => clearInterval(timer));
  async function sweep() {
    if (inflight || work.stopping || !digestMonth(now())) return;
    inflight = true;
    try {
      const stores = await db.$queryRaw`SELECT s."id",s."name",s."companyId" FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" AND c."active" WHERE s."active" ORDER BY s."id" LIMIT 2000`;
      const on = await moduleGate.enabled(stores.map(s => s.id));
      for (const store of stores) {
        if (work.stopping) break;
        if (!on.has(store.id)) continue;
        try {await runStatementDigest(db, {store, send, now: now()});} catch (error) {console.error('SUPPLIER_STATEMENT_STORE_FAILED', store.id, error?.message || error);}
      }
    } finally {inflight = false;}
  }
  return {sweep, start() {
    if (timer || work.stopping) return;
    timer = setInterval(() => {if (!work.stopping && !inflight) work.track(sweep()).catch(() => console.error('SUPPLIER_STATEMENT_SWEEP_FAILED'));}, intervalMs);
    timer.unref?.();
  }};
}
