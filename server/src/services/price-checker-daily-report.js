import {readShelfLabelState} from "./shelf-label-tracker.js";
import {greeceDateInput} from "../../../shared/greece-time.mjs";
import {reportWallTime} from "./automatic-report-policy.js";
import {ensurePriceCheckerBackground} from "./price-checker-background-schema.js";
import {readPriceCheckerCatalogChanges} from "./price-checker-catalog-watch.js";
import {readPriceCheckerFridgeSummaries} from "./price-checker-fridges.js";
import {ensurePriceCheckerShelf} from "./price-checker-shelf.js";

const ready = new WeakMap();
function ensureDailyReport(db) {
  if (!ready.has(db)) {
    ready.set(db, db.$executeRaw`CREATE TABLE IF NOT EXISTS "PriceCheckerDailyReport" (
      "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "reportDay" DATE NOT NULL,
      "capturedAt" TIMESTAMPTZ NOT NULL, "snapshot" JSONB NOT NULL,
      PRIMARY KEY ("companyId", "storeId", "reportDay")
    )`.catch(error => { ready.delete(db); throw error; }));
  }
  return ready.get(db);
}

async function snapshot(db, scope, now) {
  const {companyId, storeId} = scope;
  await ensurePriceCheckerShelf(db);
  await ensurePriceCheckerBackground(db);
  const [present] = await db.$queryRaw`SELECT to_regclass('"PriceCheckerFridge"') IS NOT NULL AS "fridges"`;
  const [checks, catalog, fridges] = await Promise.all([
    db.$queryRaw`SELECT s."barcode", COALESCE(p."quotedName", s."barcode") AS "name", s."observedCents",
      CASE WHEN p."checkedAt" >= s."observedAt" AND p."checkedAt" >= ${now}::timestamptz - INTERVAL '15 minutes'
        THEN p."quotedCents" ELSE NULL END AS "activeCents",
      CASE WHEN p."checkedAt" >= s."observedAt" AND p."checkedAt" >= ${now}::timestamptz - INTERVAL '15 minutes'
        AND p."quotedCents" = s."printCents" AND p."quotedName" = s."printName" THEN s."printId" ELSE NULL END AS "printId"
      FROM "PriceCheckerShelfCheck" s LEFT JOIN "PriceCheckerBackgroundPrice" p USING ("companyId", "storeId", "barcode")
      WHERE s."companyId" = ${companyId} AND s."storeId" = ${storeId}
      ORDER BY s."observedAt" DESC, s."barcode" LIMIT 30`,
    readPriceCheckerCatalogChanges(db, scope),
    present.fridges ? readPriceCheckerFridgeSummaries(db, scope) : []
  ]);
  return {
    checks: checks.map(row => ({barcode: row.barcode, name: row.name, observedCents: row.observedCents,
      activeCents: row.activeCents, printId: row.printId,
      status: row.activeCents === null ? "REVIEW" : row.activeCents === row.observedCents ? "MATCH" : "PRINT_REQUIRED"})),
    catalog,
    fridges: fridges.map(({id, title, needsReprint}) => ({id, title, needsReprint})),
    // 21/12/2026: εκκρεμείς ετικέτες ραφιού (νέα είδη / αλλαγές τιμών), αν η παρακολούθηση είναι ενεργή.
    labels: await pendingShelfLabels(db, scope)
  };
}

async function pendingShelfLabels(db, scope) {
  try {
    const state = await readShelfLabelState(db, scope, {limit: 50});
    if (!state.tracking) return null;
    return {total: state.total, items: state.pending.map(({barcode, productName, price, previousPrice, reason}) => ({barcode, name: productName,
      cents: Math.round(price * 100), previousCents: previousPrice == null ? null : Math.round(previousPrice * 100), reason})),
      withoutBarcode: state.withoutBarcode.length + (state.invalidBarcode?.length || 0)};
  } catch {return null;}
}

export async function capturePriceCheckerDailyReports({db, enabled, now = new Date(), stopping = () => false, onError = console.warn}) {
  const day = greeceDateInput(now);
  if (stopping() || now < reportWallTime(day, 8)) return {captured: 0};
  const [present] = await db.$queryRaw`SELECT to_regclass('"PriceCheckerCatalogCursor"') IS NOT NULL AS "catalog"`;
  if (!present.catalog) return {captured: 0};
  await ensureDailyReport(db);
  const stores = await db.$queryRaw`SELECT q."companyId", q."storeId" FROM "PriceCheckerCatalogCursor" q
    JOIN "Store" s ON s."id" = q."storeId" AND s."companyId" = q."companyId" AND s."active" = TRUE
    JOIN "Company" c ON c."id" = q."companyId" AND c."active" = TRUE
      AND c."licenseStatus" NOT IN ('EXPIRED', 'SUSPENDED') AND (c."subscriptionEndsAt" IS NULL OR c."subscriptionEndsAt" >= ${now})
    LEFT JOIN "StorePaidModule" sm ON sm."storeId" = s."id" AND sm."companyId" = c."id" AND sm."moduleKey" = 'PRICE_CHECKER'
    LEFT JOIN "CompanyModule" cm ON cm."companyId" = c."id" AND cm."moduleKey" = 'PRICE_CHECKER'
    WHERE q."completedAt" IS NOT NULL AND (
      (sm."storeId" IS NOT NULL AND sm."active" AND (sm."startsAt" IS NULL OR sm."startsAt" <= ${now}) AND (sm."endsAt" IS NULL OR sm."endsAt" >= ${now}))
      OR (sm."storeId" IS NULL AND cm."active" AND (cm."startsAt" IS NULL OR cm."startsAt" <= ${now}) AND (cm."endsAt" IS NULL OR cm."endsAt" >= ${now}))
    ) AND NOT EXISTS (SELECT 1 FROM "PriceCheckerDailyReport" r WHERE r."companyId" = q."companyId" AND r."storeId" = q."storeId" AND r."reportDay" = ${day}::date)
    ORDER BY q."companyId", q."storeId" LIMIT 5`;
  let captured = 0;
  for (const scope of stores) {
    if (stopping()) break;
    try {
      if (!await enabled(scope)) continue;
      const report = await snapshot(db, scope, now);
      if (stopping() || !await enabled(scope)) continue;
      const inserted = await db.$queryRaw`INSERT INTO "PriceCheckerDailyReport" ("companyId", "storeId", "reportDay", "capturedAt", "snapshot")
        VALUES (${scope.companyId}, ${scope.storeId}, ${day}::date, ${now}, ${JSON.stringify(report)}::jsonb) ON CONFLICT DO NOTHING RETURNING "storeId"`;
      captured += inserted.length;
    } catch (error) {
      onError(error);
    }
  }
  return {captured};
}

export async function latestPriceCheckerDailyReport(db, {companyId, storeId}) {
  await ensureDailyReport(db);
  const [daily] = await db.$queryRaw`SELECT "reportDay"::text, "capturedAt", "snapshot" FROM "PriceCheckerDailyReport"
    WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} ORDER BY "reportDay" DESC LIMIT 1`;
  return daily ?? null;
}
