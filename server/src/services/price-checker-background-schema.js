const tables = new WeakMap();

export function ensurePriceCheckerBackground(db) {
  if (!tables.has(db)) {
    const ready = (async () => {
      await db.$executeRaw`CREATE TABLE IF NOT EXISTS "PriceCheckerBackgroundPrice" (
      "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "barcode" TEXT NOT NULL,
      "quotedCents" INTEGER, "checkedAt" TIMESTAMPTZ,
      "dueAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "leaseUntil" TIMESTAMPTZ,
      PRIMARY KEY ("companyId", "storeId", "barcode")
    )`;
      await db.$executeRaw`ALTER TABLE "PriceCheckerBackgroundPrice" ADD COLUMN IF NOT EXISTS "quotedName" TEXT`;
    })().catch(error => { tables.delete(db); throw error; });
    tables.set(db, ready);
  }
  return tables.get(db);
}

