// 23/12/2026 — «Φύλακας κέρδους» (απόφαση ιδιοκτήτη MyWorkStation, πρώτος από τους αυτοματισμούς Claude).
// Όταν ένα τιμολόγιο ανεβάζει την τελική τιμή αγοράς ενός είδους (υπάρχον συμβάν PURCHASE_COST_INCREASED),
// υπολογίζει: περιθώριο πριν/μετά, πόσο χάνει το κατάστημα τον μήνα με την τρέχουσα λιανική (πωλήσεις 30 ημερών)
// και ποια λιανική κρατά το προηγούμενο περιθώριο. Μία φορά τη μέρα (08:30 Ελλάδας) στέλνει ΜΟΝΟ τα νέα
// ευρήματα στον ιδιοκτήτη/υπεύθυνους των καταστημάτων με ενεργό module «Σύνδεση με Claude».
// Δεν αλλάζει τιμές: η εφαρμογή γίνεται από τον ιδιοκτήτη μέσω Claude (mws_prepare_product_update → ναι),
// και οι ετικέτες ραφιού ακολουθούν από τον υπάρχοντα μηχανισμό εκκρεμών ετικετών.
// Υπολογισμός χωρίς AI (κανένα κόστος ανά χρήση). Καμία αλλαγή σχήματος (StoreOperatorAudit PROFIT_GUARD_DIGEST).
import {randomUUID} from 'node:crypto';
import {automationRecipients} from './automation-recipients.js';

export const PROFIT_GUARD_DIGEST = 'PROFIT_GUARD_DIGEST';
export const PROFIT_GUARD_MIN_MONTHLY_LOSS = 1;     // € ανά μήνα ανά είδος
export const PROFIT_GUARD_MIN_MARGIN_DROP = 0.01;   // 1 ποσοστιαία μονάδα
export const PROFIT_GUARD_SUSPECT_RATIO = 1.5;     // πάνω από +50%: πιθανό λάθος συσκευασίας, όχι απώλεια
// 26/12/2026 (Διαδόχου): παλιά δώρα/συμβολικές γραμμές (0,01–0,02 € για όλη τη γραμμή) είχαν αφήσει κόστος καρτέλας σχεδόν 0.
// Η επόμενη κανονική αγορά (π.χ. AGRINO 0,0067 → 0,65 €) δεν είναι αύξηση τιμής· δεν υπήρχε πραγματικό προηγούμενο κόστος.
// Το πραγματικό λάθος συσκευασίας (π.χ. 0,41 → 9,90 €) έχει κανονικό προηγούμενο κόστος και μένει στα «ύποπτα».
export const PROFIT_GUARD_MIN_PREVIOUS_COST = 0.02;  // € ανά τεμάχιο
const r2 = n => Math.round(n * 100) / 100;
const r4 = n => Math.round(n * 10000) / 10000;

// Λιανική με ΦΠΑ που κρατά το προηγούμενο περιθώριο, στρογγυλοποίηση προς τα πάνω στα 5 λεπτά.
export function suggestRetail({newCost, oldMargin, vatRate}) {
  if (!(newCost > 0) || !(oldMargin < 1) || !Number.isFinite(oldMargin)) return null;
  const net = newCost / (1 - Math.max(oldMargin, 0));
  const gross = net * (1 + (Number(vatRate) || 0) / 100);
  return Math.ceil(r4(gross) * 20 - 1e-9) / 20;
}

// targetMargin: το περιθώριο πριν την αύξηση όπως καταγράφηκε στην πρώτη ειδοποίηση (στιγμιότυπο)· έτσι, αν ο
// ιδιοκτήτης ανέβασε ήδη τη λιανική, το είδος φαίνεται «ήδη αυξημένο» αντί να προτείνεται νέα αύξηση.
export function evaluateProfitItem({previousCost, newCost, retail, vatRate, units30, targetMargin}) {
  const vat = Number(vatRate) || 0, price = Number(retail) || 0;
  if (!(price > 0) || !(newCost > previousCost) || !(previousCost > 0)) return null;
  const retailNet = price / (1 + vat / 100);
  const oldMargin = Number.isFinite(targetMargin) ? targetMargin : (retailNet - previousCost) / retailNet, newMargin = (retailNet - newCost) / retailNet;
  const units = Math.max(0, Number(units30) || 0);
  const monthlyLoss = r2((newCost - previousCost) * units);
  const suggested = suggestRetail({newCost, oldMargin, vatRate: vat});
  const alreadyRaised = suggested !== null && price + 1e-9 >= suggested;
  const significant = monthlyLoss >= PROFIT_GUARD_MIN_MONTHLY_LOSS || oldMargin - newMargin >= PROFIT_GUARD_MIN_MARGIN_DROP;
  return {retail: r2(price), vatRate: vat, previousCost: r4(previousCost), newCost: r4(newCost),
    oldMarginPercent: r2(oldMargin * 100), newMarginPercent: r2(newMargin * 100), units30: r2(units), monthlyLoss,
    suggestedRetail: suggested, belowCost: newMargin < 0, alreadyRaised, significant};
}

// Ευρήματα ενός καταστήματος από τις αυξήσεις κόστους των τελευταίων `days` ημερών.
export async function computeProfitGuard(db, {companyId, storeId, days = 14, now = new Date(), includeAll = false}) {
  const since = new Date(now.getTime() - days * 86_400_000), sales = new Date(now.getTime() - 30 * 86_400_000);
  const rows = await db.$queryRaw`
    WITH e AS (
      SELECT a."id",a."createdAt",a."details"->>'productId' AS "productId",(a."details"->>'previousCost')::numeric AS "previousCost",
        (a."details"->>'newCost')::numeric AS "newCost",a."details"->>'supplierName' AS "supplierName",a."details"->>'productName' AS "productName"
      FROM "StoreOperatorAudit" a
      WHERE a."companyId"=${companyId} AND a."storeId"=${storeId} AND a."eventType"='PURCHASE_COST_INCREASED' AND a."createdAt">=${since}
        AND jsonb_typeof(a."details"->'previousCost')='number' AND jsonb_typeof(a."details"->'newCost')='number'
        AND a."details"->>'productId' IS NOT NULL
        AND (a."details"->>'previousCost')::numeric >= ${PROFIT_GUARD_MIN_PREVIOUS_COST}
    ), g AS (
      SELECT "productId",(array_agg("previousCost" ORDER BY "createdAt","id"))[1] AS "previousCost",
        (array_agg("newCost" ORDER BY "createdAt" DESC,"id" DESC))[1] AS "newCost",
        (array_agg("supplierName" ORDER BY "createdAt" DESC,"id" DESC))[1] AS "supplierName",
        (array_agg("productName" ORDER BY "createdAt" DESC,"id" DESC))[1] AS "productName",
        MAX("createdAt") AS "lastAt",array_agg("id"::text) AS "eventIds"
      FROM e GROUP BY "productId"
    )
    SELECT g.*,p."name",p."sku",p."vatRate",COALESCE(sp."salePrice",p."salePrice") AS "retail",
      COALESCE(sp."costPriceOverride",p."costPrice") AS "currentCost",
      COALESCE((SELECT SUM(l."quantity") FROM "SaleLine" l JOIN "Sale" s ON s."id"=l."saleId"
        WHERE l."productId"=g."productId" AND s."storeId"=${storeId} AND s."companyId"=${companyId}
          AND s."status"='COMPLETED' AND s."reversalKind" IS NULL AND s."occurredAt">=${sales}),0) AS "units30"
    FROM g JOIN "Product" p ON p."id"=g."productId" AND p."companyId"=${companyId} AND p."active"
    LEFT JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId}
    -- Τσιγάρα, κάρτες, εισιτήρια (ΦΠΑ 0) έχουν καθορισμένη λιανική και δεν παίρνουν πρόταση τιμής.
    -- Όχι με βάση την κατηγορία: τα είδη καπνιστού με ΦΠΑ 24% έχουν ελεύθερη τιμή.
    WHERE COALESCE(sp."active",TRUE) AND COALESCE(p."vatRate",0)>0
    ORDER BY g."lastAt" DESC LIMIT 500`;
  const snaps = rows.length ? await db.$queryRaw`
    SELECT DISTINCT ON (x->>'productId') x->>'productId' AS "productId",(x->>'oldMargin')::numeric AS "oldMargin"
    FROM "StoreOperatorAudit" a, jsonb_array_elements(COALESCE(a."details"->'snapshot','[]'::jsonb)) x
    WHERE a."companyId"=${companyId} AND a."storeId"=${storeId} AND a."eventType"=${PROFIT_GUARD_DIGEST} AND a."createdAt">=${since}
    ORDER BY x->>'productId',a."createdAt" ASC` : [];
  const target = new Map(snaps.map(r => [r.productId, Number(r.oldMargin)]));
  const items = [];
  const suspects = [];
  for (const row of rows) {
    // Το ΤΡΕΧΟΝ κόστος της καρτέλας αποφασίζει (ένα λάθος τιμολόγιο που διορθώθηκε δεν μετρά).
    const current = Number(row.currentCost) > 0 ? Number(row.currentCost) : Number(row.newCost);
    if (!(current > Number(row.previousCost))) continue;
    if (current > Number(row.previousCost) * PROFIT_GUARD_SUSPECT_RATIO) {
      suspects.push({productId: row.productId, name: row.name || row.productName, supplierName: row.supplierName || null,
        previousCost: r4(Number(row.previousCost)), newCost: r4(current), eventIds: row.eventIds,
        reason: 'Πολύ μεγάλη αύξηση: πιθανό λάθος συσκευασίας/μονάδας στο τιμολόγιο. Ελέγξτε την καρτέλα και το τιμολόγιο.'});
      continue;
    }
    const v = evaluateProfitItem({previousCost: Number(row.previousCost), newCost: current, retail: Number(row.retail),
      vatRate: Number(row.vatRate), units30: Number(row.units30), targetMargin: target.get(row.productId)});
    if (!v || (!includeAll && (!v.significant || v.alreadyRaised))) continue;
    items.push({productId: row.productId, name: row.name || row.productName, sku: row.sku || null, supplierName: row.supplierName || null,
      lastIncreaseAt: row.lastAt, eventIds: row.eventIds, ...v});
  }
  items.sort((a, b) => b.monthlyLoss - a.monthlyLoss || (b.oldMarginPercent - b.newMarginPercent) - (a.oldMarginPercent - a.newMarginPercent));
  return {storeId, days, items, suspects, totalMonthlyLoss: r2(items.reduce((s, i) => s + i.monthlyLoss, 0)),
    note: 'Κόστος ανά μονάδα χωρίς ΦΠΑ από τα τιμολόγια· λιανική με ΦΠΑ· απώλεια = αύξηση κόστους × τεμάχια που πουλήθηκαν τις τελευταίες 30 ημέρες.'};
}

const eur = n => Number(n).toLocaleString('el-GR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' €';
const clean = v => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
export function profitGuardEmail({storeName, items, suspects = [], totalMonthlyLoss, date}) {
  const subject = (`${clean(storeName)} · Φύλακας κέρδους ${date} · ${items.length} είδη · ${eur(totalMonthlyLoss)}/μήνα` + (suspects.length ? ` · ${suspects.length} για έλεγχο` : '')).slice(0, 250);
  const lines = items.slice(0, 40).map((i, n) => [
    `${n + 1}. ${clean(i.name)}${i.supplierName ? ` (${clean(i.supplierName)})` : ''}`,
    `   Κόστος ${i.previousCost.toFixed(4)} → ${i.newCost.toFixed(4)} € · Λιανική ${eur(i.retail)} · Περιθώριο ${i.oldMarginPercent}% → ${i.newMarginPercent}%${i.belowCost ? ' · ΠΟΥΛΙΕΤΑΙ ΚΑΤΩ ΑΠΟ ΤΟ ΚΟΣΤΟΣ' : ''}`,
    `   Απώλεια ~${eur(i.monthlyLoss)}/μήνα (${i.units30} τεμ. σε 30 ημέρες) · Προτεινόμενη λιανική ${i.suggestedRetail === null ? '—' : eur(i.suggestedRetail)}`,
  ].join('\n'));
  const text = [`Φύλακας κέρδους — ${clean(storeName)}, ${date}`, '',
    ...(items.length ? [`Νέες αυξήσεις τιμών αγοράς που μειώνουν το κέρδος σας. Αν δεν αλλάξει η λιανική, χάνετε περίπου ${eur(totalMonthlyLoss)} τον μήνα.`, ''] : []),
    ...lines, ...(items.length > 40 ? [`… και ${items.length - 40} ακόμα είδη.`] : []), '',
    ...(suspects.length ? ['Για έλεγχο (δεν μετρούν στην απώλεια) — πολύ μεγάλη αύξηση, πιθανό λάθος συσκευασίας στο τιμολόγιο:',
      ...suspects.slice(0, 20).map(i => `- ${clean(i.name)}${i.supplierName ? ` (${clean(i.supplierName)})` : ''}: ${i.previousCost.toFixed(4)} → ${i.newCost.toFixed(4)} €`), ''] : []),
    'Για να εφαρμόσετε τις προτεινόμενες τιμές, πείτε στον Claude: «Εφάρμοσε τις τιμές του Φύλακα κέρδους για το ' + clean(storeName) + '».',
    'Θα δείτε προεπισκόπηση και τίποτα δεν αλλάζει χωρίς το δικό σας «ναι». Οι ετικέτες ραφιού μπαίνουν αυτόματα στις εκκρεμείς.',
    '', 'Ο υπολογισμός γίνεται από τα τιμολόγια και τις πωλήσεις του MyWorkStation· δεν αποτελεί λογιστική συμβουλή.'].join('\n');
  return {subject, text};
}

const athensParts = d => Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false})
  .formatToParts(d).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));

// Μία αποστολή ανά κατάστημα και ημέρα, μόνο για συμβάντα που δεν έχουν σταλεί ξανά.
export async function runProfitGuardDigest(db, {store, send, now = new Date()}) {
  const p = athensParts(now), date = `${p.day}/${p.month}/${p.year}`, dayKey = `${p.year}-${p.month}-${p.day}`;
  const [done] = await db.$queryRaw`SELECT 1 AS x FROM "StoreOperatorAudit" WHERE "storeId"=${store.id} AND "eventType"=${PROFIT_GUARD_DIGEST}
    AND "details"->>'day'=${dayKey} LIMIT 1`;
  if (done) return {skipped: 'ALREADY_SENT'};
  const sent = await db.$queryRaw`SELECT DISTINCT jsonb_array_elements_text("details"->'eventIds') AS id FROM "StoreOperatorAudit"
    WHERE "storeId"=${store.id} AND "eventType"=${PROFIT_GUARD_DIGEST} AND "createdAt">=${new Date(now.getTime() - 30 * 86_400_000)}`;
  const seen = new Set(sent.map(r => r.id));
  const result = await computeProfitGuard(db, {companyId: store.companyId, storeId: store.id, now});
  const fresh = result.items.filter(i => i.eventIds.some(id => !seen.has(id)));
  const freshSuspects = result.suspects.filter(i => i.eventIds.some(id => !seen.has(id)));
  const eventIds = [...new Set([...fresh, ...freshSuspects].flatMap(i => i.eventIds))];
  const any = fresh.length + freshSuspects.length;
  const recipients = any ? (await automationRecipients(db, {companyId: store.companyId, storeId: store.id})) : [];
  const total = r2(fresh.reduce((s, i) => s + i.monthlyLoss, 0));
  const id = randomUUID();
  // Καταγραφή ΠΡΙΝ την αποστολή: επανεκκίνηση δεν ξαναστέλνει την ίδια μέρα.
  await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${id},${store.companyId},${store.id},NULL,'SYSTEM_PROFIT_GUARD',${PROFIT_GUARD_DIGEST},${JSON.stringify({day: dayKey, items: fresh.length, totalMonthlyLoss: total,
      eventIds, snapshot: fresh.map(i => ({productId: i.productId, retail: i.retail, oldMargin: r4(i.oldMarginPercent / 100)})), suspects: freshSuspects.length, emailStatus: any ? (recipients.length ? 'ATTEMPTING' : 'RECIPIENT_UNAVAILABLE') : 'NOTHING_NEW'})}::jsonb)`;
  if (!any || !recipients.length) return {sent: 0, items: fresh.length};
  const mail = profitGuardEmail({storeName: store.name, items: fresh, suspects: freshSuspects, totalMonthlyLoss: total, date});
  let accepted = 0;
  for (const to of recipients) {
    try {const r = await send({companyId: store.companyId, storeId: store.id, to, ...mail}); if (r?.accepted?.length) accepted++;} catch {/* ασαφές αποτέλεσμα: δεν ξαναστέλνεται */}
  }
  await db.$executeRaw`UPDATE "StoreOperatorAudit" SET "details"="details"||jsonb_build_object('emailStatus',${accepted === recipients.length ? 'ACCEPTED' : 'UNKNOWN'}::text,'recipients',${recipients.length}::int)
    WHERE "id"=${id}`;
  return {sent: accepted, items: fresh.length};
}

// Ελέγχει κάθε 10′· στέλνει από τις 08:30 Ελλάδας, σε καταστήματα με ενεργό «Σύνδεση με Claude».
export function createProfitGuardScheduler({db, work, send, moduleGate, intervalMs = 10 * 60_000, now = () => new Date()}) {
  let timer = null, inflight = false;
  work.onStop(() => clearInterval(timer));
  async function sweep() {
    if (inflight || work.stopping) return;
    const p = athensParts(now());
    if (Number(p.hour) * 60 + Number(p.minute) < 8 * 60 + 30) return;
    inflight = true;
    try {
      const [ready] = await db.$queryRaw`SELECT to_regclass('"StorePaidModule"') IS NOT NULL AND to_regclass('"SaleLine"') IS NOT NULL AS ok`;
      if (!ready?.ok) return;
      const stores = await db.$queryRaw`SELECT s."id",s."name",s."companyId" FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" AND c."active"
        WHERE s."active" ORDER BY s."id" LIMIT 2000`;
      const on = await moduleGate.enabled(stores.map(s => s.id));
      for (const store of stores) {
        if (work.stopping) break;
        if (!on.has(store.id)) continue;
        try {await runProfitGuardDigest(db, {store, send, now: now()});} catch (error) {console.error('PROFIT_GUARD_STORE_FAILED', store.id, error?.message || error);}
      }
    } finally {inflight = false;}
  }
  return {sweep, start() {
    if (timer || work.stopping) return;
    timer = setInterval(() => {if (!work.stopping && !inflight) work.track(sweep()).catch(() => console.error('PROFIT_GUARD_SWEEP_FAILED'));}, intervalMs);
    timer.unref?.();
  }};
}
