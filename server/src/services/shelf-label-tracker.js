import {shelfLabelBarcodeFormat} from "../../../shared/shelf-label-barcode.mjs";
// 21/12/2026 (αίτημα ιδιοκτήτη): ποιες ετικέτες ραφιού έχουν τυπωθεί, για νέα είδη και αλλαγές τιμών.
// Χωρίς νέους πίνακες: όλα στο ελεγμένο "StoreOperatorAudit".
//  - SHELF_LABEL_BASELINE: στιγμιότυπο τιμών του καταστήματος όταν ξεκινά η παρακολούθηση (σημείο αναφοράς).
//  - SHELF_LABEL_PRINTED: ετικέτες που τυπώθηκαν (κλειδί + τιμή σε λεπτά, πηγή, χειριστής).
// Εκκρεμεί ετικέτα όταν η τρέχουσα τιμή διαφέρει από την τελευταία τυπωμένη (ή, αν δεν τυπώθηκε ποτέ, από
// το σημείο αναφοράς) ή όταν το είδος/barcode δεν υπήρχε στο σημείο αναφοράς. Πιάνει κάθε πηγή αλλαγής τιμής
// (τιμολόγιο, καρτέλα, μαζική αλλαγή, POS, Claude), γιατί συγκρίνει τιμές και όχι γεγονότα.
import {randomUUID} from "node:crypto";

export const BASELINE_EVENT = "SHELF_LABEL_BASELINE", PRINTED_EVENT = "SHELF_LABEL_PRINTED";
const cents = v => Math.round((Number(v) + Number.EPSILON) * 100);
const keyOf = r => r.barcode ? r.barcode : "P:" + r.productId;

async function currentLabels(db, {companyId, storeId}) {
  const rows = await db.$queryRaw`
    SELECT p."id" AS "productId", p."name", p."sku", p."unit", p."capacity",
      COALESCE(pb."salePrice", sp."salePrice", p."salePrice") AS "price", pb."barcode", pb."name" AS "barcodeName", pb."unitMultiplier"
    FROM "Product" p
    JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} AND sp."active"=true
    LEFT JOIN "ProductBarcode" pb ON pb."productId"=p."id"
    WHERE p."companyId"=${companyId} AND p."active"=true
    ORDER BY p."name", pb."barcode" LIMIT 20001`;
  if (rows.length > 20000) throw Object.assign(new Error("Πάρα πολλά είδη για παρακολούθηση ετικετών."), {status: 422});
  return rows.map(r => ({key: keyOf(r), productId: r.productId, barcode: r.barcode || null, name: r.barcodeName || r.name, sku: r.sku || null,
    cents: cents(r.price ?? 0), unit: r.unit, capacity: r.capacity == null ? null : Number(r.capacity) * Number(r.unitMultiplier || 1)}));
}

async function baselineOf(db, {companyId, storeId}) {
  const [table] = await db.$queryRaw`SELECT to_regclass('"StoreOperatorAudit"')::text AS "name"`;
  if (!table?.name) return null;
  const [row] = await db.$queryRaw`SELECT "details","createdAt" FROM "StoreOperatorAudit"
    WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "eventType"=${BASELINE_EVENT} ORDER BY "createdAt" DESC LIMIT 1`;
  return row ? {at: row.createdAt, prices: row.details?.prices || {}} : null;
}

async function printedOf(db, {companyId, storeId}) {
  const rows = await db.$queryRaw`SELECT DISTINCT ON (i->>'key') i->>'key' AS "key", (i->>'cents')::int AS "cents", a."createdAt" AS "at"
    FROM "StoreOperatorAudit" a CROSS JOIN LATERAL jsonb_array_elements(a."details"->'items') i
    WHERE a."companyId"=${companyId} AND a."storeId"=${storeId} AND a."eventType"=${PRINTED_EVENT}
    ORDER BY i->>'key', a."createdAt" DESC`;
  return new Map(rows.map(r => [r.key, {cents: Number(r.cents), at: r.at}]));
}

export async function readShelfLabelState(db, scope, {limit = 500} = {}) {
  const baseline = await baselineOf(db, scope);
  if (!baseline) return {tracking: false, pending: [], withoutBarcode: [], invalidBarcode: [], withoutPrice: []};
  const [labels, printed] = await Promise.all([currentLabels(db, scope), printedOf(db, scope)]);
  const pending = [], withoutBarcode = [], invalidBarcode = [], withoutPrice = [];
  for (const l of labels) {
    const last = printed.get(l.key), ref = last ? last.cents : baseline.prices[l.key];
    if (ref !== undefined && ref === l.cents) continue;
    const item = {key: l.key, productId: l.productId, barcode: l.barcode, productName: l.name, sku: l.sku,
      price: l.cents / 100, previousPrice: ref === undefined ? null : ref / 100, reason: ref === undefined ? "NEW_PRODUCT" : "PRICE_CHANGED",
      ...(last ? {lastPrintedAt: last.at} : {})};
    if (l.cents <= 0) withoutPrice.push(item);
    else if (!l.barcode) withoutBarcode.push(item);
    // 21/12/2026 (LAB): barcode που δεν είναι EAN-13/EAN-8/UPC-A/UPC-E δεν τυπώνεται σε ετικέτα και μπλόκαρε όλη την
    // παρτίδα του POS· εμφανίζεται χωριστά ως «χρειάζεται έγκυρο barcode», όχι στις εκκρεμείς προς εκτύπωση.
    else if (!shelfLabelBarcodeFormat(l.barcode)) invalidBarcode.push(item);
    else pending.push(item);
  }
  return {tracking: true, since: baseline.at, total: pending.length, pending: pending.slice(0, limit), truncated: pending.length > limit,
    withoutBarcode: withoutBarcode.slice(0, 200), invalidBarcode: invalidBarcode.slice(0, 200), withoutPrice: withoutPrice.slice(0, 200)};
}

// 22/12/2026 (ρητή οδηγία ιδιοκτήτη): οι εκκρεμείς ετικέτες ραφιού λειτουργούν ΜΟΝΟ σε καταστήματα με ενεργό
// Price Checker (ίδιος κανόνας με την ημερήσια αναφορά: StorePaidModule του καταστήματος, αλλιώς CompanyModule,
// και ενεργή άδεια εταιρείας). Ένα φθηνό ερώτημα ανά κλήση.
export async function priceCheckerActive(db, {companyId, storeId}, now = new Date()) {
  const [row] = await db.$queryRaw`SELECT CASE WHEN sm."storeId" IS NOT NULL
      THEN sm."active" AND (sm."startsAt" IS NULL OR sm."startsAt" <= ${now}) AND (sm."endsAt" IS NULL OR sm."endsAt" >= ${now})
      ELSE COALESCE(cm."active" AND (cm."startsAt" IS NULL OR cm."startsAt" <= ${now}) AND (cm."endsAt" IS NULL OR cm."endsAt" >= ${now}), FALSE) END AS "enabled"
    FROM "Company" c
    LEFT JOIN "StorePaidModule" sm ON sm."companyId" = c."id" AND sm."storeId" = ${storeId} AND sm."moduleKey" = 'PRICE_CHECKER'
    LEFT JOIN "CompanyModule" cm ON cm."companyId" = c."id" AND cm."moduleKey" = 'PRICE_CHECKER'
    WHERE c."id" = ${companyId} AND c."active" = TRUE AND c."licenseStatus" NOT IN ('EXPIRED', 'SUSPENDED')
      AND (c."subscriptionEndsAt" IS NULL OR c."subscriptionEndsAt" >= ${now})
    LIMIT 1`;
  return row?.enabled === true;
}

export async function startShelfLabelTracking(db, scope, actor) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer FROM pg_advisory_xact_lock(hashtext(${"shelf-labels:" + scope.storeId}))`;
    const existing = await baselineOf(tx, scope);
    if (existing) return {ok: true, already: true, since: existing.at};
    const labels = await currentLabels(tx, scope);
    const prices = Object.fromEntries(labels.map(l => [l.key, l.cents]));
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${randomUUID()},${scope.companyId},${scope.storeId},${actor.operatorId || null},${actor.id || null},${BASELINE_EVENT},
        ${JSON.stringify({prices, count: labels.length})}::jsonb)`;
    return {ok: true, started: true, products: labels.length};
  }, {timeout: 30000});
}

// Σημειώνει ως τυπωμένες ΜΟΝΟ ετικέτες με την τρέχουσα τιμή (αλλιώς η ετικέτα είναι ήδη παλιά).
export async function markShelfLabelsPrinted(db, scope, actor, {items, source}) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer FROM pg_advisory_xact_lock(hashtext(${"shelf-labels:" + scope.storeId}))`;
    if (!await baselineOf(tx, scope)) return {ok: false, status: 409, error: "Η παρακολούθηση ετικετών δεν έχει ξεκινήσει για το κατάστημα."};
    const current = new Map((await currentLabels(tx, scope)).map(l => [l.key, l]));
    const accepted = [], stale = [];
    for (const i of items) {
      const l = current.get(i.barcode);
      if (l && l.cents === i.cents) accepted.push({key: l.key, cents: l.cents, productId: l.productId});
      else stale.push(i.barcode);
    }
    if (accepted.length) await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${randomUUID()},${scope.companyId},${scope.storeId},${actor.operatorId || null},${actor.id || null},${PRINTED_EVENT},
        ${JSON.stringify({items: accepted, source})}::jsonb)`;
    return {ok: true, marked: accepted.length, stale};
  }, {timeout: 30000});
}
