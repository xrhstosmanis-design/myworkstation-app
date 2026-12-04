import crypto from "node:crypto";
import { z } from "zod";
import { assertCashTransferAccess, cashTransferSchema } from "./store-cash-transfer.js";

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
export const shiftCashTransferSchema = cashTransferSchema.omit({ direction: true }).extend({
  destinationSessionId: z.string().trim().min(1).max(180)
}).refine(value => value.sessionId !== value.destinationSessionId, "Επίλεξε διαφορετική ενεργή βάρδια παραλαβής.");
export const isShiftCashTransfer = row => /^shift-cash-transfer-[a-f0-9]{64}-(out|in)$/.test(String(row?.id || ""));

// Paired ledger posting only: no sale, expense, stock or opening-balance mutation.
export async function recordShiftCashTransfer(db, { user, storeId, terminalPos, body }) {
  assertCashTransferAccess(user, "OUT", storeId);
  const input = shiftCashTransferSchema.parse(body);
  const domain = JSON.stringify([user.companyId, storeId, terminalPos, user.id, input.idempotencyKey]);
  const prefix = `shift-cash-transfer-${crypto.createHash("sha256").update(domain).digest("hex")}`;
  const ids = [`${prefix}-out`, `${prefix}-in`];
  const description = `Μεταφορά μεταξύ βαρδιών · ${input.reason}`;
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT (pg_advisory_xact_lock(hashtextextended(${domain},0)) IS NULL) AS locked`;
    const prior = await tx.$queryRaw`SELECT * FROM "StoreTransaction" WHERE "id"=ANY(${ids}::text[]) AND "companyId"=${user.companyId} AND "storeId"=${storeId}`;
    if (prior.length) {
      const outgoing = prior.find(row => row.id === ids[0]), incoming = prior.find(row => row.id === ids[1]);
      if (!outgoing || !incoming || outgoing.type !== "TRANSFER_OUT" || incoming.type !== "TRANSFER_AMOUNT" ||
        outgoing.sessionId !== input.sessionId || incoming.sessionId !== input.destinationSessionId ||
        [outgoing, incoming].some(row => Number(row.amount) !== input.amount || row.description !== description || row.reversedAt)) {
        fail(409, "Το ίδιο αίτημα μεταφοράς έχει διαφορετικά στοιχεία ή δεν είναι ακέραιο.");
      }
      return { transactions: [outgoing, incoming], duplicate: true };
    }
    const sessionIds = [input.sessionId, input.destinationSessionId];
    // Both endpoints are locked in the same order, including reciprocal transfers.
    const sessions = await tx.$queryRaw`SELECT "id","terminalPos","openingOperational" FROM "CashShiftSession" WHERE "id"=ANY(${sessionIds}::text[]) AND "companyId"=${user.companyId} AND "storeId"=${storeId} AND "status"='OPEN' ORDER BY "id" FOR UPDATE`;
    const source = sessions.find(row => row.id === input.sessionId);
    if (sessions.length !== 2 || !source || source.terminalPos !== terminalPos) fail(409, "Οι δύο βάρδιες πρέπει να είναι ενεργές στο ίδιο κατάστημα και η αποστολή να γίνεται από το τρέχον ταμείο.");
    const [balance] = await tx.$queryRaw`SELECT COALESCE(SUM(CASE WHEN "type" IN ('SALE_CASH','CUSTOMER_RECEIPT_CASH','TRANSFER_AMOUNT') THEN "amount" WHEN "type"='TRANSFER_OUT' OR ("type" IN ('SUPPLIER_PAYMENT','OTHER_EXPENSE','BANK_DEPOSIT') AND "subtractFromShift"=true) THEN -"amount" ELSE 0 END),0) AS "net" FROM "StoreTransaction" WHERE "companyId"=${user.companyId} AND "storeId"=${storeId} AND "sessionId"=${input.sessionId} AND "reversedAt" IS NULL`;
    if (source.openingOperational == null || !Number.isFinite(Number(source.openingOperational)) || !Number.isFinite(Number(balance?.net))) fail(409, "Δεν επιβεβαιώθηκε το διαθέσιμο υπόλοιπο της βάρδιας.");
    if (Math.round((Number(source.openingOperational) + Number(balance.net)) * 100) < Math.round(input.amount * 100)) fail(409, "Το ποσό υπερβαίνει τα διαθέσιμα μετρητά της βάρδιας.");
    const transactions = await tx.$queryRaw`INSERT INTO "StoreTransaction" ("id","companyId","storeId","sessionId","type","amount","description","subtractFromShift","paymentMethod","actorId","actorName") VALUES
      (${ids[0]},${user.companyId},${storeId},${input.sessionId},'TRANSFER_OUT',${input.amount},${description},false,'CASH_SHIFT',${user.id},${user.fullName || "Χρήστης"}),
      (${ids[1]},${user.companyId},${storeId},${input.destinationSessionId},'TRANSFER_AMOUNT',${input.amount},${description},false,'CASH_SHIFT',${user.id},${user.fullName || "Χρήστης"}) RETURNING *`;
    return { transactions, duplicate: false };
  });
}

// The caller binds sessionId to its authorized selected active terminal.
export async function readShiftCashTransfers(db,{companyId,storeId,sessionId}) {
  const rows=await db.$queryRaw`SELECT t."id",t."sessionId",t."type",t."amount",t."description",t."actorId",t."actorName",t."occurredAt",t."reversedAt",counterpart."terminalPos" AS "counterpartTerminalPos",counterpart."shiftLabel" AS "counterpartShiftLabel"
    FROM "StoreTransaction" t
    JOIN "StoreTransaction" peer ON peer."id"=regexp_replace(t."id",'-(out|in)$',CASE WHEN t."type"='TRANSFER_OUT' THEN '-in' ELSE '-out' END) AND peer."companyId"=t."companyId" AND peer."storeId"=t."storeId"
    JOIN "CashShiftSession" counterpart ON counterpart."id"=peer."sessionId" AND counterpart."companyId"=t."companyId" AND counterpart."storeId"=t."storeId"
    WHERE t."companyId"=${companyId} AND t."storeId"=${storeId} AND t."sessionId"=${sessionId} AND t."id" LIKE 'shift-cash-transfer-%' AND t."type" IN ('TRANSFER_AMOUNT','TRANSFER_OUT') ORDER BY t."occurredAt" DESC,t."id" DESC`;
  return rows.filter(isShiftCashTransfer);
}
