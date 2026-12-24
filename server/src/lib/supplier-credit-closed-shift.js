import crypto from 'node:crypto';
import {z} from 'zod';
import {applySupplierCreditCash,hasCreditCashProof} from './supplier-credit-cash.js';
import {canCorrectIntoClosedShift} from './payment-method-correction.js';

// 24/12/2026 (Ριζαρείου, COSMOS 1Μ00ΔΠ1-44199): the salesman took the invoice
// minus a credit note, but the shift closed before the credit was applied. The
// same single OFFSET movement of the POS is recorded in the CLOSED shift of the
// original payment. Counted cash never changes.
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const cents=v=>Math.round(Number(v)*100);
const MAX_DAYS=31;
const money=z.coerce.number().min(0).max(999999999).refine(v=>Number.isFinite(v)&&Math.abs(v*100-cents(v))<.00001);
export const closedShiftCreditSchema=z.object({
 supplierId:z.string().min(1).max(180),creditDocumentId:z.string().min(1).max(180),invoicePaymentId:z.string().min(1).max(180),sessionId:z.string().min(1).max(180),
 expectedCreditAmount:money,expectedCreditUpdatedAt:z.string().datetime(),expectedCreditVersion:z.string().regex(/^[a-f0-9]{32}$/),
 expectedPaymentAmount:money,expectedAppliedAmount:money,expectedVariance:z.coerce.number().finite(),
 reason:z.string().trim().min(5).max(500),idempotencyKey:z.string().trim().min(8).max(120).regex(/^[A-Za-z0-9_-]+$/)
}).strict();

function access(user){
 // The stored close figures change: owner level only, never delegated staff.
 if(!user||user.staffAccess===true||!canCorrectIntoClosedShift(user))fail(403,'Πιστωτικό σε κλειστή βάρδια περνάει μόνο ο ιδιοκτήτης.');
}
const uuidFrom=text=>{const h=crypto.createHash('sha256').update(text).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`};

// Open credit notes and the cash payments of closed shifts they may belong to.
export async function closedShiftCreditCandidates(db,scope,{days=14,creditDocumentId=null}={}){
 access(scope.user);
 const span=Math.min(Math.max(Math.trunc(Number(days))||14,1),62);
 const rows=await db.$queryRaw`SELECT c."id" AS "creditId",c."documentNumber" AS "creditNumber",c."documentDate" AS "creditDate",c."totalGross" AS "creditGross",c."updatedAt" AS "creditUpdatedAt",md5(row_to_json(c)::text) AS "creditVersion",
   c."supplierId",sup."name" AS "supplierName",t."id" AS "paymentId",t."amount",COALESCE((to_jsonb(t)->>'returnablePackagingOffset')::numeric,0) AS "empties",t."occurredAt",t."actorName",
   s."id" AS "sessionId",s."terminalPos",s."openedAt",s."closedAt",s."openedByName",s."expenses",s."expectedOperational",s."actualOperational",s."variance",
   (SELECT MIN(d."documentNumber") FROM "PurchaseDocument" d WHERE d."paymentTransactionId"=t."id" AND d."companyId"=t."companyId" AND d."documentType"='INVOICE') AS "invoiceNumber",
   (SELECT COALESCE(SUM(-o."amount"),0) FROM "StoreOperatorAudit" a JOIN "StoreTransaction" o ON o."id"=a."details"->>'transactionId' AND o."companyId"=a."companyId" AND o."storeId"=a."storeId" WHERE a."companyId"=${scope.companyId} AND a."storeId"=${scope.storeId} AND a."eventType"='SUPPLIER_CREDIT_CASH_APPLIED' AND a."details"->>'invoicePaymentId'=t."id" AND o."amount"<0 AND o."reversedAt" IS NULL) AS "applied"
  FROM "PurchaseDocument" c
  JOIN "Supplier" sup ON sup."id"=c."supplierId" AND sup."companyId"=c."companyId"
  JOIN "StoreTransaction" t ON t."companyId"=c."companyId" AND t."storeId"=c."storeId" AND t."supplierId"=c."supplierId"
  JOIN "CashShiftSession" s ON s."id"=t."sessionId" AND s."companyId"=t."companyId" AND s."storeId"=t."storeId"
  WHERE c."companyId"=${scope.companyId} AND c."storeId"=${scope.storeId} AND c."documentType"='CREDIT_NOTE' AND c."status" IN ('DRAFT','APPROVED') AND c."totalGross">0
   AND c."paymentTransactionId" IS NULL AND COALESCE(c."settlementMode",'')<>'PAID' AND (${creditDocumentId}::text IS NULL OR c."id"=${creditDocumentId}::text)
   AND NOT EXISTS (SELECT 1 FROM "SupplierTurnoverCreditAllocation" x WHERE x."companyId"=c."companyId" AND x."creditDocumentId"=c."id")
   AND NOT EXISTS (SELECT 1 FROM "SupplierPaymentAllocation" x JOIN "SupplierPaymentSettlement" y ON y."id"=x."settlementId" AND y."companyId"=x."companyId" WHERE x."companyId"=c."companyId" AND x."purchaseDocumentId"=c."id" AND y."status"<>'CANCELLED')
   AND t."type"='SUPPLIER_PAYMENT' AND t."amount">0 AND t."subtractFromShift"=true AND t."reversedAt" IS NULL AND t."occurredAt">=NOW()-make_interval(days=>${span}::int)
   AND t."occurredAt">=c."documentDate"-INTERVAL '3 hours' AND t."occurredAt"<c."documentDate"+make_interval(days=>${MAX_DAYS+1}::int)
   AND s."status"='CLOSED' AND s."expectedOperational" IS NOT NULL AND s."actualOperational" IS NOT NULL AND s."variance" IS NOT NULL
   AND EXISTS (SELECT 1 FROM "PurchaseDocument" d WHERE d."paymentTransactionId"=t."id" AND d."companyId"=t."companyId" AND d."storeId"=t."storeId" AND d."supplierId"=t."supplierId" AND d."documentType"='INVOICE' AND d."status" IN ('DRAFT','APPROVED') AND ROUND(d."totalGross"::numeric,2)=ROUND(t."amount"::numeric+COALESCE((to_jsonb(t)->>'returnablePackagingOffset')::numeric,0),2))
  ORDER BY t."occurredAt" DESC,c."id",t."id" LIMIT 200`;
 const items=[],proofs=new Map();
 for(const r of rows){
  const credit=cents(r.creditGross),paid=cents(r.amount),used=cents(r.applied);
  if(credit>paid-used||cents(r.empties)===credit)continue;
  if(!proofs.has(r.creditId))proofs.set(r.creditId,await hasCreditCashProof(db,scope,(await db.$queryRaw`SELECT * FROM "PurchaseDocument" WHERE "id"=${r.creditId} AND "companyId"=${scope.companyId}`)[0]));
  if(!proofs.get(r.creditId))continue;
  const varianceAfter=(cents(r.variance)-credit)/100;
  items.push({supplierId:r.supplierId,supplierName:r.supplierName,creditDocumentId:r.creditId,creditNumber:r.creditNumber,creditDate:r.creditDate,creditAmount:credit/100,creditUpdatedAt:r.creditUpdatedAt,creditVersion:r.creditVersion,
   invoicePaymentId:r.paymentId,invoiceNumber:r.invoiceNumber,paymentAmount:paid/100,empties:cents(r.empties)/100,appliedAmount:used/100,netCash:(paid-used-credit)/100,occurredAt:r.occurredAt,actorName:r.actorName||null,
   shift:{sessionId:r.sessionId,terminalPos:r.terminalPos,openedByName:r.openedByName||null,openedAt:r.openedAt,closedAt:r.closedAt,varianceBefore:cents(r.variance)/100,varianceAfter},
   warning:varianceAfter<-0.009?'Μετά τη διόρθωση η βάρδια βγάζει έλλειμμα. Έλεγξε ότι ο πωλητής πήρε πράγματι λιγότερα μετρητά.':null});
 }
 return {storeId:scope.storeId,days:span,items};
}

export async function applyCreditToClosedShift(db,scope,input){
 access(scope.user);
 const {sessionId,expectedVariance,idempotencyKey,...body}=closedShiftCreditSchema.parse(input);
 return applySupplierCreditCash(db,{...scope,closedShift:{sessionId,expectedVariance,maxDays:MAX_DAYS}},{...body,type:'SUPPLIER_PAYMENT',paymentSource:'CASH_SHIFT',mode:'OFFSET',confirmOriginal:true,
  idempotencyKey:uuidFrom(`${scope.companyId}:${scope.storeId}:${scope.user.id}:${idempotencyKey}`)});
}
