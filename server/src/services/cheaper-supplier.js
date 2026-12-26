// 23/12/2026 — «Φθηνότερος προμηθευτής» (τρίτος αυτοματισμός Claude, απόφαση ιδιοκτήτη MyWorkStation).
// Από την υπάρχουσα, ελεγμένη σύγκριση προμηθευτών (readSupplierComparison: κοινή μονάδα, συσκευασίες,
// διορθώσεις) βρίσκει είδη που το κατάστημα αγοράζει ακριβότερα από ό,τι τα έχει πάρει από άλλον προμηθευτή
// (ή από τον ίδιο παλιότερα) και υπολογίζει την ετήσια διαφορά με τις πωλήσεις 90 ημερών × 4.
// Κάθε Δευτέρα 09:00 Ελλάδας στέλνει ΜΟΝΟ νέα ευρήματα στον ιδιοκτήτη/υπεύθυνους των καταστημάτων με ενεργό
// «Σύνδεση με Claude». Ο Claude μπορεί να γράψει κείμενο προς τον προμηθευτή, που το στέλνει ο ίδιος ο ιδιοκτήτης.
// Δεν αλλάζει τίποτα· χωρίς AI, χωρίς σχήμα (StoreOperatorAudit CHEAPER_SUPPLIER_DIGEST).
import {randomUUID} from 'node:crypto';
import {automationRecipients} from './automation-recipients.js';
import {readSupplierComparison} from './supplier-comparison-report.js';
import {isOfferLine} from '../../../shared/invoice-card-mismatch.mjs';

export const CHEAPER_SUPPLIER_DIGEST = 'CHEAPER_SUPPLIER_DIGEST';
export const MIN_ANNUAL_SAVING = 10;       // € τον χρόνο ανά είδος
// 24/12/2026: πάνω από 30% φθηνότερα = σχεδόν πάντα λάθος συσκευασίας/αντιστοίχισης (Διαδόχου: HEINEKEN −45%, KARELIA −52%).
const MIN_DIFF_RATIO = 0.02, MAX_DIFF_RATIO = 0.3, RECENT_DAYS = 180;
const r2 = n => Math.round((Number(n) || 0) * 100) / 100, r4 = n => Math.round((Number(n) || 0) * 10000) / 10000;

// rows: γραμμές της σύγκρισης (ένα ανά είδος+προμηθευτή). units90: Map productId → τεμάχια 90 ημερών.
export function findCheaper(rows, units90, {now = new Date()} = {}) {
  const recent = new Date(now.getTime() - RECENT_DAYS * 86_400_000);
  const byProduct = new Map();
  for (const r of rows) {
    if (!(Number(r.lastCost) > 0) || !r.lastPurchaseAt) continue;
    if (!byProduct.has(r.productId)) byProduct.set(r.productId, []);
    byProduct.get(r.productId).push(r);
  }
  const out = [];
  for (const [productId, list] of byProduct) {
    const current = [...list].sort((a, b) => new Date(b.lastPurchaseAt) - new Date(a.lastPurchaseAt))[0];
    if (new Date(current.lastPurchaseAt) < recent) continue;
    const others = list.filter(r => r.supplierId !== current.supplierId && new Date(r.lastPurchaseAt) >= recent);
    const cheapest = others.reduce((m, r) => !m || Number(r.lastCost) < Number(m.lastCost) ? r : m, null);
    const annualUnits = Math.max(0, Number(units90.get(productId)) || 0) * 4;
    const candidates = [];
    if (cheapest) candidates.push({kind: 'OTHER_SUPPLIER', cost: Number(cheapest.lastCost), supplierName: cheapest.supplierName, supplierId: cheapest.supplierId,
      at: cheapest.lastPurchaseAt, documentNumber: cheapest.lastDocumentNumber, documentId: cheapest.lastDocumentId || null});
    if (Number(current.bestCost) > 0 && Number(current.bestCost) < Number(current.lastCost)) candidates.push({kind: 'SAME_SUPPLIER_BEFORE', cost: Number(current.bestCost),
      supplierName: current.supplierName, supplierId: current.supplierId, at: current.bestPurchaseAt, documentNumber: current.bestDocumentNumber, documentId: current.bestDocumentId || null});
    const best = candidates.sort((a, b) => a.cost - b.cost)[0];
    if (!best) continue;
    const diff = Number(current.lastCost) - best.cost, ratio = diff / Number(current.lastCost);
    // Πολύ μεγάλη διαφορά (> 30%) = πιθανό λάθος συσκευασίας· δεν προτείνεται ως εξοικονόμηση.
    if (!(ratio >= MIN_DIFF_RATIO) || ratio > MAX_DIFF_RATIO) continue;
    const annualSaving = r2(diff * annualUnits);
    if (annualSaving < MIN_ANNUAL_SAVING) continue;
    out.push({productId, productName: current.productName, sku: current.sku || null, unitLabel: current.unitLabel,
      currentSupplier: current.supplierName, currentSupplierId: current.supplierId, currentCost: r4(current.lastCost), currentAt: current.lastPurchaseAt,
      currentDocumentNumber: current.lastDocumentNumber, cheaper: {...best, cost: r4(best.cost)}, diffPerUnit: r4(diff), diffPercent: r2(ratio * 100),
      annualUnits: r2(annualUnits), annualSaving, key: `${productId}:${current.supplierId}:${r4(current.lastCost)}:${best.supplierId}:${r4(best.cost)}`});
  }
  return out.sort((a, b) => b.annualSaving - a.annualSaving);
}

// 26/12/2026: η φθηνή αγορά ήταν προσφορά (3+1, 4+2, δώρο)· δεν είναι μόνιμη διαφορά και δεν μετρά στο ετήσιο σύνολο.
export function splitOffers(items, lines) {
  const offers = new Set(lines.filter(l => isOfferLine(l.description)).map(l => `${l.documentId}|${l.productId}`));
  const isOffer = i => offers.has(`${i.cheaper.documentId}|${i.productId}`);
  return {items: items.filter(i => !isOffer(i)), offers: items.filter(isOffer).map(({annualSaving, ...i}) => ({...i, offer: true}))};
}

export async function computeCheaperSuppliers(db, {companyId, storeId, now = new Date()}) {
  const all = await readSupplierComparison(db, {companyId, storeId});
  // 25/12/2026: τσιγάρα, κάρτες, εισιτήρια (ΦΠΑ 0) έχουν καθορισμένη τιμή· παλιότερο φθηνότερο κόστος δεν είναι ευκαιρία
  // (π.χ. MURATTI πριν από αύξηση φόρου). Ίδιος κανόνας με τον Φύλακα κέρδους.
  const allIds = [...new Set(all.map(r => r.productId))];
  const priced = allIds.length ? new Set((await db.$queryRaw`SELECT p."id" FROM "Product" p WHERE p."companyId"=${companyId}
      AND p."id"=ANY(${allIds}::text[]) AND COALESCE(p."vatRate",0)>0`).map(p => p.id)) : new Set();
  const rows = all.filter(r => priced.has(r.productId));
  const ids = [...new Set(rows.map(r => r.productId))];
  const units = ids.length ? await db.$queryRaw`SELECT l."productId",SUM(l."quantity") AS "units" FROM "SaleLine" l JOIN "Sale" s ON s."id"=l."saleId"
      WHERE s."storeId"=${storeId} AND s."companyId"=${companyId} AND s."status"='COMPLETED' AND s."reversalKind" IS NULL
        AND s."occurredAt">=${new Date(now.getTime() - 90 * 86_400_000)} AND l."productId"=ANY(${ids}::text[]) GROUP BY l."productId"` : [];
  const found = findCheaper(rows, new Map(units.map(u => [u.productId, Number(u.units)])), {now});
  const documentIds = [...new Set(found.map(i => i.cheaper.documentId).filter(Boolean))];
  const lines = documentIds.length ? await db.$queryRaw`
    SELECT l."purchaseDocumentId" AS "documentId",l."productId",l."description" FROM "PurchaseDocumentLine" l WHERE l."purchaseDocumentId"=ANY(${documentIds}::text[])
    UNION ALL SELECT o."orderId",o."productId",o."description" FROM "PurchaseOrderLine" o WHERE o."orderId"=ANY(${documentIds}::text[])` : [];
  const {items, offers} = splitOffers(found, lines);
  return {storeId, items, offers, totalAnnualSaving: r2(items.reduce((s, i) => s + i.annualSaving, 0)),
    note: 'Κόστος ανά κοινή μονάδα από την ελεγμένη σύγκριση προμηθευτών (καθαρή αξία, μετά από εκπτώσεις)· ετήσια διαφορά = διαφορά × πωλήσεις 90 ημερών × 4. Δεν περιλαμβάνει όρους πληρωμής, μεταφορικά ή ελάχιστη παραγγελία. offers = φθηνότερη αγορά που ήταν προσφορά (3+1, 4+2, δώρο)· δεν μετρά στο σύνολο.'};
}

const eur = n => Number(n).toLocaleString('el-GR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' €';
const clean = v => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
const day = d => d ? new Intl.DateTimeFormat('el-GR', {timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', year: 'numeric'}).format(new Date(d)) : '';
export function cheaperSupplierEmail({storeName, date, items, total}) {
  const subject = `${clean(storeName)} · Φθηνότερος προμηθευτής ${date} · ${items.length} είδη · έως ${eur(total)}/χρόνο`.slice(0, 250);
  const lines = items.slice(0, 30).map((i, n) => [
    `${n + 1}. ${clean(i.productName)}: πληρώνετε ${i.currentCost.toFixed(4)} €/${i.unitLabel} στον ${clean(i.currentSupplier)} (${day(i.currentAt)})`,
    i.cheaper.kind === 'OTHER_SUPPLIER'
      ? `   Ο ${clean(i.cheaper.supplierName)} σας το έδωσε ${i.cheaper.cost.toFixed(4)} € (${day(i.cheaper.at)}) · −${i.diffPercent}%`
      : `   Ο ίδιος σας το έδινε ${i.cheaper.cost.toFixed(4)} € (${day(i.cheaper.at)}) · −${i.diffPercent}%`,
    `   Διαφορά ~${eur(i.annualSaving)}/χρόνο (${i.annualUnits} ${i.unitLabel}/χρόνο με τις πωλήσεις σας)`].join('\n'));
  const text = [`Φθηνότερος προμηθευτής — ${clean(storeName)}, ${date}`, '',
    `Βρήκαμε είδη που αγοράζετε ακριβότερα από ό,τι τα έχετε ήδη πάρει. Σύνολο έως ${eur(total)} τον χρόνο.`, '', ...lines,
    ...(items.length > 30 ? [`… και ${items.length - 30} ακόμα.`] : []), '',
    'Πείτε στον Claude: «Γράψε μήνυμα στον προμηθευτή για καλύτερη τιμή» ή «Δείξε μου τον φθηνότερο προμηθευτή για το ' + clean(storeName) + '».',
    'Οι τιμές είναι από τα τιμολόγιά σας· δεν περιλαμβάνουν όρους πληρωμής, μεταφορικά ή ελάχιστη παραγγελία.'].join('\n');
  return {subject, text};
}

const athensParts = d => Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Athens', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false})
  .formatToParts(d).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));

export async function runCheaperSupplierDigest(db, {store, send, now = new Date()}) {
  const p = athensParts(now), dayKey = `${p.year}-${p.month}-${p.day}`, date = `${p.day}/${p.month}/${p.year}`;
  const [done] = await db.$queryRaw`SELECT 1 AS x FROM "StoreOperatorAudit" WHERE "storeId"=${store.id} AND "eventType"=${CHEAPER_SUPPLIER_DIGEST} AND "details"->>'day'=${dayKey} LIMIT 1`;
  if (done) return {skipped: 'ALREADY_DONE'};
  const seenRows = await db.$queryRaw`SELECT DISTINCT jsonb_array_elements_text("details"->'keys') AS k FROM "StoreOperatorAudit"
    WHERE "storeId"=${store.id} AND "eventType"=${CHEAPER_SUPPLIER_DIGEST} AND "createdAt">=${new Date(now.getTime() - 120 * 86_400_000)}`;
  const seen = new Set(seenRows.map(r => r.k));
  const {items} = await computeCheaperSuppliers(db, {companyId: store.companyId, storeId: store.id, now});
  const fresh = items.filter(i => !seen.has(i.key)), total = r2(fresh.reduce((s, i) => s + i.annualSaving, 0));
  const recipients = fresh.length ? (await automationRecipients(db, {companyId: store.companyId, storeId: store.id})) : [];
  const status = !fresh.length ? 'NOTHING_NEW' : recipients.length ? 'ATTEMPTING' : 'RECIPIENT_UNAVAILABLE';
  const id = randomUUID();
  await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${id},${store.companyId},${store.id},NULL,'SYSTEM_CHEAPER_SUPPLIER',${CHEAPER_SUPPLIER_DIGEST},${JSON.stringify({day: dayKey, items: fresh.length,
      totalAnnualSaving: total, keys: fresh.map(i => i.key), emailStatus: status})}::jsonb)`;
  if (status !== 'ATTEMPTING') return {sent: 0, status};
  const mail = cheaperSupplierEmail({storeName: store.name, date, items: fresh, total});
  let accepted = 0;
  for (const to of recipients) {
    try {const x = await send({companyId: store.companyId, storeId: store.id, to, ...mail}); if (x?.accepted?.length) accepted++;} catch {/* ασαφές */}
  }
  await db.$executeRaw`UPDATE "StoreOperatorAudit" SET "details"="details"||jsonb_build_object('emailStatus',${accepted === recipients.length ? 'ACCEPTED' : 'UNKNOWN'}::text,'recipients',${recipients.length}::int)
    WHERE "id"=${id}`;
  return {sent: accepted, status: 'SENT'};
}

// Κάθε Δευτέρα από τις 09:00 Ελλάδας.
export function createCheaperSupplierScheduler({db, work, send, moduleGate, intervalMs = 15 * 60_000, now = () => new Date()}) {
  let timer = null, inflight = false;
  work.onStop(() => clearInterval(timer));
  async function sweep() {
    const p = athensParts(now());
    if (inflight || work.stopping || p.weekday !== 'Mon' || Number(p.hour) < 9) return;
    inflight = true;
    try {
      const stores = await db.$queryRaw`SELECT s."id",s."name",s."companyId" FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" AND c."active"
        WHERE s."active" ORDER BY s."id" LIMIT 2000`;
      const on = await moduleGate.enabled(stores.map(s => s.id));
      for (const store of stores) {
        if (work.stopping) break;
        if (!on.has(store.id)) continue;
        try {await runCheaperSupplierDigest(db, {store, send, now: now()});} catch (error) {console.error('CHEAPER_SUPPLIER_STORE_FAILED', store.id, error?.message || error);}
      }
    } finally {inflight = false;}
  }
  return {sweep, start() {
    if (timer || work.stopping) return;
    timer = setInterval(() => {if (!work.stopping && !inflight) work.track(sweep()).catch(() => console.error('CHEAPER_SUPPLIER_SWEEP_FAILED'));}, intervalMs);
    timer.unref?.();
  }};
}
