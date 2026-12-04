import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import vm from "node:vm";
import { recordShiftCashTransfer, shiftCashTransferSchema, isShiftCashTransfer, readShiftCashTransfers } from "../src/lib/shift-cash-transfer.js";

const operator = { id: "sender", companyId: "company", storeId: "store", fullName: "Sender", tokenType: "STORE_OPERATOR", role: "EMPLOYEE", permissions: ["TRANSFER_AMOUNT"] };
const body = { sessionId: "a", destinationSessionId: "b", amount: 30, reason: "Παράδοση μετρητών", idempotencyKey: "shift-transfer-first" };
test("shift transfer validates distinct endpoints, cents and fresh authorization without admitting owner IN", async () => {
  for (const change of [{ destinationSessionId: "a" }, { amount: 0.001 }, { amount: -1 }, { reason: " " }]) assert.equal(shiftCashTransferSchema.safeParse({ ...body, ...change }).success, false);
  for (const user of [{ ...operator, permissions: [] }, { ...operator, storeId: "foreign" }, { ...operator, tokenType: undefined }]) {
    await assert.rejects(recordShiftCashTransfer({}, { user, storeId: "store", terminalPos: "A", body }), { status: 403 });
  }
  const source = fs.readFileSync(new URL("../src/middleware/auth.js", import.meta.url), "utf8");
  const start = source.indexOf("function enforceStorePaymentPermissions("), end = source.indexOf("function enforceStorePosPermissions(", start);
  const guard = vm.runInNewContext(`(${source.slice(start, end).trim()})`);
  const req = { method: "POST", originalUrl: "/api/transactions/stores/store/shift-cash-transfer", body };
  let status; const res = { status(value) { status = value; return this; }, json() { return this; } };
  assert.equal(guard(req, res, []), false); assert.equal(status, 403);
  assert.equal(guard(req, res, ["TRANSFER_AMOUNT"]), true);
  req.originalUrl = "/api/transactions/stores/store/cash-transfer"; req.body = { direction: "IN" };
  assert.equal(guard(req, res, ["TRANSFER_AMOUNT"]), false);
});

const isolated = (() => { try { const u = new URL(process.env.DATABASE_URL); return process.env.NODE_ENV === "test" && ["localhost", "127.0.0.1", "postgres"].includes(u.hostname) && /test/i.test(u.pathname); } catch { return false; } })();
test("PostgreSQL paired transfers conserve cash, isolate destinations and serialize concurrent withdrawals", { skip: !isolated }, async () => {
  const { PrismaClient } = await import("@prisma/client");
  const admin = new PrismaClient(), schema = `shift_transfer_${crypto.randomUUID().replaceAll("-", "")}`;
  const url = new URL(process.env.DATABASE_URL); url.searchParams.set("schema", schema);
  const db = new PrismaClient({ datasourceUrl: url.toString() });
  try {
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await db.$executeRawUnsafe(`CREATE TABLE "CashShiftSession"("id" text primary key,"companyId" text,"storeId" text,"terminalPos" text,"status" text,"openingOperational" numeric,"shiftLabel" text default 'Βάρδια')`);
    await db.$executeRawUnsafe('CREATE TABLE "StoreTransaction"("id" text primary key,"companyId" text,"storeId" text,"sessionId" text,"type" text,"amount" numeric,"description" text,"subtractFromShift" boolean,"paymentMethod" text,"actorId" text,"actorName" text,"reversedAt" timestamp,"occurredAt" timestamp default current_timestamp)');
    await db.$executeRawUnsafe(`INSERT INTO "CashShiftSession" ("id","companyId","storeId","terminalPos","status","openingOperational") VALUES ('a','company','store','A','OPEN',100),('b','company','store','B','OPEN',0),('c','company','store','C','OPEN',50),('closed','company','store','D','CLOSED',0),('foreign-store','company','other','X','OPEN',0),('foreign-company','other','store','X','OPEN',0)`);
    const run = (change = {}, user = operator, terminalPos = "A") => recordShiftCashTransfer(db, { user, storeId: "store", terminalPos, body: { ...body, ...change } });
    const first = await run(); assert.equal(first.duplicate, false); assert.equal(first.transactions.length, 2);
    assert.ok(first.transactions.every(isShiftCashTransfer));
    assert.equal(first.transactions.find(row => row.type === "TRANSFER_OUT").sessionId, "a");
    assert.equal(first.transactions.find(row => row.type === "TRANSFER_AMOUNT").sessionId, "b");
    assert.ok(first.transactions.every(row => row.subtractFromShift === false && row.paymentMethod === "CASH_SHIFT" && Number(row.amount) === 30));
    assert.deepEqual((await run()).transactions.map(row => row.id).sort(), first.transactions.map(row => row.id).sort());
    for (const change of [{ amount: 31 }, { destinationSessionId: "c" }, { reason: "Άλλη αιτιολογία" }]) await assert.rejects(run(change), { status: 409 });
    for (const destinationSessionId of ["closed", "foreign-store", "foreign-company", "missing"]) await assert.rejects(run({ destinationSessionId, idempotencyKey: `invalid-${destinationSessionId}` }), { status: 409 });
    await assert.rejects(run({ idempotencyKey: "wrong-terminal" }, operator, "C"), { status: 409 });
    await assert.rejects(run({ idempotencyKey: "wrong-company" }, { ...operator, companyId: "other" }), { status: 409 });
    assert.equal((await db.$queryRaw`SELECT * FROM "StoreTransaction"`).length, 2);

    // Two distinct sources deliver to a third shift; only a real payment is an expense.
    await run({ sessionId: "c", amount: 20, idempotencyKey: "second-source" }, { ...operator, id: "second" }, "C");
    await db.$executeRawUnsafe(`INSERT INTO "StoreTransaction" ("id","companyId","storeId","sessionId","type","amount","subtractFromShift") VALUES ('payment','company','store','b','OTHER_EXPENSE',10,true)`);
    const [received] = await db.$queryRaw`SELECT COUNT(*) AS count,SUM("amount") AS amount FROM "StoreTransaction" WHERE "sessionId"='b' AND "type"='TRANSFER_AMOUNT'`;
    assert.equal(Number(received.count), 2); assert.equal(Number(received.amount), 50);
    const routeSource = fs.readFileSync(new URL("../src/routes/cash-control.js", import.meta.url), "utf8"), totalsStart = routeSource.indexOf("async function authoritativeShiftTotals("), totalsEnd = routeSource.indexOf("async function existingAuditTables(", totalsStart);
    const totals = vm.runInNewContext(`(${routeSource.slice(totalsStart, totalsEnd).trim()})`, { money: value => Number(value || 0) });
    const recipientRows=await readShiftCashTransfers(db,{companyId:"company",storeId:"store",sessionId:"b"});
    assert.equal(recipientRows.length,2);assert.deepEqual(recipientRows.map(row=>row.counterpartTerminalPos).sort(),["A","C"]);
    assert.ok(recipientRows.every(row=>row.actorId!=="recipient"&&row.sessionId==="b"));
    assert.deepEqual(await readShiftCashTransfers(db,{companyId:"company",storeId:"other",sessionId:"b"}),[]);
    const b = await totals(db, "company", "store", "b"); assert.equal(b.transferIn, 50); assert.equal(b.expenses, 10); assert.equal(b.cashSales, 0);
    const expression = routeSource.match(/const expected=(session\.openingOperational[^;]+);/)[1];
    assert.equal(vm.runInNewContext(`(session,ledger)=>(${expression})`)({ openingOperational: 0 }, b), 40);
    const concurrent = await Promise.allSettled([run({ amount: 50, idempotencyKey: "concurrent-one" }), run({ amount: 50, idempotencyKey: "concurrent-two" })]);
    assert.equal(concurrent.filter(row => row.status === "fulfilled").length, 1);
    assert.equal(concurrent.find(row => row.status === "rejected").reason.status, 409);
    // Reciprocal transfers lock the same endpoints in the same order.
    await Promise.all([run({ amount: 1, idempotencyKey: "reciprocal-a" }), run({ sessionId: "b", destinationSessionId: "a", amount: 1, idempotencyKey: "reciprocal-b" }, { ...operator, id: "recipient" }, "B")]);
    const [conservation] = await db.$queryRaw`SELECT SUM(CASE WHEN "type"='TRANSFER_AMOUNT' THEN "amount" WHEN "type"='TRANSFER_OUT' THEN -"amount" ELSE 0 END) AS net FROM "StoreTransaction"`;
    assert.equal(Number(conservation.net), 0);
    await db.$executeRaw`UPDATE "CashShiftSession" SET "status"='CLOSED' WHERE "id" IN ('a','b')`;
    assert.equal((await run()).duplicate, true);
    await assert.rejects(run({ idempotencyKey: "after-close-new" }), { status: 409 });
    const rows = await db.$queryRaw`SELECT * FROM "StoreTransaction" WHERE "id" LIKE 'shift-cash-transfer-%'`;
    assert.equal(rows.length, 10); assert.ok(rows.every(row => row.companyId === "company" && row.storeId === "store"));
    const [control] = await db.$queryRaw`SELECT "openingOperational" FROM "CashShiftSession" WHERE "id"='c'`; assert.equal(Number(control.openingOperational), 50);
  } finally { await db.$disconnect(); await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await admin.$disconnect(); }
});
