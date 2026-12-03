import {prisma} from "./prisma.js";

let schemaReady;
export function ensureRfidExitSchema() {
  schemaReady ||= (async () => {
    await prisma.$executeRaw`
      CREATE TABLE IF NOT EXISTS "RetailRfidTag" (
        "storeId" TEXT NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE,
        "epc" TEXT NOT NULL,
        "productId" TEXT NOT NULL REFERENCES "Product"("id") ON DELETE CASCADE,
        "saleId" TEXT REFERENCES "Sale"("id") ON DELETE SET NULL,
        "enrolledBy" TEXT NOT NULL,
        "enrolledAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "linkedBy" TEXT,
        "linkedAt" TIMESTAMPTZ,
        PRIMARY KEY ("storeId", "epc")
      )`;
    await prisma.$executeRaw`CREATE INDEX IF NOT EXISTS "RetailRfidTag_sale_idx" ON "RetailRfidTag"("storeId", "saleId")`;
    await prisma.$executeRaw`
      CREATE TABLE IF NOT EXISTS "RetailRfidExitRead" (
        "sequence" BIGSERIAL PRIMARY KEY,
        "storeId" TEXT NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE,
        "deviceId" TEXT NOT NULL,
        "eventId" TEXT NOT NULL,
        "epc" TEXT NOT NULL,
        "state" TEXT NOT NULL CHECK ("state" IN ('UNKNOWN_TAG', 'UNPAID_TAG', 'REVIEW_SALE', 'PAID_TAG')),
        "productId" TEXT,
        "productName" TEXT,
        "exitName" TEXT NOT NULL,
        "occurredAt" TIMESTAMPTZ NOT NULL,
        "receivedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE ("storeId", "deviceId", "eventId")
      )`;
    await prisma.$executeRaw`CREATE INDEX IF NOT EXISTS "RetailRfidExitRead_store_sequence_idx" ON "RetailRfidExitRead"("storeId", "sequence")`;
  })().catch(error => { schemaReady = undefined; throw error; });
  return schemaReady;
}
