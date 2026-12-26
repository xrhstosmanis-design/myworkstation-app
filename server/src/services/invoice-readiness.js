// 23/12/2026 — «Έτοιμα τιμολόγια» (αυτοματισμός Claude, απόφαση ιδιοκτήτη MyWorkStation).
// Δύο φορές τη μέρα (08:00 και 16:00 Ελλάδας), για κάθε κατάστημα με ενεργό «Σύνδεση με Claude», χωρίζει τα
// πρόχειρα τιμολόγια αγορών σε «έτοιμα για τιμολόγηση» και «χρειάζονται κάτι» με ακριβώς τι λείπει, και στέλνει
// ΕΝΑ email στον ιδιοκτήτη/υπεύθυνους — μόνο όταν η εικόνα άλλαξε από το προηγούμενο μήνυμα.
// Η αυτόματη δουλειά (λήψη myDATA, γραμμές από XML/PDF, αντιστοιχίσεις κωδικών) γίνεται ήδη κεντρικά·
// εδώ ΔΕΝ αλλάζει τίποτα: τιμολόγηση μόνο από τον ιδιοκτήτη μέσω Claude (mws_prepare_finalize_purchase_drafts → ναι).
// Ίδια κριτήρια με το summarizeOrder του Claude: προμηθευτής, γραμμές, αντιστοίχιση ειδών, τεμάχια ανά κιβώτιο.
// Επιπλέον σύγκριση συνόλου με το myDATA. Χωρίς AI, χωρίς αλλαγή σχήματος (StoreOperatorAudit INVOICE_READINESS_DIGEST).
import {createHash, randomUUID} from 'node:crypto';
import {automationRecipients} from './automation-recipients.js';
import {readSupplierCardChanges} from './supplier-card-changes.js';
import {readInvoiceCardVat, readCardVatLines} from './invoice-card-vat.js';
import {assertInvoiceStockAvailable} from '../lib/invoice-common-draft.js';
import {readMissingCreditNotes} from './missing-credit-notes.js';

export const INVOICE_READINESS_DIGEST = 'INVOICE_READINESS_DIGEST';
const TOTAL_TOLERANCE = 0.05, MAX_DEEP_CHECKS = 40, MAX_DRAFTS = 400;
const ROLLBACK = Symbol('invoice-readiness-rollback');
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

export function classifyDraft(d) {
  const needs = [];
  const lines = Number(d.lines) || 0, unmatched = Number(d.unmatched) || 0, packZero = Number(d.packZero) || 0;
  if (!d.supplierId) needs.push({code: 'SUPPLIER', text: d.issuerVat ? `Προμηθευτής με ΑΦΜ ${d.issuerVat} δεν είναι καταχωρημένος` : 'Χωρίς προμηθευτή'});
  if (!lines) {
    if (!d.hasOriginal && !d.xmlItems) needs.push({code: 'ORIGINAL', text: 'Χρειάζεται φωτογραφία ή PDF του τιμολογίου (ο πάροχος δεν δίνει πρωτότυπο και το myDATA δεν έχει είδη)'});
    else return {state: 'PENDING', needs: [{code: 'PENDING', text: 'Οι γραμμές συμπληρώνονται αυτόματα'}]};
  }
  if (unmatched) needs.push({code: 'MAPPING', text: `${unmatched} ${unmatched === 1 ? 'γραμμή' : 'γραμμές'} χωρίς αντιστοίχιση είδους`});
  if (packZero) needs.push({code: 'PACK', text: `${packZero} ${packZero === 1 ? 'γραμμή κιβωτίου' : 'γραμμές κιβωτίου'} χωρίς τεμάχια ανά κιβώτιο`});
  if (lines && d.mydataGross !== null && d.mydataGross !== undefined && Math.abs(r2(d.gross) - r2(d.mydataGross)) > TOTAL_TOLERANCE)
    needs.push({code: 'TOTAL', text: `Σύνολο ${r2(d.gross).toFixed(2)} € ενώ στο myDATA ${r2(d.mydataGross).toFixed(2)} €`});
  return needs.length ? {state: 'NEEDS', needs} : {state: 'READY', needs: []};
}

export async function invoiceReadiness(db, {companyId, storeId, days = 90, now = new Date()}) {
  const since = new Date(now.getTime() - days * 86_400_000);
  const rows = await db.$queryRaw`
    WITH o AS (
      SELECT o."id",o."supplierId",o."invoiceNumber",o."createdAt",o."sourceDocumentId",o."description",su."name" AS "supplierName",
        m."issuerVat",m."totalGross" AS "mydataGross",m."invoiceType",m."issueDate",(i."attachmentId" IS NOT NULL) AS "hasOriginal",
        (m."id" IS NOT NULL AND m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?itemDescr') AS "xmlItems"
      FROM "PurchaseOrder" o
      LEFT JOIN "Supplier" su ON su."id"=o."supplierId" AND su."companyId"=o."companyId"
      LEFT JOIN "MyDataInboundDocument" m ON m."companyId"=o."companyId" AND m."storeId"=o."storeId" AND m."rawPayload"->>'mydataDraftOrderId'=o."id"
      LEFT JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=o."companyId"
      WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."status"='NEW' AND o."createdAt">=${since}
      ORDER BY COALESCE(m."issueDate"::timestamp,o."createdAt"::timestamp) DESC,o."id" LIMIT ${MAX_DRAFTS})
    SELECT o.*,COUNT(l."id")::int AS "lines",
      COUNT(l."id") FILTER (WHERE l."productId" IS NULL AND l."quantity">0 AND (l."unitCost">0 OR l."grossAmount">0))::int AS "unmatched",
      COUNT(l."id") FILTER (WHERE l."invoiceUnit"='PACKAGE' AND COALESCE(l."stockUnitsPerInvoiceUnit",0)<=0)::int AS "packZero",
      COALESCE(SUM(l."grossAmount"),0) AS "gross"
    FROM o LEFT JOIN "PurchaseOrderLine" l ON l."orderId"=o."id"
    GROUP BY o."id",o."supplierId",o."invoiceNumber",o."createdAt",o."sourceDocumentId",o."description",o."supplierName",o."issuerVat",o."mydataGross",o."invoiceType",o."issueDate",o."hasOriginal",o."xmlItems"
    ORDER BY o."createdAt"`;
  // 26/12/2026: με πάνω από 400 πρόχειρα (Παίδων, ΚΑΤ) φαίνονται τα 400 νεότερα παραστατικά· πριν έμεναν τα 400 παλιότερα.
  const [all] = rows.length < MAX_DRAFTS ? [] : await db.$queryRaw`SELECT COUNT(*)::int AS "drafts" FROM "PurchaseOrder" o
    WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."status"='NEW' AND o."createdAt">=${since}`;
  const olderHidden = Math.max(0, (Number(all?.drafts) || 0) - rows.length);
  const ready = [], needs = [], pending = [];
  let deep = 0;
  for (const row of rows) {
    const c = classifyDraft({...row, mydataGross: row.mydataGross === null ? null : Number(row.mydataGross), gross: Number(row.gross)});
    // 25/12/2026: ό,τι φαίνεται έτοιμο περνά και από τους ίδιους ελέγχους με την οριστικοποίηση
    // (πιθανό διπλό, κωδικός που άλλαξε κάρτα), για να μη φαίνεται «έτοιμο» κάτι που θα απορριφθεί.
    if (c.state === 'READY' && deep < MAX_DEEP_CHECKS) {
      deep++;
      c.needs = await finalizeBlocks(db, {companyId, storeId, row});
      if (c.needs.length) c.state = 'NEEDS';
    }
    const item = {orderId: row.id, invoiceNumber: row.invoiceNumber || null, supplierId: row.supplierId || null, supplierName: row.supplierName || null, issuerVat: row.issuerVat || null,
      issueDate: row.issueDate || null, invoiceType: row.invoiceType || null, gross: r2(row.lines ? row.gross : row.mydataGross), lines: row.lines, needs: c.needs};
    (c.state === 'READY' ? ready : c.state === 'NEEDS' ? needs : pending).push(item);
  }
  // Κωδικοί χωρίς κάρτα, ανά προμηθευτή (για να τους αντιστοιχίσει ο Claude μία φορά).
  const mappingIds = needs.filter(n => n.needs.some(x => x.code === 'MAPPING')).map(n => n.orderId);
  const unmatched = mappingIds.length ? await db.$queryRaw`
    SELECT su."name" AS "supplierName",l."supplierCode",MIN(l."description") AS "description",COUNT(*)::int AS "times"
    FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id"=l."orderId" LEFT JOIN "Supplier" su ON su."id"=o."supplierId"
    WHERE l."orderId"=ANY(${mappingIds}::text[]) AND l."productId" IS NULL AND l."quantity">0 AND (l."unitCost">0 OR l."grossAmount">0)
    GROUP BY su."name",l."supplierCode" ORDER BY su."name",COUNT(*) DESC LIMIT 300` : [];
  const bySupplier = new Map();
  for (const u of unmatched) {
    const key = u.supplierName || 'Χωρίς προμηθευτή';
    if (!bySupplier.has(key)) bySupplier.set(key, []);
    bySupplier.get(key).push({supplierCode: u.supplierCode || null, description: u.description || '', times: u.times});
  }
  // 26/12/2026: πιστωτικά του myDATA που λείπουν ή ακυρώθηκαν. Αποτυχία εδώ δεν σταματά τα υπόλοιπα.
  let credits = [];
  try {credits = await readMissingCreditNotes(db, {companyId, storeId, days, now});}
  catch (error) {console.error('INVOICE_READINESS_CREDITS_FAILED', storeId, error?.message || error);}
  return {storeId, ready, needs, pending, credits, ...(olderHidden ? {olderHidden} : {}), readyGross: r2(ready.reduce((s, i) => s + i.gross, 0)),
    unmatchedCodes: [...bySupplier].map(([supplierName, codes]) => ({supplierName, codes}))};
}

const ddmm = v => {const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10).split('-').reverse().join('/') : null;};
export function duplicateNeed(dup) {
  if (!dup) return null;
  const when = ddmm(dup.documentDate), amount = Number.isFinite(Number(dup.totalGross)) ? ` (${r2(dup.totalGross).toFixed(2).replace('.', ',')} €)` : '';
  return {code: 'DUPLICATE', text: `Πιθανό διπλό με το ${dup.documentNumber || 'χωρίς αριθμό'}${when ? ` της ${when}` : ''}${amount}: έλεγχος πρωτοτύπων`};
}
export function cardChangeNeed(changes) {
  if (!changes?.length) return null;
  const moved = changes.filter(c => c.previousCard), first = moved[0] || changes[0];
  if (!moved.length) return {code: 'CARD_CHANGE', text: `${changes.length === 1 ? 'Μία γραμμή ίσως πάει' : `${changes.length} γραμμές ίσως πάνε`} σε λάθος κάρτα είδους (π.χ. ${first.name}: ${first.currentCard}${first.kind === 'SIZE_MISMATCH' ? ', άλλο μέγεθος' : `, μήπως ${first.suggestedCard};`})`};
  return {code: 'CARD_CHANGE', text: `${changes.length === 1 ? 'Ένας κωδικός άλλαξε' : `${changes.length} κωδικοί άλλαξαν`} κάρτα είδους (π.χ. ${first.name}: ${first.currentCard} αντί για ${first.previousCard})`};
}
export function cardVatNeed(rows) {
  if (!rows?.length) return null;
  const first = rows[0];
  return {code: 'CARD_VAT', text: `${rows.length === 1 ? 'Ένα είδος έχει' : `${rows.length} είδη έχουν`} άλλον ΦΠΑ στην καρτέλα (π.χ. ${first.currentCard}: τιμολόγιο ${first.invoiceVat}%, καρτέλα ${first.cardVat}%)`};
}

// Οι έλεγχοι της οριστικοποίησης, μόνο ανάγνωση. Ο έλεγχος διπλού τρέχει σε συναλλαγή που ακυρώνεται πάντα
// (όπως το GET /duplicate-check). Αν κάποιος έλεγχος αποτύχει, το τιμολόγιο μένει στα «χρειάζονται κάτι».
async function finalizeBlocks(db, {companyId, storeId, row}) {
  const out = [];
  try {
    if (row.supplierId) {
      const lines = await db.$queryRaw`SELECT l."id",l."productId",l."supplierCode",l."description",p."name" AS "productName"
        FROM "PurchaseOrderLine" l LEFT JOIN "Product" p ON p."id"=l."productId" WHERE l."orderId"=${row.id} LIMIT 500`;
      const need = cardChangeNeed(await readSupplierCardChanges(db, {companyId, supplierId: row.supplierId, orderId: row.id, lines}));
      if (need) out.push(need);
    }
  } catch (error) {console.error('INVOICE_READINESS_CARD_CHECK_FAILED', row.id, error?.message || error);}
  try {
    const need = cardVatNeed(await readInvoiceCardVat(db, {companyId, storeId, order: row, lines: await readCardVatLines(db, {companyId, storeId, orderId: row.id})}));
    if (need) out.push(need);
  } catch (error) {console.error('INVOICE_READINESS_CARD_VAT_FAILED', row.id, error?.message || error);}
  if (row.sourceDocumentId && typeof db.$transaction === 'function') {
    let dup = null, other = null, failed = false;
    try {
      await db.$transaction(async tx => {
        try {await assertInvoiceStockAvailable(tx, {companyId, storeId, sourceDocumentId: row.sourceDocumentId, orderId: row.id, allowReopenedOrder: true});}
        catch (error) {if (error?.duplicateOf) dup = error.duplicateOf; else if (error?.status === 409 || error?.code) other = error.message; else throw error;}
        throw ROLLBACK;
      }, {timeout: 15000});
    } catch (error) {if (error !== ROLLBACK) {failed = true; console.error('INVOICE_READINESS_DUPLICATE_CHECK_FAILED', row.id, error?.message || error);}}
    if (dup) out.push(duplicateNeed(dup));
    else if (other) out.push({code: 'BLOCKED', text: String(other).slice(0, 300)});
    else if (failed) out.push({code: 'BLOCKED', text: 'Ο έλεγχος διπλοεγγραφής δεν ολοκληρώθηκε· θα ξαναγίνει στο επόμενο μήνυμα'});
  }
  return out;
}

export function readinessFingerprint(r) {
  const parts = [...r.ready.map(i => `R:${i.orderId}`), ...r.needs.map(i => `N:${i.orderId}:${i.needs.map(n => n.code).join(',')}`), ...(r.credits || []).map(c => `C:${c.code}:${c.mark || c.invoiceNumber}`)].sort();
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32);
}

const eur = n => Number(n).toLocaleString('el-GR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' €';
const clean = v => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
const doc = i => `${clean(i.supplierName || (i.issuerVat ? 'ΑΦΜ ' + i.issuerVat : 'Χωρίς προμηθευτή'))} ${clean(i.invoiceNumber || '')}${ddmm(i.issueDate) ? ' της ' + ddmm(i.issueDate) : ''} (${eur(i.gross)})`;
export function readinessEmail({storeName, date, r}) {
  const subject = `${clean(storeName)} · Τιμολόγια ${date} · ${r.ready.length} έτοιμα · ${r.needs.length} χρειάζονται κάτι`.slice(0, 250);
  const groups = new Map();
  for (const i of r.needs) for (const n of i.needs) {if (!groups.has(n.code)) groups.set(n.code, []); groups.get(n.code).push({i, n});}
  const titles = {ORIGINAL: 'Φωτογραφία ή PDF', SUPPLIER: 'Προμηθευτής που λείπει', MAPPING: 'Γραμμές χωρίς αντιστοίχιση είδους', PACK: 'Τεμάχια ανά κιβώτιο', TOTAL: 'Διαφορά συνόλου με το myDATA',
    DUPLICATE: 'Πιθανό διπλό τιμολόγιο', CARD_CHANGE: 'Έλεγχος κάρτας είδους', CARD_VAT: 'Άλλος ΦΠΑ στην καρτέλα από το τιμολόγιο', BLOCKED: 'Δεν περνά την οριστικοποίηση'};
  const out = [`Τιμολόγια αγορών — ${clean(storeName)}, ${date}`, ''];
  out.push(r.ready.length ? `✅ ${r.ready.length} έτοιμα για τιμολόγηση (${eur(r.readyGross)}):` : '✅ Κανένα έτοιμο για τιμολόγηση αυτή τη στιγμή.');
  for (const i of r.ready.slice(0, 30)) out.push(`   - ${doc(i)}`);
  if (r.ready.length > 30) out.push(`   … και ${r.ready.length - 30} ακόμα.`);
  for (const code of ['DUPLICATE', 'CARD_CHANGE', 'CARD_VAT', 'BLOCKED', 'ORIGINAL', 'SUPPLIER', 'MAPPING', 'PACK', 'TOTAL']) {
    const g = groups.get(code); if (!g) continue;
    out.push('', `• ${titles[code]} (${g.length}):`);
    for (const {i, n} of g.slice(0, 25)) out.push(`   - ${doc(i)}${['MAPPING', 'PACK', 'TOTAL', 'DUPLICATE', 'CARD_CHANGE', 'CARD_VAT', 'BLOCKED'].includes(code) ? ' — ' + clean(n.text) : ''}`);
    if (g.length > 25) out.push(`   … και ${g.length - 25} ακόμα.`);
  }
  if (r.credits?.length) {
    out.push('', `• Πιστωτικά του myDATA που δεν μετρούν στο πρόγραμμα (${r.credits.length} · ${eur(r.credits.reduce((s, c) => s + c.gross, 0))}):`);
    for (const c of r.credits.slice(0, 25)) out.push(`   - ${doc(c)} — ${c.code === 'CANCELLED' ? 'ακυρωμένο στο πρόγραμμα' : 'δεν έχει καταχωρηθεί'}`);
    if (r.credits.length > 25) out.push(`   … και ${r.credits.length - 25} ακόμα.`);
  }
  if (r.unmatchedCodes.length) {
    out.push('', 'Κωδικοί προμηθευτών χωρίς κάρτα είδους (μία αντιστοίχιση και τα επόμενα τιμολόγια έρχονται έτοιμα):');
    for (const s of r.unmatchedCodes.slice(0, 15)) {
      out.push(`   ${clean(s.supplierName)}:`);
      for (const c of s.codes.slice(0, 8)) out.push(`     - ${clean(c.supplierCode || '—')} ${clean(c.description)}${c.times > 1 ? ` (×${c.times})` : ''}`);
      if (s.codes.length > 8) out.push(`     … και ${s.codes.length - 8} ακόμα.`);
    }
  }
  if (r.olderHidden) out.push('', `Υπάρχουν και ${r.olderHidden} παλιότερα πρόχειρα που δεν φαίνονται εδώ.`);
  if (r.pending.length) out.push('', `⏳ ${r.pending.length} ακόμα συμπληρώνονται αυτόματα.`);
  out.push('', 'Πείτε στον Claude: «Τιμολόγησε τα έτοιμα τιμολόγια του ' + clean(storeName) + '» ή «Βοήθησέ με με όσα χρειάζονται κάτι».',
    'Θα δείτε προεπισκόπηση· τίποτα δεν τιμολογείται και δεν μπαίνει στην αποθήκη χωρίς το δικό σας «ναι».');
  return {subject, text: out.join('\n')};
}

const athensParts = d => Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false})
  .formatToParts(d).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
export const READINESS_SLOTS = [8 * 60, 16 * 60];
export function currentSlot(now) {
  const p = athensParts(now), minutes = Number(p.hour) * 60 + Number(p.minute);
  const slot = [...READINESS_SLOTS].reverse().find(s => minutes >= s);
  return slot === undefined ? null : {key: `${p.year}-${p.month}-${p.day}@${String(slot / 60).padStart(2, '0')}`, date: `${p.day}/${p.month}/${p.year}`};
}

export async function runInvoiceReadinessDigest(db, {store, send, now = new Date()}) {
  const slot = currentSlot(now);
  if (!slot) return {skipped: 'BEFORE_FIRST_SLOT'};
  const [done] = await db.$queryRaw`SELECT 1 AS x FROM "StoreOperatorAudit" WHERE "storeId"=${store.id} AND "eventType"=${INVOICE_READINESS_DIGEST}
    AND "details"->>'slot'=${slot.key} LIMIT 1`;
  if (done) return {skipped: 'ALREADY_DONE'};
  const r = await invoiceReadiness(db, {companyId: store.companyId, storeId: store.id, now});
  const fingerprint = readinessFingerprint(r);
  const [last] = await db.$queryRaw`SELECT "details"->>'fingerprint' AS "fingerprint" FROM "StoreOperatorAudit" WHERE "storeId"=${store.id}
    AND "eventType"=${INVOICE_READINESS_DIGEST} AND "details"->>'emailStatus' IN ('ACCEPTED','UNKNOWN','ATTEMPTING') ORDER BY "createdAt" DESC LIMIT 1`;
  const nothing = !r.ready.length && !r.needs.length && !r.credits?.length;
  const unchanged = last?.fingerprint === fingerprint;
  const recipients = nothing || unchanged ? [] : (await automationRecipients(db, {companyId: store.companyId, storeId: store.id}));
  const status = nothing ? 'NOTHING' : unchanged ? 'UNCHANGED' : recipients.length ? 'ATTEMPTING' : 'RECIPIENT_UNAVAILABLE';
  const id = randomUUID();
  await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${id},${store.companyId},${store.id},NULL,'SYSTEM_INVOICE_READINESS',${INVOICE_READINESS_DIGEST},${JSON.stringify({slot: slot.key, fingerprint,
      ready: r.ready.length, needs: r.needs.length, pending: r.pending.length, credits: r.credits?.length || 0, readyGross: r.readyGross, emailStatus: status})}::jsonb)`;
  if (status !== 'ATTEMPTING') return {sent: 0, status};
  const mail = readinessEmail({storeName: store.name, date: slot.date, r});
  let accepted = 0;
  for (const to of recipients) {
    try {const x = await send({companyId: store.companyId, storeId: store.id, to, ...mail}); if (x?.accepted?.length) accepted++;} catch {/* ασαφές: δεν ξαναστέλνεται */}
  }
  await db.$executeRaw`UPDATE "StoreOperatorAudit" SET "details"="details"||jsonb_build_object('emailStatus',${accepted === recipients.length ? 'ACCEPTED' : 'UNKNOWN'}::text,'recipients',${recipients.length}::int)
    WHERE "id"=${id}`;
  return {sent: accepted, status: 'SENT'};
}

export function createInvoiceReadinessScheduler({db, work, send, moduleGate, intervalMs = 10 * 60_000, now = () => new Date()}) {
  let timer = null, inflight = false;
  work.onStop(() => clearInterval(timer));
  async function sweep() {
    if (inflight || work.stopping || !currentSlot(now())) return;
    inflight = true;
    try {
      const stores = await db.$queryRaw`SELECT s."id",s."name",s."companyId" FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" AND c."active"
        WHERE s."active" ORDER BY s."id" LIMIT 2000`;
      const on = await moduleGate.enabled(stores.map(s => s.id));
      for (const store of stores) {
        if (work.stopping) break;
        if (!on.has(store.id)) continue;
        try {await runInvoiceReadinessDigest(db, {store, send, now: now()});} catch (error) {console.error('INVOICE_READINESS_STORE_FAILED', store.id, error?.message || error);}
      }
    } finally {inflight = false;}
  }
  return {sweep, start() {
    if (timer || work.stopping) return;
    timer = setInterval(() => {if (!work.stopping && !inflight) work.track(sweep()).catch(() => console.error('INVOICE_READINESS_SWEEP_FAILED'));}, intervalMs);
    timer.unref?.();
  }};
}
