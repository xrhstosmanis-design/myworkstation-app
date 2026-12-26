import {z} from "zod";
import {assertPurchasesNotCancelled} from "./cancelled-purchase-source.js";

// A supplier balance adjustment only changed the total balance, so the invoices it
// covered (e.g. paid before the program started) stayed open and could be paid again.
// This link says which invoices an adjustment closes. It never changes an amount.
export const supplierAdjustmentSettlementTable=`CREATE TABLE IF NOT EXISTS "SupplierAdjustmentSettlement" (
    "adjustmentId" TEXT NOT NULL,"purchaseDocumentId" TEXT NOT NULL,"companyId" TEXT NOT NULL,
    "amount" NUMERIC(14,2) NOT NULL CHECK ("amount">0),"createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY ("adjustmentId","purchaseDocumentId"))`;
export const supplierAdjustmentSettlementIndex=`CREATE INDEX IF NOT EXISTS "SupplierAdjustmentSettlement_document_idx" ON "SupplierAdjustmentSettlement" ("companyId","purchaseDocumentId")`;

const cents=value=>Math.round(Number(value||0)*100);
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const euro=value=>(value/100).toFixed(2).replace(".",",")+" €";
export const settlementDocumentIds=z.array(z.string().trim().min(1).max(180)).min(1).max(200);

export async function hasAdjustmentSettlements(db){
  const [row]=await db.$queryRaw`SELECT to_regclass('"SupplierAdjustmentSettlement"') IS NOT NULL AS "ready"`;
  return row?.ready===true;
}

/** Cents of one invoice that a balance adjustment has already closed. */
export async function adjustmentSettledCents(db,companyId,purchaseDocumentId){
  if(!await hasAdjustmentSettlements(db))return 0;
  const [row]=await db.$queryRaw`SELECT COALESCE(SUM("amount"),0) AS amount FROM "SupplierAdjustmentSettlement" WHERE "companyId"=${companyId} AND "purchaseDocumentId"=${purchaseDocumentId}`;
  return cents(row?.amount);
}

/** Closes whole invoices with a negative adjustment; must run inside a transaction. */
export async function settleInvoicesWithAdjustment(tx,{companyId,supplierId,adjustmentId,documentIds,actorId}){
  const ids=[...new Set(settlementDocumentIds.parse(documentIds))].sort();
  // Same lock order as the payment writers: the invoices first.
  const documents=await tx.$queryRaw`
    SELECT "id","documentNumber","totalGross" FROM "PurchaseDocument"
    WHERE "companyId"=${companyId} AND "supplierId"=${supplierId} AND "id"=ANY(${ids}::text[])
      AND "documentType"<>'CREDIT_NOTE' AND "paymentTransactionId" IS NULL
      AND ("settlementMode"='CREDIT' AND "status" IN ('DRAFT','APPROVED') OR "settlementMode" IS NULL AND "status"='APPROVED')
    ORDER BY "id" FOR UPDATE`;
  if(documents.length!==ids.length)fail(409,"Κάποιο τιμολόγιο δεν είναι πλέον ανοιχτό για αυτόν τον προμηθευτή. Ανανέωσε.");
  await assertPurchasesNotCancelled(tx,companyId,ids);
  const [adjustment]=await tx.$queryRaw`SELECT "id","amount" FROM "SupplierBalanceAdjustment" WHERE "id"=${adjustmentId} AND "companyId"=${companyId} AND "supplierId"=${supplierId} FOR UPDATE`;
  if(!adjustment)fail(404,"Δεν βρέθηκε η διόρθωση υπολοίπου.");
  if(cents(adjustment.amount)>=0)fail(400,"Μόνο αρνητική διόρθωση (μείωση οφειλής) κλείνει τιμολόγια.");
  const [credits]=await tx.$queryRaw`SELECT to_regclass('"SupplierTurnoverCreditAllocation"') IS NOT NULL AS "ready"`;
  const [linked]=await tx.$queryRaw`SELECT COALESCE(SUM("amount"),0) AS amount FROM "SupplierAdjustmentSettlement" WHERE "companyId"=${companyId} AND "adjustmentId"=${adjustmentId}`;
  const open=[];
  for(const document of documents){
    const [paid]=await tx.$queryRaw`SELECT COALESCE(SUM(a."amount"),0) AS amount FROM "SupplierPaymentAllocation" a
      JOIN "SupplierPaymentSettlement" ss ON ss."id"=a."settlementId" AND ss."companyId"=a."companyId"
      JOIN "StoreTransaction" t ON t."id"=ss."transactionId" AND t."companyId"=ss."companyId"
      WHERE a."companyId"=${companyId} AND a."purchaseDocumentId"=${document.id} AND ss."status"<>'CANCELLED' AND t."reversedAt" IS NULL`;
    const [credited]=credits?.ready?await tx.$queryRaw`SELECT COALESCE(SUM("amount"),0) AS amount FROM "SupplierTurnoverCreditAllocation" WHERE "companyId"=${companyId} AND "purchaseDocumentId"=${document.id}`:[];
    const outstanding=cents(document.totalGross)-cents(paid?.amount)-cents(credited?.amount)-await adjustmentSettledCents(tx,companyId,document.id);
    if(outstanding<=0)fail(409,`Το τιμολόγιο ${document.documentNumber||document.id} είναι ήδη εξοφλημένο. Ανανέωσε.`);
    open.push({id:document.id,documentNumber:document.documentNumber,cents:outstanding});
  }
  const total=open.reduce((sum,row)=>sum+row.cents,0),available=-cents(adjustment.amount)-cents(linked.amount);
  // One cent per invoice absorbs four-decimal invoice totals.
  if(total>available+open.length)fail(409,`Τα τιμολόγια κάνουν ${euro(total)} και η διόρθωση καλύπτει ${euro(Math.max(0,available))}.`);
  for(const row of open)await tx.$executeRaw`INSERT INTO "SupplierAdjustmentSettlement" ("adjustmentId","purchaseDocumentId","companyId","amount","createdBy") VALUES (${adjustmentId},${row.id},${companyId},${row.cents/100},${actorId})`;
  return {settled:open.map(row=>({id:row.id,documentNumber:row.documentNumber,amount:row.cents/100})),remaining:Math.max(0,available-total)/100};
}

export async function listAdjustmentSettlements(db,{companyId,supplierId}){
  const [adjustments,links]=await Promise.all([
    db.$queryRaw`SELECT "id","amount","note","occurredAt" FROM "SupplierBalanceAdjustment" WHERE "companyId"=${companyId} AND "supplierId"=${supplierId} AND "amount"<0 ORDER BY "occurredAt" DESC LIMIT 100`,
    db.$queryRaw`SELECT l."adjustmentId",l."purchaseDocumentId",l."amount",d."documentNumber",d."documentDate" FROM "SupplierAdjustmentSettlement" l
      JOIN "SupplierBalanceAdjustment" a ON a."id"=l."adjustmentId" AND a."companyId"=l."companyId"
      JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId" AND d."companyId"=l."companyId"
      WHERE l."companyId"=${companyId} AND a."supplierId"=${supplierId} ORDER BY d."documentDate",d."id"`
  ]);
  return adjustments.map(row=>{
    const invoices=links.filter(link=>link.adjustmentId===row.id).map(link=>({id:link.purchaseDocumentId,documentNumber:link.documentNumber,documentDate:link.documentDate,amount:Number(link.amount)}));
    const remaining=-cents(row.amount)-invoices.reduce((sum,item)=>sum+cents(item.amount),0);
    return {...row,amount:Number(row.amount),invoices,remaining:Math.max(0,remaining)/100};
  });
}

export async function unlinkAdjustmentInvoice(db,{companyId,supplierId,adjustmentId,documentId}){
  const removed=await db.$executeRaw`DELETE FROM "SupplierAdjustmentSettlement" l USING "SupplierBalanceAdjustment" a
    WHERE l."adjustmentId"=${adjustmentId} AND l."purchaseDocumentId"=${documentId} AND l."companyId"=${companyId}
      AND a."id"=l."adjustmentId" AND a."companyId"=l."companyId" AND a."supplierId"=${supplierId}`;
  if(!removed)fail(404,"Δεν βρέθηκε η σύνδεση.");
}
