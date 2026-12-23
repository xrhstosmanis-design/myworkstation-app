import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

function isolated() {
  try {
    const url = new URL(process.env.DATABASE_URL);
    return process.env.NODE_ENV === "test" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
      && /_test$/.test(url.pathname);
  } catch { return false; }
}

// The fiscal device is never contacted. Each request starts at the state set by the
// writer (cash) or the operator (card), in a private schema with synthetic rows.
test("RBS finalizers retain the duplicate decision once, independently of payment confirmation", {
  skip: !isolated(), timeout: 30000
}, async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { finalizeDispatchedCashRequest, finalizeConfirmedCardRequest, rbsDuplicateEvidence } =
    await import("../src/rbs-capdriver-v1-sale-finalize.js");
  assert.deepEqual(rbsDuplicateEvidence(null, true), {});
  assert.deepEqual(rbsDuplicateEvidence({id: "prior"}, false), {});
  assert.deepEqual(rbsDuplicateEvidence({id: "prior"}, "false"), {});
  const admin = new PrismaClient();
  const schema = "rbs_audit_" + randomUUID().replaceAll("-", "");
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("schema", schema);
  const db = new PrismaClient({ datasourceUrl: url.href });
  try {
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for (const sql of [
      `CREATE TABLE "RbsCapDriverV1Request" (id text primary key, "companyId" text, "storeId" text, "terminalPos" text, "clientTransactionId" text, "requestHash" text, "paymentMethod" text, total numeric, status text, "checkoutJson" jsonb, "saleId" text, "updatedAt" timestamptz)`,
      `CREATE TABLE "CashShiftSession" (id text, "companyId" text, "storeId" text, "terminalPos" text, status text, "openedAt" timestamptz)`,
      `INSERT INTO "CashShiftSession" VALUES ('shift','c','s','POS','OPEN',now())`,
      `CREATE TABLE "Sale" (id text primary key, "companyId" text, "storeId" text, "customerId" text, "operatorEmployeeId" text, "fiscalStatus" text, subtotal numeric, discount numeric, total numeric, status text, source text, "clientTransactionId" text unique, "saleFingerprint" text, "duplicateConfirmed" boolean, "transactionMode" text, "operationChannel" text, audience text)`,
      `CREATE TABLE "SaleLine" (id text, "saleId" text, "productId" text, description text, quantity numeric, "unitPrice" numeric, discount numeric, "vatRate" numeric, "lineTotal" numeric, "promotionId" text, "promotionType" text, "scannedBarcode" text)`,
      `CREATE TABLE "PosSaleSafetyAudit" (id text, "companyId" text, "storeId" text, "saleId" text, "relatedSaleId" text, "eventType" text, "clientTransactionId" text, "saleFingerprint" text, "actorId" text, "actorName" text, details jsonb)`,
      `CREATE TABLE "Payment" (id text, "saleId" text, method text, amount numeric)`,
      `CREATE TABLE "StoreTransaction" (id text, "companyId" text, "storeId" text, "sessionId" text, type text, amount numeric, description text, "actorId" text, "actorName" text)`,
      `CREATE TABLE "StoreBakingPolicy" ("companyId" text, "storeId" text, "productId" text, mode text, "sourceProductId" text)`,
      `CREATE TABLE "PreparationRecipeLine" ("companyId" text, "productId" text, automatic boolean)`,
      `CREATE TABLE "Product" (id text, "companyId" text, active boolean, "trackStock" boolean)`,
      `CREATE TABLE "StoreProduct" ("storeId" text, "productId" text, active boolean, "currentStock" numeric, "updatedAt" timestamptz)`,
      `INSERT INTO "Product" VALUES ('p','c',true,false)`,
      `INSERT INTO "StoreProduct" VALUES ('s','p',true,1,NULL)`
    ]) await db.$executeRawUnsafe(sql);

    for (const [method, status, finalize] of [
      ["CASH", "DISPATCHED", finalizeDispatchedCashRequest],
      ["CARD", "OPERATOR_CONFIRMED", finalizeConfirmedCardRequest]
    ]) {
      let previous;
      for (const confirmed of [false, true]) {
        const id = randomUUID();
        const item = { productId: "p", name: "Synthetic", quantity: 1, unitPrice: 3, lineTotal: 3 };
        const checkout = {
          lifecycleGeneration: "0", actorId: "cashier", actorName: "LAB",
          items: [item], resolvedItems: [item], baseSummary: { subtotal: 3, total: 3 },
          ...rbsDuplicateEvidence(previous ? {id: previous} : null, confirmed)
        };
        await db.$executeRaw`INSERT INTO "RbsCapDriverV1Request"
          (id,"companyId","storeId","terminalPos","clientTransactionId","requestHash","paymentMethod",total,status,"checkoutJson")
          VALUES (${id},'c','s','POS',${id},'fingerprint',${method},3,${status},${JSON.stringify(checkout)}::jsonb)`;
        const attempts = await Promise.all([finalize(id, { db }), finalize(id, { db })]);
        assert.equal(attempts.filter(result => result.skipped).length, 1);
        const { saleId } = attempts.find(result => result.saleId);
        assert.ok(saleId);
        assert.equal((await finalize(id, { db })).skipped, true);
        const [sale] = await db.$queryRaw`SELECT "duplicateConfirmed" FROM "Sale" WHERE id=${saleId}`;
        assert.equal(sale.duplicateConfirmed, confirmed, method);
        const audit = await db.$queryRaw`SELECT "relatedSaleId","eventType","actorId","clientTransactionId","saleFingerprint"
          FROM "PosSaleSafetyAudit" WHERE "companyId"='c' AND "storeId"='s' AND "saleId"=${saleId}`;
        assert.deepEqual(audit, confirmed ? [{
          relatedSaleId: previous, eventType: "DUPLICATE_CONFIRMED", actorId: "cashier",
          clientTransactionId: id, saleFingerprint: "fingerprint"
        }] : []);
        previous = saleId;
      }
    }
    const [counts] = await db.$queryRaw`SELECT (SELECT count(*)::int FROM "Sale") sales,
      (SELECT count(*)::int FROM "Payment") payments, (SELECT count(*)::int FROM "StoreTransaction") ledger,
      (SELECT count(*)::int FROM "PosSaleSafetyAudit") confirmations`;
    assert.deepEqual(counts, { sales: 4, payments: 4, ledger: 4, confirmations: 2 });
  } finally {
    await db.$disconnect();
    try { await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
    finally { await admin.$disconnect(); }
  }
});
