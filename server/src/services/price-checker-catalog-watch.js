import {randomUUID} from "node:crypto";

const schema = new WeakMap();
const batchSize = 24;

function ensureCatalogWatch(db) {
  if (!schema.has(db)) {
    const ready = (async () => {
      await db.$executeRaw`CREATE TABLE IF NOT EXISTS "PriceCheckerCatalogCursor" (
        "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "afterBarcode" TEXT NOT NULL DEFAULT '',
        "nextAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "completedAt" TIMESTAMPTZ,
        "leaseId" UUID, "leaseUntil" TIMESTAMPTZ,
        PRIMARY KEY ("companyId", "storeId")
      )`;
      await db.$executeRaw`CREATE TABLE IF NOT EXISTS "PriceCheckerCatalogPrice" (
        "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "barcode" TEXT NOT NULL,
        "name" TEXT NOT NULL, "currentCents" INTEGER NOT NULL, "previousCents" INTEGER, "changedAt" TIMESTAMPTZ,
        "available" BOOLEAN NOT NULL DEFAULT TRUE,
        PRIMARY KEY ("companyId", "storeId", "barcode")
      )`;
      await db.$executeRaw`CREATE INDEX IF NOT EXISTS "PriceCheckerCatalogPrice_changes"
        ON "PriceCheckerCatalogPrice" ("companyId", "storeId", "changedAt" DESC, "barcode") WHERE "changedAt" IS NOT NULL`;
    })().catch(error => { schema.delete(db); throw error; });
    schema.set(db, ready);
  }
  return schema.get(db);
}

export async function scanPriceCheckerCatalog({db, readQuote, enabled, stopping = () => false, onError = console.warn}) {
  if (stopping()) return {checked: 0};
  await ensureCatalogWatch(db);
  const [present] = await db.$queryRaw`SELECT to_regclass('"StoreProduct"') IS NOT NULL AS "catalog"`;
  if (!present.catalog) return {checked: 0};
  const stores = await db.$queryRaw`SELECT s."companyId", s."id" AS "storeId"
    FROM "Store" s JOIN "Company" c ON c."id" = s."companyId" AND c."active" = TRUE
    LEFT JOIN "PriceCheckerCatalogCursor" q ON q."companyId" = s."companyId" AND q."storeId" = s."id"
    WHERE s."active" = TRUE AND (q."nextAt" IS NULL OR q."nextAt" <= NOW())
      AND (q."leaseUntil" IS NULL OR q."leaseUntil" <= NOW())
      AND (EXISTS (SELECT 1 FROM "CompanyModule" cm WHERE cm."companyId" = s."companyId"
        AND cm."moduleKey" = 'PRICE_CHECKER' AND cm."active" = TRUE)
        OR EXISTS (SELECT 1 FROM "StorePaidModule" sm WHERE sm."storeId" = s."id" AND sm."companyId" = s."companyId"
          AND sm."moduleKey" = 'PRICE_CHECKER' AND sm."active" = TRUE))
    ORDER BY q."nextAt" NULLS FIRST, s."id" LIMIT 3`;
  for (const scope of stores) {
    if (stopping()) break;
    const {companyId, storeId} = scope;
    const leaseId = randomUUID();
    const [lease] = await db.$queryRaw`INSERT INTO "PriceCheckerCatalogCursor" ("companyId", "storeId", "leaseId", "leaseUntil")
      VALUES (${companyId}, ${storeId}, ${leaseId}::uuid, NOW() + INTERVAL '5 minutes')
      ON CONFLICT ("companyId", "storeId") DO UPDATE SET "leaseId" = EXCLUDED."leaseId", "leaseUntil" = EXCLUDED."leaseUntil"
      WHERE "PriceCheckerCatalogCursor"."nextAt" <= NOW()
        AND COALESCE("PriceCheckerCatalogCursor"."leaseUntil", '-infinity'::timestamptz) <= NOW()
      RETURNING "afterBarcode"`;
    if (!lease) continue;
    const allowed = await enabled(scope);
    if (!allowed) {
      await db.$executeRaw`UPDATE "PriceCheckerCatalogCursor" SET "nextAt" = NOW() + INTERVAL '15 minutes', "leaseId" = NULL, "leaseUntil" = NULL
        WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "leaseId" = ${leaseId}::uuid`;
      continue;
    }
    const products = await db.$queryRaw`SELECT DISTINCT b."barcode" FROM "ProductBarcode" b
      JOIN "Product" p ON p."id" = b."productId" AND p."companyId" = ${companyId} AND p."active" = TRUE
      JOIN "StoreProduct" s ON s."productId" = p."id" AND s."storeId" = ${storeId} AND s."active" = TRUE
      WHERE b."barcode" > ${lease.afterBarcode} AND b."barcode" ~ '^[0-9]{6,18}$'
      ORDER BY b."barcode" LIMIT ${batchSize}`;
    let last = lease.afterBarcode;
    let checked = 0;
    for (const {barcode} of products) {
      if (stopping()) break;
      let quote;
      try {
        quote = await readQuote(scope, barcode);
      } catch (error) {
        if (error.status === 400 || error.status === 409) quote = null;
        else onError(error);
      }
      if (quote) {
        const cents = Math.round(quote.price * 100);
        await db.$executeRaw`INSERT INTO "PriceCheckerCatalogPrice" ("companyId", "storeId", "barcode", "name", "currentCents")
          SELECT ${companyId}, ${storeId}, ${barcode}, ${quote.name}, ${cents}
          WHERE EXISTS (SELECT 1 FROM "PriceCheckerCatalogCursor" WHERE "companyId" = ${companyId}
            AND "storeId" = ${storeId} AND "leaseId" = ${leaseId}::uuid AND "leaseUntil" > NOW())
          ON CONFLICT ("companyId", "storeId", "barcode") DO UPDATE SET
            "previousCents" = CASE WHEN "PriceCheckerCatalogPrice"."currentCents" <> EXCLUDED."currentCents"
              THEN "PriceCheckerCatalogPrice"."currentCents" ELSE "PriceCheckerCatalogPrice"."previousCents" END,
            "changedAt" = CASE WHEN "PriceCheckerCatalogPrice"."currentCents" <> EXCLUDED."currentCents"
              THEN NOW() ELSE "PriceCheckerCatalogPrice"."changedAt" END,
            "name" = EXCLUDED."name", "currentCents" = EXCLUDED."currentCents", "available" = TRUE`;
        checked++;
      } else if (quote === null) {
        await db.$executeRaw`UPDATE "PriceCheckerCatalogPrice" SET "available" = FALSE
          WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "barcode" = ${barcode}
            AND EXISTS (SELECT 1 FROM "PriceCheckerCatalogCursor" WHERE "companyId" = ${companyId}
              AND "storeId" = ${storeId} AND "leaseId" = ${leaseId}::uuid AND "leaseUntil" > NOW())`;
      }
      last = barcode;
    }
    const complete = !stopping() && products.length < batchSize;
    await db.$executeRaw`UPDATE "PriceCheckerCatalogCursor" SET "afterBarcode" = ${complete ? "" : last},
      "nextAt" = NOW() + CASE WHEN ${complete} THEN INTERVAL '5 minutes' ELSE INTERVAL '1 minute' END,
      "completedAt" = CASE WHEN ${complete} THEN NOW() ELSE "completedAt" END,
      "leaseId" = NULL, "leaseUntil" = NULL
      WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "leaseId" = ${leaseId}::uuid`;
    return {checked};
  }
  return {checked: 0};
}

export async function readPriceCheckerCatalogChanges(db, {companyId, storeId}) {
  await ensureCatalogWatch(db);
  const [state] = await db.$queryRaw`SELECT "completedAt" FROM "PriceCheckerCatalogCursor" WHERE "companyId" = ${companyId} AND "storeId" = ${storeId}`;
  if (!state) return {changes: [], completedAt: null, hasMore: false};
  const rows = await db.$queryRaw`SELECT c."barcode", c."name", c."previousCents", c."currentCents", c."changedAt"
    FROM "PriceCheckerCatalogPrice" c WHERE c."companyId" = ${companyId} AND c."storeId" = ${storeId} AND c."changedAt" IS NOT NULL AND c."available" = TRUE
      AND NOT EXISTS (SELECT 1 FROM "PriceCheckerShelfCheck" w WHERE w."companyId" = c."companyId" AND w."storeId" = c."storeId" AND w."barcode" = c."barcode")
      AND EXISTS (SELECT 1 FROM "ProductBarcode" b JOIN "Product" p ON p."id" = b."productId" AND p."active" = TRUE
        JOIN "StoreProduct" s ON s."productId" = p."id" AND s."storeId" = c."storeId" AND s."active" = TRUE
        WHERE b."barcode" = c."barcode" AND p."companyId" = c."companyId")
    ORDER BY c."changedAt" DESC, c."barcode" LIMIT 51`;
  return {changes: rows.slice(0, 50), completedAt: state.completedAt, hasMore: rows.length > 50};
}
