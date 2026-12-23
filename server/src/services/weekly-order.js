// 23/12/2026 — «Παραγγελία της εβδομάδας» (αυτοματισμός Claude, απόφαση ιδιοκτήτη MyWorkStation).
// Κάθε Κυριακή από τις 20:00 Ελλάδας, για καταστήματα με ενεργό «Σύνδεση με Claude»: πρόταση παραγγελίας ανά
// προμηθευτή από τις πωλήσεις των τελευταίων 4 εβδομάδων (οι 2 πιο πρόσφατες μετρούν διπλά), το τρέχον απόθεμα
// και τη συσκευασία της τελευταίας αγοράς. Ποσότητα = ⌈πρόβλεψη εβδομάδας × 1,2 − απόθεμα⌉, στρογγυλοποίηση
// σε ολόκληρα κιβώτια. Είδη με αρνητικό απόθεμα σημειώνονται «ελέγξτε απόθεμα» (η πρόταση στηρίζεται μόνο στις πωλήσεις).
// Δεν παραγγέλνει και δεν στέλνει τίποτα σε προμηθευτές· ο Claude μπορεί να γράψει το κείμενο της παραγγελίας.
// Ιστορικό προηγούμενου έτους δεν υπάρχει ακόμα στα καταστήματα (ξεκίνησαν 08–12/2026): χωρίς εποχικότητα προς το παρόν.
// Χωρίς AI, χωρίς σχήμα (StoreOperatorAudit WEEKLY_ORDER_DIGEST).
import {randomUUID} from 'node:crypto';

export const WEEKLY_ORDER_DIGEST = 'WEEKLY_ORDER_DIGEST';
const SAFETY = 1.2;
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

// w: πωλήσεις ανά εβδομάδα [πιο πρόσφατη, -1, -2, -3]
export function weeklyForecast(w) {
  const [a = 0, b = 0, c = 0, d = 0] = w.map(x => Math.max(0, Number(x) || 0));
  return (2 * a + 2 * b + c + d) / 6;
}
export function proposeQuantity({weeks, stock, unitsPerPack}) {
  const forecast = weeklyForecast(weeks);
  if (forecast < 1) return null;
  const negative = Number(stock) < 0, have = Math.max(0, Number(stock) || 0);
  const need = Math.ceil(forecast * SAFETY - have - 1e-9);
  if (need <= 0) return null;
  const pack = Number(unitsPerPack) > 1 ? Math.round(Number(unitsPerPack)) : 1;
  const packs = Math.ceil(need / pack);
  return {forecast: r2(forecast), stock: r2(Number(stock) || 0), negativeStock: negative, units: packs * pack, packs, unitsPerPack: pack};
}

export async function computeWeeklyOrder(db, {companyId, storeId, now = new Date()}) {
  const since = new Date(now.getTime() - 28 * 86_400_000);
  const rows = await db.$queryRaw`
    WITH s AS (
      SELECT l."productId",
        SUM(l."quantity") FILTER (WHERE x."occurredAt">=${new Date(now.getTime() - 7 * 86_400_000)}) AS "w0",
        SUM(l."quantity") FILTER (WHERE x."occurredAt">=${new Date(now.getTime() - 14 * 86_400_000)} AND x."occurredAt"<${new Date(now.getTime() - 7 * 86_400_000)}) AS "w1",
        SUM(l."quantity") FILTER (WHERE x."occurredAt">=${new Date(now.getTime() - 21 * 86_400_000)} AND x."occurredAt"<${new Date(now.getTime() - 14 * 86_400_000)}) AS "w2",
        SUM(l."quantity") FILTER (WHERE x."occurredAt"<${new Date(now.getTime() - 21 * 86_400_000)}) AS "w3"
      FROM "SaleLine" l JOIN "Sale" x ON x."id"=l."saleId"
      WHERE x."storeId"=${storeId} AND x."companyId"=${companyId} AND x."status"='COMPLETED' AND x."reversalKind" IS NULL AND x."occurredAt">=${since}
        AND l."productId" IS NOT NULL
      GROUP BY l."productId"
    )
    SELECT s.*,p."name",p."sku",sp."currentStock",last."supplierId",last."supplierName",last."unitsPerPack",last."invoiceUnit",last."unitCost"
    FROM s JOIN "Product" p ON p."id"=s."productId" AND p."companyId"=${companyId} AND p."active" AND p."trackStock" AND NOT COALESCE(p."isService",FALSE)
      AND NOT COALESCE(p."isRecipe",FALSE) AND NOT COALESCE(p."isModifier",FALSE)
    JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} AND sp."active"
    LEFT JOIN LATERAL (
      SELECT o."supplierId",su."name" AS "supplierName",pl."stockUnitsPerInvoiceUnit" AS "unitsPerPack",pl."invoiceUnit",pl."unitCost"
      FROM "PurchaseOrderLine" pl JOIN "PurchaseOrder" o ON o."id"=pl."orderId" LEFT JOIN "Supplier" su ON su."id"=o."supplierId"
      WHERE pl."productId"=s."productId" AND o."storeId"=${storeId} AND o."companyId"=${companyId} AND o."status" IN ('FINAL','INVOICED')
      ORDER BY o."createdAt" DESC,pl."id" DESC LIMIT 1) last ON TRUE
    LIMIT 3000`;
  const bySupplier = new Map();
  let negatives = 0;
  for (const r of rows) {
    const q = proposeQuantity({weeks: [r.w0, r.w1, r.w2, r.w3], stock: r.currentStock, unitsPerPack: r.invoiceUnit === 'PACKAGE' ? r.unitsPerPack : 1});
    if (!q) continue;
    if (q.negativeStock) negatives++;
    const key = r.supplierId || 'NONE';
    if (!bySupplier.has(key)) bySupplier.set(key, {supplierId: r.supplierId || null, supplierName: r.supplierName || 'Χωρίς προηγούμενη αγορά', items: [], estimatedNet: 0});
    const g = bySupplier.get(key);
    const unitCost = Number(r.unitCost) > 0 ? Number(r.unitCost) : null;
    g.items.push({productId: r.productId, name: r.name, sku: r.sku || null, ...q, lastUnitCost: unitCost});
    if (unitCost) g.estimatedNet += unitCost * (r.invoiceUnit === 'PACKAGE' ? q.packs : q.units);
  }
  const suppliers = [...bySupplier.values()].map(g => ({...g, estimatedNet: r2(g.estimatedNet), items: g.items.sort((a, b) => b.units - a.units)}))
    .sort((a, b) => (a.supplierId ? 0 : 1) - (b.supplierId ? 0 : 1) || b.items.length - a.items.length);
  return {storeId, suppliers, items: suppliers.reduce((s, g) => s + g.items.length, 0), negativeStockItems: negatives,
    note: 'Πρόβλεψη από τις πωλήσεις 4 εβδομάδων (οι 2 τελευταίες διπλάσιο βάρος) × 1,2 ασφάλεια, μείον τρέχον απόθεμα, σε ολόκληρα κιβώτια της τελευταίας αγοράς. Δεν περιλαμβάνει γιορτές/εποχικότητα (δεν υπάρχει ακόμα ιστορικό έτους).'};
}

const clean = v => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
const eur = n => Number(n).toLocaleString('el-GR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' €';
export function weeklyOrderEmail({storeName, date, r}) {
  const subject = `${clean(storeName)} · Παραγγελία εβδομάδας ${date} · ${r.items} είδη · ${r.suppliers.length} προμηθευτές`.slice(0, 250);
  const out = [`Πρόταση παραγγελίας εβδομάδας — ${clean(storeName)}, ${date}`, '',
    'Με βάση τις πωλήσεις σας των τελευταίων 4 εβδομάδων και το απόθεμα του MyWorkStation:', ''];
  for (const g of r.suppliers.slice(0, 20)) {
    out.push(`■ ${clean(g.supplierName)} — ${g.items.length} είδη${g.estimatedNet ? ` · ~${eur(g.estimatedNet)} χωρίς ΦΠΑ` : ''}`);
    for (const i of g.items.slice(0, 40)) out.push(`   - ${clean(i.name)}: ${i.unitsPerPack > 1 ? `${i.packs} κιβ. × ${i.unitsPerPack} = ${i.units} τεμ.` : `${i.units} τεμ.`}`
      + ` (πουλάτε ~${i.forecast}/εβδ., απόθεμα ${i.stock}${i.negativeStock ? ' — ελέγξτε απόθεμα' : ''})`);
    if (g.items.length > 40) out.push(`   … και ${g.items.length - 40} ακόμα.`);
    out.push('');
  }
  if (r.negativeStockItems) out.push(`Σημείωση: ${r.negativeStockItems} είδη έχουν αρνητικό απόθεμα· για αυτά η πρόταση στηρίζεται μόνο στις πωλήσεις.`, '');
  out.push('Πείτε στον Claude: «Δείξε μου την παραγγελία της εβδομάδας» για αλλαγές, ή «Γράψε την παραγγελία για τον <προμηθευτή>» για κείμενο που θα στείλετε εσείς.',
    'Τίποτα δεν παραγγέλνεται αυτόματα.');
  return {subject, text: out.join('\n')};
}

const athensParts = d => Object.fromEntries(new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Athens', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false})
  .formatToParts(d).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));

export async function runWeeklyOrderDigest(db, {store, send, now = new Date()}) {
  const p = athensParts(now), dayKey = `${p.year}-${p.month}-${p.day}`, date = `${p.day}/${p.month}/${p.year}`;
  const [done] = await db.$queryRaw`SELECT 1 AS x FROM "StoreOperatorAudit" WHERE "storeId"=${store.id} AND "eventType"=${WEEKLY_ORDER_DIGEST} AND "details"->>'day'=${dayKey} LIMIT 1`;
  if (done) return {skipped: 'ALREADY_DONE'};
  const r = await computeWeeklyOrder(db, {companyId: store.companyId, storeId: store.id, now});
  const recipients = r.items ? (await db.$queryRaw`
      SELECT DISTINCT lower(trim(u."email")) AS email FROM "User" u
      WHERE u."companyId"=${store.companyId} AND NOT u."mustChangePassword" AND trim(u."email")<>'' AND (
        u."role"::text='OWNER' OR EXISTS (SELECT 1 FROM "BackofficeStaffAccount" a JOIN "BackofficeStaffGrant" g ON g."userId"=a."userId" AND g."companyId"=a."companyId"
          WHERE a."userId"=u."id" AND a."companyId"=u."companyId" AND a."active" AND g."storeId"=${store.id} AND g."active" AND g."profile"='MANAGER'))
      ORDER BY email`).map(x => x.email) : [];
  const status = !r.items ? 'NOTHING' : recipients.length ? 'ATTEMPTING' : 'RECIPIENT_UNAVAILABLE';
  const id = randomUUID();
  await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${id},${store.companyId},${store.id},NULL,'SYSTEM_WEEKLY_ORDER',${WEEKLY_ORDER_DIGEST},${JSON.stringify({day: dayKey, items: r.items,
      suppliers: r.suppliers.length, emailStatus: status})}::jsonb)`;
  if (status !== 'ATTEMPTING') return {sent: 0, status};
  const mail = weeklyOrderEmail({storeName: store.name, date, r});
  let accepted = 0;
  for (const to of recipients) {
    try {const x = await send({companyId: store.companyId, storeId: store.id, to, ...mail}); if (x?.accepted?.length) accepted++;} catch {/* ασαφές */}
  }
  await db.$executeRaw`UPDATE "StoreOperatorAudit" SET "details"="details"||jsonb_build_object('emailStatus',${accepted === recipients.length ? 'ACCEPTED' : 'UNKNOWN'}::text,'recipients',${recipients.length}::int)
    WHERE "id"=${id}`;
  return {sent: accepted, status: 'SENT'};
}

// Κυριακή από τις 20:00 Ελλάδας.
export function createWeeklyOrderScheduler({db, work, send, moduleGate, intervalMs = 15 * 60_000, now = () => new Date()}) {
  let timer = null, inflight = false;
  work.onStop(() => clearInterval(timer));
  async function sweep() {
    const p = athensParts(now());
    if (inflight || work.stopping || p.weekday !== 'Sun' || Number(p.hour) < 20) return;
    inflight = true;
    try {
      const stores = await db.$queryRaw`SELECT s."id",s."name",s."companyId" FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" AND c."active"
        WHERE s."active" ORDER BY s."id" LIMIT 2000`;
      const on = await moduleGate.enabled(stores.map(s => s.id));
      for (const store of stores) {
        if (work.stopping) break;
        if (!on.has(store.id)) continue;
        try {await runWeeklyOrderDigest(db, {store, send, now: now()});} catch (error) {console.error('WEEKLY_ORDER_STORE_FAILED', store.id, error?.message || error);}
      }
    } finally {inflight = false;}
  }
  return {sweep, start() {
    if (timer || work.stopping) return;
    timer = setInterval(() => {if (!work.stopping && !inflight) work.track(sweep()).catch(() => console.error('WEEKLY_ORDER_SWEEP_FAILED'));}, intervalMs);
    timer.unref?.();
  }};
}
