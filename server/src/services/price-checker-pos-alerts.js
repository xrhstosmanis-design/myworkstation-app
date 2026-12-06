import {ensurePriceCheckerBackground} from "./price-checker-background-schema.js";
import {readPriceCheckerCatalogChanges} from "./price-checker-catalog-watch.js";
import {readPriceCheckerFridgeSummaries} from "./price-checker-fridges.js";
import {ensurePriceCheckerShelf} from "./price-checker-shelf.js";

export async function readPriceCheckerPosAlerts(db, scope, now = new Date()) {
  const {companyId, storeId} = scope;
  await ensurePriceCheckerShelf(db);
  await ensurePriceCheckerBackground(db);
  const [present] = await db.$queryRaw`SELECT to_regclass('"PriceCheckerFridge"') IS NOT NULL AS "fridges"`;
  const [[shelf], catalog, fridges] = await Promise.all([
    db.$queryRaw`SELECT
      COUNT(*) FILTER (WHERE NOT fresh OR "quotedCents" IS NULL)::int AS "review",
      COUNT(*) FILTER (WHERE fresh AND "quotedCents" <> "observedCents" AND NOT printed)::int AS "reprint",
      COUNT(*) FILTER (WHERE fresh AND "quotedCents" <> "observedCents" AND printed)::int AS "placement"
      FROM (
        SELECT p."quotedCents", s."observedCents",
          COALESCE(p."checkedAt" >= s."observedAt"
            AND p."checkedAt" >= ${now}::timestamptz - INTERVAL '15 minutes', FALSE) AS fresh,
          COALESCE(s."printId" IS NOT NULL AND p."quotedCents" = s."printCents"
            AND p."quotedName" = s."printName", FALSE) AS printed
        FROM "PriceCheckerShelfCheck" s
        LEFT JOIN "PriceCheckerBackgroundPrice" p USING ("companyId", "storeId", "barcode")
        WHERE s."companyId" = ${companyId} AND s."storeId" = ${storeId}
      ) shelf`,
    readPriceCheckerCatalogChanges(db, scope),
    present.fridges ? readPriceCheckerFridgeSummaries(db, scope) : []
  ]);
  return {
    storeId,
    ...shelf,
    catalog: catalog.changes.length,
    catalogHasMore: catalog.hasMore,
    catalogReady: Boolean(catalog.completedAt),
    fridges: fridges.filter(fridge => fridge.needsReprint === true).length,
    fridgeReview: fridges.filter(fridge => fridge.needsReprint === null).length
  };
}
