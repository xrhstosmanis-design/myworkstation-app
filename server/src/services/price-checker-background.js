import {scanPriceCheckerCatalog} from "./price-checker-catalog-watch.js";

const tables = new WeakMap();
const interval = 60_000;

export function ensurePriceCheckerBackground(db) {
  if (!tables.has(db)) {
    const ready = db.$executeRaw`CREATE TABLE IF NOT EXISTS "PriceCheckerBackgroundPrice" (
      "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "barcode" TEXT NOT NULL,
      "quotedCents" INTEGER, "checkedAt" TIMESTAMPTZ,
      "dueAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "leaseUntil" TIMESTAMPTZ,
      PRIMARY KEY ("companyId", "storeId", "barcode")
    )`.catch(error => { tables.delete(db); throw error; });
    tables.set(db, ready);
  }
  return tables.get(db);
}

async function candidates(db) {
  const [present] = await db.$queryRaw`SELECT
    to_regclass('"PriceCheckerShelfCheck"') IS NOT NULL AS "shelf",
    to_regclass('"PriceCheckerFridge"') IS NOT NULL AS "fridge"`;
  const sources = [];
  if (present.shelf) sources.push(db.$queryRaw`SELECT w."companyId", w."storeId", w."barcode"
    FROM "PriceCheckerShelfCheck" w
    JOIN "Store" s ON s."id" = w."storeId" AND s."companyId" = w."companyId" AND s."active" = TRUE
    LEFT JOIN "PriceCheckerBackgroundPrice" p ON p."companyId" = w."companyId"
      AND p."storeId" = w."storeId" AND p."barcode" = w."barcode"
    WHERE (p."dueAt" IS NULL OR p."dueAt" <= NOW()) AND (p."leaseUntil" IS NULL OR p."leaseUntil" <= NOW())
    ORDER BY p."dueAt" NULLS FIRST, w."companyId", w."storeId", w."barcode" LIMIT 20`);
  if (present.fridge) sources.push(db.$queryRaw`SELECT w."companyId", w."storeId", w."barcode" FROM (
      SELECT DISTINCT f."companyId", f."storeId", item->>'barcode' AS "barcode"
      FROM "PriceCheckerFridge" f
      JOIN "Store" s ON s."id" = f."storeId" AND s."companyId" = f."companyId" AND s."active" = TRUE
      CROSS JOIN LATERAL jsonb_array_elements(f."items") item
    ) w LEFT JOIN "PriceCheckerBackgroundPrice" p USING ("companyId", "storeId", "barcode")
    WHERE (p."dueAt" IS NULL OR p."dueAt" <= NOW()) AND (p."leaseUntil" IS NULL OR p."leaseUntil" <= NOW())
    ORDER BY p."dueAt" NULLS FIRST, w."companyId", w."storeId", w."barcode" LIMIT 20`);
  const watch = (await Promise.all(sources)).flat();
  return [...new Map(watch.map(row => [JSON.stringify([row.companyId, row.storeId, row.barcode]), row])).values()];
}

export async function sweepPriceCheckerBackground({db, readQuote, enabled, stopping = () => false, onError = console.warn}) {
  await ensurePriceCheckerBackground(db);
  const rows = await candidates(db);
  const stores = new Map();
  let checked = 0;
  for (const {companyId, storeId, barcode} of rows) {
    if (stopping()) break;
    const [lease] = await db.$queryRaw`INSERT INTO "PriceCheckerBackgroundPrice" ("companyId", "storeId", "barcode", "leaseUntil")
      VALUES (${companyId}, ${storeId}, ${barcode}, NOW() + INTERVAL '2 minutes')
      ON CONFLICT ("companyId", "storeId", "barcode") DO UPDATE SET "leaseUntil" = EXCLUDED."leaseUntil"
      WHERE "PriceCheckerBackgroundPrice"."dueAt" <= NOW()
        AND COALESCE("PriceCheckerBackgroundPrice"."leaseUntil", '-infinity'::timestamptz) <= NOW()
      RETURNING "leaseUntil"::text AS "lease"`;
    if (!lease) continue;
    try {
      if (!stores.has(storeId)) stores.set(storeId, await enabled({companyId, storeId}));
      const allowed = stores.get(storeId);
      const quote = allowed ? await readQuote({companyId, storeId}, barcode) : null;
      const cents = quote ? Math.round(quote.price * 100) : null;
      await db.$executeRaw`UPDATE "PriceCheckerBackgroundPrice" SET
        "quotedCents" = ${cents}, "checkedAt" = CASE WHEN ${allowed} THEN NOW() ELSE NULL END,
        "dueAt" = NOW() + CASE WHEN ${allowed} THEN INTERVAL '1 minute' ELSE INTERVAL '15 minutes' END,
        "leaseUntil" = NULL
        WHERE "companyId" = ${companyId} AND "storeId" = ${storeId} AND "barcode" = ${barcode}
          AND "leaseUntil" = ${lease.lease}::timestamptz`;
      if (allowed) checked++;
    } catch (error) {
      onError(error);
    }
  }
  return {checked};
}

export function createPriceCheckerBackground({db, readQuote, enabled, work, onError = error => console.warn("Price Checker background:", error.message)}) {
  let timer;
  let current;
  work.onStop(() => clearInterval(timer));
  function tick() {
    if (current || work.stopping) return;
    const options = {db, readQuote, enabled, onError, stopping: () => work.stopping};
    current = work.track((async () => {
      await sweepPriceCheckerBackground(options).catch(onError);
      await scanPriceCheckerCatalog(options);
    })());
    current.then(() => { current = null; }, error => { current = null; onError(error); });
  }
  return {start() {
    if (timer || work.stopping) return;
    timer = setInterval(tick, interval);
    timer.unref?.();
  }};
}
