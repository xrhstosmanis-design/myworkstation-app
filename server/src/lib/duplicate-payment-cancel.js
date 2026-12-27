import crypto from 'node:crypto';
import {z} from 'zod';
import {assertCreditCashUnlinked} from './supplier-credit-cash.js';
import {canCorrectIntoClosedShift} from './payment-method-correction.js';

// 02/12/2026 (Διαδόχου, ΑΛΦΑ 7301ΛΝ 000069640, 44,18 €): the night shift paid the
// invoice and the morning shift recorded the same paper again as an advance. The
// money left once, so the second shift closed with a surplus. Reversal needs an
// OPEN shift, so the second record could never be voided. Counted cash never changes.
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const cents=v=>Math.round(Number(v)*100);
const WINDOW_DAYS=7;
export const duplicatePaymentCancelSchema=z.object({
 originalTransactionId:z.string().trim().min(1).max(180),
 expectedAmount:z.coerce.number().finite().positive(),
 expectedVariance:z.coerce.number().finite(),
 reason:z.string().trim().min(5).max(500),
 idempotencyKey:z.string().trim().min(8).max(120).regex(/^[A-Za-z0-9_-]+$/)
}).strict();

function access(user){
 // Stored close figures change: owner level only, never delegated staff.
 if(!user||user.staffAccess===true||!canCorrectIntoClosedShift(user))fail(403,'Διπλή πληρωμή σε κλειστή βάρδια ακυρώνει μόνο ο ιδιοκτήτης.');
}

// A cash advance without any invoice, in a closed shift, next to another live payment
// of the same store, supplier and amount that does carry the invoice.
const pairs=(db,scope,{transactionId=null,originalId=null,days=62}={})=>db.$queryRaw`
 SELECT t."id",t."amount",t."supplierId",t."supplierName",t."occurredAt",t."actorName",t."attachmentData" IS NOT NULL AS "hasAttachment",ss."id" AS "settlementId",
  s."id" AS "sessionId",s."terminalPos",s."openedAt",s."closedAt",s."openedByName",s."expenses",s."expectedOperational",s."actualOperational",s."variance",
  p."id" AS "originalId",p."occurredAt" AS "originalAt",p."actorName" AS "originalActor",p."invoiceDocumentNumber" AS "invoiceNumber"
 FROM "StoreTransaction" t
 JOIN "SupplierPaymentSettlement" ss ON ss."transactionId"=t."id" AND ss."companyId"=t."companyId" AND ss."storeId"=t."storeId" AND ss."status"<>'CANCELLED'
 JOIN "CashShiftSession" s ON s."id"=t."sessionId" AND s."companyId"=t."companyId" AND s."storeId"=t."storeId" AND s."status"='CLOSED'
 JOIN "StoreTransaction" p ON p."companyId"=t."companyId" AND p."storeId"=t."storeId" AND p."supplierId"=t."supplierId" AND p."id"<>t."id"
  AND p."type"='SUPPLIER_PAYMENT' AND p."reversedAt" IS NULL AND p."amount"=t."amount" AND COALESCE(p."invoiceDocumentNumber",'')<>''
  AND p."occurredAt" BETWEEN t."occurredAt"-make_interval(days=>${WINDOW_DAYS}::int) AND t."occurredAt"+make_interval(days=>${WINDOW_DAYS}::int)
 WHERE t."companyId"=${scope.companyId} AND t."storeId"=${scope.storeId} AND t."type"='SUPPLIER_PAYMENT' AND t."reversedAt" IS NULL AND t."amount">0
  AND t."paymentMethod"='CASH_SHIFT' AND t."subtractFromShift"=true AND COALESCE(t."invoiceDocumentNumber",'')=''
  AND (${transactionId}::text IS NULL OR t."id"=${transactionId}::text) AND (${originalId}::text IS NULL OR p."id"=${originalId}::text)
  AND t."occurredAt">=NOW()-make_interval(days=>${days}::int)
  AND s."expectedOperational" IS NOT NULL AND s."actualOperational" IS NOT NULL AND s."variance" IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM "SupplierPaymentAllocation" a WHERE a."settlementId"=ss."id" AND a."companyId"=ss."companyId")
  AND NOT EXISTS(SELECT 1 FROM "PurchaseDocument" d WHERE d."paymentTransactionId"=t."id" AND d."companyId"=t."companyId")
 ORDER BY t."occurredAt" DESC,p."occurredAt" LIMIT 100`;

const view=r=>({transactionId:r.id,amount:cents(r.amount)/100,supplierName:r.supplierName||null,occurredAt:r.occurredAt,actorName:r.actorName||null,hasAttachment:r.hasAttachment===true,
 original:{transactionId:r.originalId,occurredAt:r.originalAt,actorName:r.originalActor||null,invoiceNumber:r.invoiceNumber},
 shift:{sessionId:r.sessionId,terminalPos:r.terminalPos,openedByName:r.openedByName||null,openedAt:r.openedAt,closedAt:r.closedAt,varianceBefore:cents(r.variance)/100,varianceAfter:(cents(r.variance)-cents(r.amount))/100},
 // Without a matching surplus the money may really have left twice.
 warning:cents(r.variance)-cents(r.amount)<-1?'Η βάρδια δεν έχει ανάλογο περίσσευμα. Ίσως τα χρήματα δόθηκαν πράγματι δύο φορές.':null});

export async function duplicatePaymentCandidates(db,scope,{days=62}={}){
 access(scope.user);
 const span=Math.min(Math.max(Math.trunc(Number(days))||62,1),366);
 return {storeId:scope.storeId,days:span,items:(await pairs(db,scope,{days:span})).map(view)};
}

export async function cancelDuplicatePayment(db,scope,input){
 access(scope.user);
 const body=duplicatePaymentCancelSchema.parse(input),requestHash=crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
 return db.$transaction(async tx=>{
  const session=(await tx.$queryRaw`SELECT "sessionId" FROM "StoreTransaction" WHERE "id"=${scope.transactionId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId}`)[0];
  if(!session)fail(404,'Δεν βρέθηκε η πληρωμή σε αυτό το κατάστημα.');
  // Same lock order as other ledger writers: shift first, then the transactions.
  await tx.$queryRaw`SELECT "id" FROM "CashShiftSession" WHERE "id"=${session.sessionId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} FOR UPDATE`;
  await tx.$queryRaw`SELECT "id" FROM "StoreTransaction" WHERE "id"=ANY(${[scope.transactionId,body.originalTransactionId].sort()}::text[]) AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} ORDER BY "id" FOR UPDATE`;
  await tx.$queryRaw`SELECT "id" FROM "SupplierPaymentSettlement" WHERE "transactionId"=${scope.transactionId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} FOR UPDATE`;
  const previous=(await tx.$queryRaw`SELECT "id","actorId","details" FROM "StoreOperatorAudit" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "eventType"='SUPPLIER_DUPLICATE_PAYMENT_CANCELLED' AND "details"->>'transactionId'=${scope.transactionId} AND "details"->>'idempotencyKey'=${body.idempotencyKey} LIMIT 1`)[0];
  if(previous){
   if(previous.actorId!==scope.user.id||previous.details.requestHash!==requestHash)fail(409,'Το ίδιο αίτημα χρησιμοποιήθηκε με διαφορετικά στοιχεία.');
   return {ok:true,duplicate:true,correctionId:previous.id,...previous.details.result};
  }
  const row=(await pairs(tx,scope,{transactionId:scope.transactionId,originalId:body.originalTransactionId,days:366}))[0];
  if(!row)fail(409,'Η πληρωμή δεν είναι πλέον διπλή εγγραφή έναντι σε κλειστή βάρδια. Κάνε ανανέωση.');
  if(cents(row.amount)!==cents(body.expectedAmount)||cents(row.variance)!==cents(body.expectedVariance))fail(409,'Τα στοιχεία της πληρωμής ή της βάρδιας άλλαξαν. Κάνε ανανέωση.');
  await assertCreditCashUnlinked(tx,scope,row.id);
  const amount=cents(row.amount),note=`Διπλή εγγραφή του ${row.invoiceNumber}: ${body.reason}`,actorName=scope.user.fullName||'Χρήστης';
  const before={expenses:cents(row.expenses||0)/100,expectedOperational:cents(row.expectedOperational)/100,actualOperational:cents(row.actualOperational)/100,variance:cents(row.variance)/100};
  const after={expenses:(cents(row.expenses||0)-amount)/100,expectedOperational:(cents(row.expectedOperational)+amount)/100,actualOperational:before.actualOperational};
  after.variance=(cents(after.actualOperational)-cents(after.expectedOperational))/100;
  const reversed=await tx.$executeRaw`UPDATE "StoreTransaction" SET "reversedAt"=NOW(),"reversedBy"=${scope.user.id},"reversedByName"=${actorName},"reversalReason"=${note} WHERE "id"=${row.id} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "reversedAt" IS NULL`;
  const cancelled=await tx.$executeRaw`UPDATE "SupplierPaymentSettlement" SET "status"='CANCELLED',"reviewedBy"=${scope.user.id},"reviewedAt"=NOW(),"reviewNote"=${note} WHERE "id"=${row.settlementId} AND "companyId"=${scope.companyId} AND "status"<>'CANCELLED'`;
  const changed=await tx.$executeRaw`UPDATE "CashShiftSession" SET "expenses"=${after.expenses},"expectedOperational"=${after.expectedOperational},"variance"=${after.variance},"updatedAt"=NOW() WHERE "id"=${row.sessionId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "status"='CLOSED'`;
  if([reversed,cancelled,changed].some(count=>Number(count)!==1))fail(409,'Η πληρωμή άλλαξε. Κάνε ανανέωση.');
  const correctionId=crypto.randomUUID();
  const result={transactionId:row.id,originalTransactionId:row.originalId,storeId:scope.storeId,amount:amount/100,invoiceNumber:row.invoiceNumber,sessionId:row.sessionId,terminalPos:row.terminalPos,closedShift:{before,after}};
  const details={...result,settlementId:row.settlementId,supplierId:row.supplierId,supplierName:row.supplierName,actorName,reason:body.reason,idempotencyKey:body.idempotencyKey,requestHash,result};
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${correctionId},${scope.companyId},${scope.storeId},${scope.user.operatorId||scope.user.id},${scope.user.id},'SUPPLIER_DUPLICATE_PAYMENT_CANCELLED',${JSON.stringify(details)}::jsonb)`;
  return {ok:true,correctionId,...result};
 });
}

// POS / BackOffice: an advance equal to a payment just recorded with its invoice is
// almost always the same paper again. The user may still confirm it is a second payment.
export const DUPLICATE_PAYMENT_PREFIX='Πιθανή διπλή πληρωμή';
export async function assertAdvanceNotDuplicate(tx,{companyId,storeId,supplierId,amount,paidAt}){
 const row=(await tx.$queryRaw`SELECT "invoiceDocumentNumber","actorName",to_char("occurredAt" AT TIME ZONE 'Europe/Athens','DD/MM HH24:MI') AS "at" FROM "StoreTransaction"
  WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "supplierId"=${supplierId} AND "type"='SUPPLIER_PAYMENT' AND "reversedAt" IS NULL
   AND "amount"=${amount} AND COALESCE("invoiceDocumentNumber",'')<>'' AND "occurredAt" BETWEEN ${paidAt}::timestamptz-INTERVAL '3 days' AND ${paidAt}::timestamptz+INTERVAL '3 days'
  ORDER BY "occurredAt" DESC LIMIT 1`)[0];
 if(row)fail(409,`${DUPLICATE_PAYMENT_PREFIX}: το ${row.invoiceDocumentNumber} πληρώθηκε ήδη στις ${row.at} (${row.actorName||'—'}) με το ίδιο ποσό.`);
}
