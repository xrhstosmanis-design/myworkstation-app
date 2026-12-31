import {lineEvidenceCandidates,assertNoLineEvidenceDuplicate} from "./invoice-line-evidence.js";
import {assertNotCombinedInvoices} from "./invoice-combined-duplicate.js";
import {acknowledgedDuplicates} from "./invoice-not-duplicate.js";
import {findManualDuplicate,manualDuplicateError} from "./invoice-manual-duplicate.js";
import crypto from "node:crypto";
import {assertReusableInvoicePayment} from "./invoice-payment-reuse.js";

const error=(message,code="INVOICE_RECONCILIATION_REQUIRED")=>Object.assign(new Error(message),{status:409,code});
const tax=value=>String(value||"").replace(/\D/g,"");
const day=value=>value?new Date(value).toISOString().slice(0,10):"";
const amount=value=>Number(value||0);
const round=value=>Math.round((value+Number.EPSILON)*100)/100;
const schemas=new WeakMap();
const LATIN_TO_GREEK={A:"Α",B:"Β",E:"Ε",H:"Η",I:"Ι",K:"Κ",M:"Μ",N:"Ν",O:"Ο",P:"Ρ",T:"Τ",X:"Χ",Y:"Υ",Z:"Ζ"};
export function invoiceNumberParts(value){
 const text=String(value||"").normalize("NFD").replace(/\p{M}/gu,"").trim().toUpperCase();
 const match=text.match(/^(.*?)(\d+)\s*$/);
 if(!match)return {series:"",number:""};
 // Printed series often use Latin look-alikes (B 9605 on the paper, Β 9605
 // in myDATA). Compare the series in one script so the same printed series
 // is one identity everywhere (stricter duplicate checks, exact myDATA match).
 const series=match[1].replace(/[ABEHIKMNOPTXYZ]/g,c=>LATIN_TO_GREEK[c]).replace(/[^A-ZΑ-Ω0-9]/g,"");
 // OCR can render the final Latin X in this printed series as Greek Χ.
 return {series:series==="ΑΝΕΥX"?"ΑΝΕΥΧ":series,number:match[2].replace(/^0+(?=\d)/,"")};
}
export function sameInvoiceNumber(value,series,number){
 const left=invoiceNumberParts(value),right=invoiceNumberParts([series,number].filter(Boolean).join(" "));
 return Boolean(left.number&&left.number===right.number&&(!left.series||left.series===right.series));
}
// A warning may cross supplier identities; automatic reuse must never do so.
// Require the complete series/number, issue day, type and a corroborating total.
export function sameInvoiceIdentityForReview(left,right){
 const a=invoiceNumberParts(left.documentNumber),b=invoiceNumberParts(right.documentNumber);
 const grossA=amount(left.totalGross),grossB=amount(right.totalGross);
 return Boolean(a.number&&a.number===b.number&&a.series===b.series&&day(left.documentDate)&&day(left.documentDate)===day(right.documentDate)
  &&left.documentType===right.documentType&&Number.isFinite(grossA)&&Number.isFinite(grossB)&&grossA>0&&grossB>0&&Math.abs(grossA-grossB)<=.050001);
}
// Receipt evidence is deliberately weaker than invoice identity. It can only
// hold creation/posting for original review, never authorize automatic reuse.
export function sameSupplierReceiptForReview(left,right){
 const a=amount(left.totalGross),b=amount(right.totalGross);
 return Boolean(tax(left.supplierTaxId)&&tax(left.supplierTaxId)===tax(right.supplierTaxId)
  &&day(left.documentDate)&&day(left.documentDate)===day(right.documentDate)
  &&left.documentType&&left.documentType===right.documentType
  &&Number.isFinite(a)&&Number.isFinite(b)&&a>0&&b>0&&Math.abs(a-b)<=.050001);
}
// 26/12/2026: ίδιος αριθμός, ημέρα, τύπος και ποσό σε δύο καρτέλες προμηθευτή (OHONOS χωρίς ΑΦΜ, ΜΟΥΧΑΛΗΣ με λάθος ΑΦΜ)
// ή με άλλη ανάγνωση της σειράς (ΤΛΔΑ/ΤΛΑ, 01 166478/166478). Μόνο για έλεγχο, ποτέ για αυτόματη ένωση.
// Άλλη τυπωμένη σειρά (505 / 506) είναι άλλο τιμολόγιο· η μία σειρά πρέπει να λείπει ή να είναι ελλιπής ανάγνωση της άλλης.
const seriesReadingOf=(left,right)=>{const [short,long]=left.length<=right.length?[left,right]:[right,left];let i=0;for(const c of long)if(c===short[i])i++;return i===short.length};
export function sameNumberReceiptForReview(left,right){
 const a=invoiceNumberParts(left.documentNumber),b=invoiceNumberParts(right.documentNumber);
 const grossA=amount(left.totalGross),grossB=amount(right.totalGross);
 return Boolean(a.number.length>=4&&a.number===b.number&&seriesReadingOf(a.series,b.series)&&day(left.documentDate)&&day(left.documentDate)===day(right.documentDate)
  &&left.documentType&&left.documentType===right.documentType&&grossA>0&&grossB>0&&Math.abs(grossA-grossB)<=.050001);
}
// Long numeric-only spellings can corroborate an OCR date discrepancy.
// This key is review-only: numeric series and strict reuse stay unchanged.
const longNumericReviewKey=value=>{
 const text=String(value||"").trim();
 if(!/^[0-9\s]+$/.test(text))return "";
 const key=text.replace(/\s/g,"").replace(/^0+/,"");
 return key.length>=8?key:"";
};
export function sameGroupedNumberReceiptForReview(left,right){
 const key=longNumericReviewKey(left.documentNumber);
 return Boolean(key&&key===longNumericReviewKey(right.documentNumber)
  &&day(left.documentDate)&&day(right.documentDate)&&day(left.documentDate)!==day(right.documentDate)
  &&sameSupplierReceiptForReview({...left,documentDate:right.documentDate},right));
}
const inboundType=row=>String(row.invoiceType||"1.1").startsWith("5.")?"CREDIT_NOTE":"INVOICE";
// Read the existing credit application; this path never applies or refunds money.
// Keep the original document ID and spelling: the cash writer's immutable audit
// and idempotent retry refer to that exact document, not merely its amount.
export async function inspectAppliedCreditForMerge(db,row,p){
 const denied=version=>({verified:false,version:version||null});
 if(inboundType(row)!=="CREDIT_NOTE"||p.documentType!=="CREDIT_NOTE"||!p.exact
  ||!p.paymentTransactionId||p.supplierId!==p.documentSupplierId||tax(p.taxId)!==tax(row.issuerVat)
  ||tax(p.paymentTaxId)!==tax(row.issuerVat))return denied();
 const tables=await db.$queryRaw`SELECT to_regclass('"StoreOperatorAudit"') IS NOT NULL AS "auditExists"`;
 if(!tables[0]?.auditExists)return denied();
 const rows=await db.$queryRaw`SELECT row_to_json(t) AS "payment",row_to_json(d) AS "document"
  FROM "StoreTransaction" t JOIN "PurchaseDocument" d ON d."paymentTransactionId"=t."id" AND d."companyId"=t."companyId" AND d."storeId"=t."storeId"
  WHERE t."id"=${p.paymentTransactionId} AND t."companyId"=${row.companyId} AND t."storeId"=${row.storeId} AND d."id"=${p.documentId} FOR SHARE OF t,d`;
 const audits=await db.$queryRaw`SELECT row_to_json(a) AS "audit" FROM "StoreOperatorAudit" a
  WHERE a."companyId"=${row.companyId} AND a."storeId"=${row.storeId} AND a."eventType"='SUPPLIER_CREDIT_CASH_APPLIED'
   AND (a."details"->>'creditDocumentId'=${p.documentId} OR a."details"->>'transactionId'=${p.paymentTransactionId})
  ORDER BY a."id" LIMIT 3 FOR SHARE OF a`;
 const t=rows[0]?.payment,d=rows[0]?.document,a=audits[0]?.audit,v=a?.details,r=v?.result;
 let original=[];
 if(v?.mode==="OFFSET"&&typeof v.invoicePaymentId==="string")original=await db.$queryRaw`SELECT row_to_json(t) AS "payment" FROM "StoreTransaction" t
  WHERE t."id"=${v.invoicePaymentId} AND t."companyId"=${row.companyId} AND t."storeId"=${row.storeId} FOR SHARE OF t`;
 const version=crypto.createHash("sha256").update(JSON.stringify({rows,audits,original})).digest("hex");
 const cents=value=>{if(value==null||value===""||typeof value==="boolean")return null;const n=Number(value);return Number.isFinite(n)&&Math.abs(n)<=999999999&&Math.abs(n*100-Math.round(n*100))<.00001?Math.round(n*100):null};
 const total=cents(row.totalGross),sameNumber=(left,right)=>{const x=invoiceNumberParts(left),y=invoiceNumberParts(right);return Boolean(x.number&&x.number===y.number&&x.series===y.series)};
 if(rows.length!==1||audits.length!==1||!(total>0)||!t||!d||!v||!r
  ||t.type!=="SUPPLIER_PAYMENT"||t.reversedAt||cents(t.amount)!==-total||cents(p.paymentAmount)!==-total
  ||t.supplierId!==p.supplierId||d.supplierId!==p.supplierId||d.id!==p.documentId||d.purchaseOrderId!==p.orderId
  ||d.documentType!=="CREDIT_NOTE"||d.status!=="DRAFT"||p.status!=="NEW"||d.settlementMode!=="PAID"||cents(d.totalGross)!==total
  ||!sameNumber(t.invoiceDocumentNumber,d.documentNumber)||!sameNumber(d.documentNumber,[row.series,row.documentNumber].filter(Boolean).join(" "))
  ||day(d.documentDate)!==day(row.issueDate)||t.attachmentFilename!==d.id||!t.sessionId||t.subtractFromShift!==true||t.paymentMethod!=="CASH_SHIFT"
  ||typeof t.actorId!=="string"||!t.actorId||a.actorId!==t.actorId||v.sessionId!==t.sessionId||v.supplierId!==t.supplierId||v.confirmOriginal!==true
  ||typeof v.idempotencyKey!=="string"||!v.idempotencyKey||typeof v.requestHash!=="string"||!v.requestHash
  ||v.transactionId!==t.id||v.creditDocumentId!==d.id||v.creditDocumentNumber!==d.documentNumber
  ||cents(v.creditAmount)!==total||cents(v.negativePaymentAmount)!==-total||!["OFFSET","CASH_RETURN"].includes(v.mode)
  ||r.ok!==true||r.transactionId!==t.id||r.creditDocumentId!==d.id||r.mode!==v.mode||r.invoicePaymentId!==v.invoicePaymentId
  ||cents(r.creditAmount)!==total||cents(r.negativePaymentAmount)!==-total)return denied(version);
 if(v.mode==="OFFSET"){
  const positive=original[0]?.payment;
  if(original.length!==1||!positive||positive.type!=="SUPPLIER_PAYMENT"||positive.reversedAt||!(cents(positive.amount)>0)
   ||positive.supplierId!==t.supplierId||positive.sessionId!==t.sessionId||positive.subtractFromShift!==true||positive.paymentMethod!=="CASH_SHIFT"
   ||cents(positive.amount)!==cents(v.invoiceGrossPayment)||!sameNumber(positive.invoiceDocumentNumber,v.invoiceDocumentNumber)
   ||cents(v.previousAppliedAmount)===null||!(cents(v.previousAppliedAmount)>=0)||total+cents(v.previousAppliedAmount)>cents(positive.amount))return denied(version);
 }else if(v.invoicePaymentId!==null||v.invoiceGrossPayment!==null||original.length)return denied(version);
 return {verified:true,version};
}
// Credit continuation must not inherit the looser near-total/date heuristics
// used only to discover possible duplicate receipts.
function exactCreditContinuationHeader(row,candidate){
 const cents=value=>{if(value==null||value===""||typeof value==="boolean")return null;const n=Number(value);return Number.isFinite(n)&&Math.abs(n)<=999999999&&Math.abs(n*100-Math.round(n*100))<.00001?Math.round(n*100):null};
 const a=invoiceNumberParts(candidate.documentNumber),b=invoiceNumberParts([row.series,row.documentNumber].filter(Boolean).join(" "));
 const total=cents(row.totalGross);
 return Boolean(candidate.documentType==="CREDIT_NOTE"&&a.number&&a.number===b.number&&a.series===b.series
  &&day(candidate.documentDate)&&day(candidate.documentDate)===day(row.issueDate)&&total>0&&cents(candidate.totalGross)===total);
}
// This is an advisory, server-derived capability, never an instruction to write
// money or correct the paid original. The writer still validates the entire
// flat family and posting state under its existing store/row locks.
export function canReviewAdditionalCreditSeries(row,original,extra){
 const recorded=row?.rawPayload?.commonDraft;
 const cents=value=>{if(value==null||value===""||typeof value==="boolean")return null;const n=Number(value);return Number.isFinite(n)&&Math.abs(n)<=999999999&&Math.abs(n*100-Math.round(n*100))<.00001?Math.round(n*100):null};
 const validDay=value=>{if(!value)return "";const d=new Date(value);return Number.isFinite(d.getTime())?d.toISOString().slice(0,10):""};
 if(!row?.companyId||!row.storeId||inboundType(row)!=="CREDIT_NOTE"||!row.attachmentId||row.mimeType!=="application/pdf"
  ||recorded?.completed!==true||!original||!extra||original===extra
  ||original.isMyData!==true||extra.isMyData!==false||original.exact!==true||original.headerReviewRequired||original.supplierReviewRequired
  ||extra.headerReviewRequired!==true||extra.supplierReviewRequired
  ||original.status!=="NEW"||original.documentStatus!=="DRAFT"||extra.status!=="NEW"||extra.documentStatus!=="DRAFT"
  ||original.documentType!=="CREDIT_NOTE"||extra.documentType!=="CREDIT_NOTE"
  ||[original,extra].some(o=>o.companyId!==row.companyId||o.storeId!==row.storeId)
  ||original.orderId===extra.orderId||original.documentId===extra.documentId
  ||original.creditPaymentVerified!==true||!original.creditProofVersion||!original.paymentTransactionId
  ||original.settlementMode!=="PAID"||original.reversedAt||original.paymentType!=="SUPPLIER_PAYMENT"||original.paymentStoreId!==row.storeId
  ||extra.paymentTransactionId!=null||extra.paymentAmount!=null||extra.reversedAt
  ||extra.settlementMode!=null&&extra.settlementMode!=="CREDIT"
  ||!original.supplierId||[original.documentSupplierId,extra.supplierId,extra.documentSupplierId].some(id=>id!==original.supplierId)
  ||!tax(row.issuerVat)||[original.taxId,extra.taxId,original.paymentTaxId].some(v=>tax(v)!==tax(row.issuerVat))
  ||!(Number(original.lineCount)>0)
  ||recorded.orderId!==original.orderId||recorded.documentId!==original.documentId||recorded.paymentTransactionId!==original.paymentTransactionId
  ||recorded.inboxId!==row.inboxId||String(recorded.mark)!==String(row.mark)
  ||row.rawPayload.mydataDraftOrderId!==original.orderId||row.rawPayload.mydataDraftDocumentId!==original.documentId||row.jobDocumentId!==original.documentId
  ||!Array.isArray(recorded.aliasOrderIds)||!recorded.aliasOrderIds.length
  ||recorded.aliasOrderIds.some(id=>typeof id!=="string"||!id||id===original.orderId||id===extra.orderId)
  ||new Set(recorded.aliasOrderIds).size!==recorded.aliasOrderIds.length)return false;
 const official=invoiceNumberParts([row.series,row.documentNumber].filter(Boolean).join(" "));
 const root=invoiceNumberParts(original.documentNumber),rootOrder=invoiceNumberParts(original.invoiceNumber);
 const other=invoiceNumberParts(extra.documentNumber),otherOrder=invoiceNumberParts(extra.invoiceNumber);
 const total=cents(row.totalGross),issueDay=validDay(row.issueDate);
 return Boolean(official.number&&root.number===official.number&&root.series===official.series
  &&rootOrder.number===root.number&&rootOrder.series===root.series
  &&other.number===official.number&&otherOrder.number===other.number&&otherOrder.series===other.series&&other.series!==official.series
  &&issueDay&&validDay(original.documentDate)===issueDay&&validDay(extra.documentDate)===issueDay
  &&total>0&&cents(original.totalGross)===total&&cents(extra.totalGross)===total&&cents(original.paymentAmount)===-total);
}
export async function ensureInvoiceCommonDraftSchema(db){
 if(!schemas.has(db))schemas.set(db,(async()=>{
  await db.$executeRawUnsafe(`ALTER TABLE IF EXISTS "PurchaseOrder" ADD COLUMN IF NOT EXISTS "reopenVersion" INTEGER NOT NULL DEFAULT 0`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InvoiceDraftAlias" (
   "aliasOrderId" TEXT PRIMARY KEY,"aliasDocumentId" TEXT NOT NULL UNIQUE,
   "companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"canonicalOrderId" TEXT NOT NULL,"canonicalDocumentId" TEXT NOT NULL,
   "inboxId" TEXT NOT NULL,"mark" TEXT NOT NULL,"details" JSONB NOT NULL,"actorId" TEXT,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "InvoiceDraftAlias_scope_idx" ON "InvoiceDraftAlias"("companyId","storeId","canonicalOrderId")`);
  // Same legacy posting schema used by the purchase-order route. Original
  // acquisition can run before that route is opened on a fresh database.
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PurchaseOrderPosting" (
   "orderId" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"supplierId" TEXT,"documentFingerprint" TEXT,"purchaseDocumentId" TEXT,
   "postedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"postedByUserId" TEXT,"postedByName" TEXT,"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "PurchaseOrderPosting_fingerprint_key" ON "PurchaseOrderPosting"("companyId","documentFingerprint") WHERE "documentFingerprint" IS NOT NULL`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InvoiceStockPosting" (
   "companyId" TEXT NOT NULL,"sourceDocumentId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"orderId" TEXT,
   "postedDocumentId" TEXT NOT NULL,"path" TEXT NOT NULL,"postedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
   PRIMARY KEY("companyId","sourceDocumentId"))`);
 })().catch(e=>{schemas.delete(db);throw e}));
 return schemas.get(db);
}
// All creation, merge and posting paths take this store lock before row locks.
// It also protects two routes whose invoice-number spellings differ.
export async function lockInvoiceStore(tx,companyId,storeId){
 if(!companyId||!storeId)throw error("Απαιτείται συγκεκριμένη εταιρεία και κατάστημα.");
 await tx.$queryRaw`SELECT (pg_advisory_xact_lock(hashtext(${`invoice-common:${companyId}:${storeId}`})) IS NULL) AS "locked"`;
}
export async function invoiceAlias(db,companyId,{orderId=null,documentId=null}){
 const rows=await db.$queryRaw`SELECT * FROM "InvoiceDraftAlias" WHERE "companyId"=${companyId}
  AND ((CAST(${orderId} AS text) IS NOT NULL AND "aliasOrderId"=${orderId}) OR (CAST(${documentId} AS text) IS NOT NULL AND "aliasDocumentId"=${documentId})) LIMIT 1`;
 return rows[0]||null;
}
async function inbound(db,{companyId,storeId,inboxId}){
 const rows=await db.$queryRaw`SELECT m.*,i."attachmentId",i."status" AS "inboxStatus",a."mimeType",
  (SELECT j."purchaseDocumentId" FROM "AiReaderJob" j WHERE j."attachmentId"=i."attachmentId" AND j."companyId"=m."companyId" AND j."storeId"=m."storeId"
   AND j."purchaseDocumentId" IS NOT NULL ORDER BY j."createdAt",j."id" LIMIT 1) AS "jobDocumentId"
  FROM "MyDataInboundDocument" m JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
  LEFT JOIN "DocumentAttachment" a ON a."id"=i."attachmentId" AND a."companyId"=i."companyId" AND a."storeId"=i."storeId"
  WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND m."inboxId"=${inboxId} LIMIT 1`;
 if(!rows[0])throw Object.assign(error("Δεν βρέθηκε η εγγραφή myDATA στο επιλεγμένο κατάστημα."),{status:404});
 return rows[0];
}
async function candidateOrders(db,row){
 const numeric=invoiceNumberParts(row.documentNumber).number;
 const lineMatches=await lineEvidenceCandidates(db,row),lineMatchMap=new Map(lineMatches.map(x=>[x.orderId,x]));
 const rows=await db.$queryRaw`SELECT o."id" AS "orderId",o."status",o."sourceDocumentId" AS "documentId",o."createdAt",o."updatedAt",o."invoiceNumber",o."companyId",o."storeId",d."settlementMode",
  o."supplierId",s."taxId",s."name" AS "supplierName",d."supplierId" AS "documentSupplierId",d."updatedAt" AS "documentUpdatedAt",d."documentDate",d."documentNumber",d."documentType",d."totalGross",d."status" AS "documentStatus",d."paymentTransactionId",
  md5(row_to_json(t)::text) AS "paymentVersion",t."invoiceDocumentNumber" AS "paymentInvoiceNumber",
  t."supplierId" AS "paymentSupplierId",paid."taxId" AS "paymentTaxId",t."amount" AS "paymentAmount",t."reversedAt",t."type" AS "paymentType",t."storeId" AS "paymentStoreId",
  (SELECT COUNT(*)::int FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id") AS "lineCount",
  (SELECT md5(COALESCE(string_agg(row_to_json(l)::text,'|' ORDER BY l."id"),'')) FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id") AS "lineVersion",
  (SELECT md5(COALESCE(string_agg(row_to_json(l)::text,'|' ORDER BY l."id"),'')) FROM "PurchaseDocumentLine" l WHERE l."purchaseDocumentId"=d."id") AS "documentLineVersion"
  FROM "PurchaseOrder" o JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId" AND d."storeId"=o."storeId"
  LEFT JOIN "Supplier" s ON s."id"=o."supplierId" AND s."companyId"=o."companyId"
  LEFT JOIN "StoreTransaction" t ON t."id"=d."paymentTransactionId" AND t."companyId"=d."companyId"
  LEFT JOIN "Supplier" paid ON paid."id"=t."supplierId" AND paid."companyId"=t."companyId"
  WHERE o."companyId"=${row.companyId} AND o."storeId"=${row.storeId} AND o."sourceType"='POS_OCR_DRAFT'
   AND o."status" IN ('NEW','FINAL','INVOICED') AND d."status" IN ('DRAFT','APPROVED')
   AND (o."id"=${row.rawPayload?.mydataDraftOrderId||""} OR d."id"=${row.jobDocumentId||""} OR o."id"=ANY(${lineMatches.map(x=>x.orderId)}::text[])
    OR (REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g')=${tax(row.issuerVat)} AND ${Boolean(tax(row.issuerVat))}
     AND d."documentType"=${inboundType(row)} AND (d."documentDate" AT TIME ZONE 'UTC')::date=${day(row.issueDate)}::date
     AND d."totalGross">0 AND ABS(d."totalGross"-${amount(row.totalGross)})<=0.050001)
    OR (REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g')=${tax(row.issuerVat)} AND ${Boolean(tax(row.issuerVat))}
     AND d."documentType"=${inboundType(row)} AND d."documentDate" IS NOT NULL
     AND d."totalGross">0 AND ABS(d."totalGross"-${amount(row.totalGross)})<=0.050001
     AND COALESCE(d."documentNumber",'') ~ '^[0-9[:space:]]+$'
     AND LTRIM(REGEXP_REPLACE(d."documentNumber",'[[:space:]]','','g'),'0')=${longNumericReviewKey([row.series,row.documentNumber].filter(Boolean).join(" "))}
     AND ${Boolean(longNumericReviewKey([row.series,row.documentNumber].filter(Boolean).join(" ")))})
    OR (COALESCE(NULLIF(LTRIM(SUBSTRING(COALESCE(o."invoiceNumber",'') FROM '([0-9]+)[^0-9]*$'),'0'),''),'0')=${numeric}
     AND (REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g')=${row.issuerVat}
      OR (d."documentType"=${inboundType(row)} AND (d."documentDate" AT TIME ZONE 'UTC')::date=${day(row.issueDate)}::date
       AND ABS(d."totalGross"-${amount(row.totalGross)})<=0.050001
       AND REGEXP_REPLACE(TRANSLATE(UPPER(REGEXP_REPLACE(COALESCE(d."documentNumber",o."invoiceNumber",''),'[0-9]+[^0-9]*$','')),'ABEHIKMNOPTXYZ','ΑΒΕΗΙΚΜΝΟΡΤΧΥΖ'),'[^A-ZΑ-Ω0-9]','','g')=${invoiceNumberParts([row.series,row.documentNumber].filter(Boolean).join(" ")).series}))))
  ORDER BY o."createdAt",o."id" LIMIT 21`;
 if(rows.length>20)throw error("Πολλές πιθανές αντιστοιχίσεις· περιόρισε τον έλεγχο των παραστατικών.");
 const mapped=rows.map(o=>({...o,lineCount:Number(o.lineCount),totalGross:amount(o.totalGross),paymentAmount:o.paymentAmount==null?null:amount(o.paymentAmount),
  lineEvidence:lineMatchMap.get(o.orderId)||null,
  headerReviewRequired:Boolean((lineMatchMap.has(o.orderId)&&!sameInvoiceIdentityForReview(o,{documentNumber:[row.series,row.documentNumber].filter(Boolean).join(" "),documentDate:row.issueDate,documentType:inboundType(row),totalGross:row.totalGross}))
   ||(sameGroupedNumberReceiptForReview({...o,supplierTaxId:o.taxId},{supplierTaxId:row.issuerVat,documentNumber:[row.series,row.documentNumber].filter(Boolean).join(" "),documentDate:row.issueDate,documentType:inboundType(row),totalGross:row.totalGross})&&!sameInvoiceIdentityForReview(o,{documentNumber:[row.series,row.documentNumber].filter(Boolean).join(" "),documentDate:row.issueDate,documentType:inboundType(row),totalGross:row.totalGross}))
   ||(sameSupplierReceiptForReview({...o,supplierTaxId:o.taxId},{supplierTaxId:row.issuerVat,documentDate:row.issueDate,documentType:inboundType(row),totalGross:row.totalGross})&&!sameInvoiceNumber(o.documentNumber,row.series,row.documentNumber))),
  supplierReviewRequired:!tax(o.taxId)||tax(o.taxId)!==tax(row.issuerVat),
  exact:Boolean(tax(o.taxId)&&tax(o.taxId)===tax(row.issuerVat)&&o.documentType===inboundType(row)&&sameInvoiceNumber(o.documentNumber,row.series,row.documentNumber)&&day(o.documentDate)===day(row.issueDate)&&Math.abs(amount(o.totalGross)-amount(row.totalGross))<=.050001),
  isMyData:o.orderId===row.rawPayload?.mydataDraftOrderId||o.documentId===row.jobDocumentId}));
 for(const o of mapped)if(o.paymentTransactionId&&o.paymentAmount<0){const proof=await inspectAppliedCreditForMerge(db,row,o);o.creditPaymentVerified=proof.verified;o.creditProofVersion=proof.version;}
 const original=mapped.find(o=>o.isMyData);
 if(inboundType(row)==="CREDIT_NOTE"&&row.rawPayload?.commonDraft?.completed===true&&original?.paymentTransactionId&&original.paymentAmount<0)
  for(const o of mapped)if(!o.isMyData&&!exactCreditContinuationHeader(row,o))o.headerReviewRequired=true;
 for(const o of mapped)o.additionalCreditSeriesReviewEligible=canReviewAdditionalCreditSeries(row,original,o);
 return mapped;
}
const version=(row,orders)=>crypto.createHash("sha256").update(JSON.stringify({inboxId:row.inboxId,mark:row.mark,attachmentId:row.attachmentId,issuerVat:row.issuerVat,series:row.series,documentNumber:row.documentNumber,issueDate:row.issueDate,totalGross:row.totalGross,invoiceType:row.invoiceType,
 orderId:row.rawPayload?.mydataDraftOrderId,documentId:row.rawPayload?.mydataDraftDocumentId,jobDocumentId:row.jobDocumentId,commonDraft:row.rawPayload?.commonDraft||null,orders:orders.map(o=>[o.orderId,o.documentId,o.status,o.documentStatus,o.updatedAt,o.documentUpdatedAt,o.lineVersion,o.documentLineVersion,o.supplierId,o.documentSupplierId,o.taxId,o.paymentVersion,o.invoiceNumber,o.documentNumber,o.documentType,o.documentDate,o.totalGross,o.lineCount,o.paymentTransactionId,o.paymentAmount,o.creditProofVersion,o.companyId,o.storeId,o.settlementMode,o.additionalCreditSeriesReviewEligible])})).digest("hex");
export async function previewInvoiceReconciliation(db,scope){
 const row=await inbound(db,scope),orders=await candidateOrders(db,row);
 const verifiedSuppliers=await db.$queryRaw`SELECT "id","name","taxId" FROM "Supplier" WHERE "companyId"=${scope.companyId} AND "active"=true AND REGEXP_REPLACE(COALESCE("taxId",''),'[^0-9]','','g')=${tax(row.issuerVat)} ORDER BY "id" LIMIT 21`;
 const lines=orders.length?await db.$queryRaw`SELECT row_to_json(l) AS "row" FROM "PurchaseOrderLine" l WHERE l."orderId"=ANY(${orders.map(o=>o.orderId)}::text[]) ORDER BY l."orderId",l."ocrSequence" NULLS LAST,l."createdAt",l."id" LIMIT 1001`:[];
 if(lines.length>1000)throw error("Περισσότερες από 1000 γραμμές απαιτούν χωριστό έλεγχο.");
 const files=orders.length?await db.$queryRaw`SELECT DISTINCT a."id",a."filename",a."mimeType",j."purchaseDocumentId"
  FROM "AiReaderJob" j JOIN "DocumentAttachment" a ON a."companyId"=j."companyId" AND a."storeId"=j."storeId"
   AND (a."id"=j."attachmentId" OR a."id" IN (SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(j."resultJson"->'mydataPosReceipt'->'attachmentIds')='array' THEN j."resultJson"->'mydataPosReceipt'->'attachmentIds' ELSE '[]'::jsonb END)))
  WHERE j."companyId"=${scope.companyId} AND j."storeId"=${scope.storeId}
   AND j."purchaseDocumentId"=ANY(${orders.map(o=>o.documentId)}::text[]) ORDER BY a."id"`:[];
 const registered=orders.find(o=>o.isMyData&&(o.status==="INVOICED"||o.documentStatus==="APPROVED"));
 return {appliedCreditReviewSupported:true,additionalCreditSeriesReviewSupported:true,documentType:inboundType(row),additionalDraftReviewSupported:true,registered:Boolean(registered),registeredOrderId:registered?.orderId||null,inboxId:row.inboxId,mark:row.mark,issuerVat:row.issuerVat,documentNumber:[row.series,row.documentNumber].filter(Boolean).join(" "),
  issueDate:day(row.issueDate),totalGross:amount(row.totalGross),originalAvailable:row.mimeType==="application/pdf",commonDraft:row.rawPayload?.commonDraft||null,version:version(row,orders),orders,files,verifiedSuppliers,lines:lines.map(l=>l.row)};
}
async function postedOrders(tx,companyId,orders){
 if(!orders.length)return [];
 const rows=await tx.$queryRaw`SELECT "orderId","purchaseDocumentId" FROM "PurchaseOrderPosting" WHERE "companyId"=${companyId} AND "orderId"=ANY(${orders.map(o=>o.orderId)}::text[])`;
 const stock=await tx.$queryRaw`SELECT "sourceDocumentId" FROM "InvoiceStockPosting" WHERE "companyId"=${companyId} AND "sourceDocumentId"=ANY(${orders.map(o=>o.documentId)}::text[])`;
 const approved=orders.filter(o=>o.documentStatus==="APPROVED"||o.status!=="NEW");
 return [...new Set([...rows.map(o=>o.orderId),...approved.map(o=>o.orderId),...orders.filter(o=>stock.some(p=>p.sourceDocumentId===o.documentId)).map(o=>o.orderId)])];
}
// Existing POS receipt writers may legitimately add the first payment after an
// unpaid common pair. Verify their two persisted proofs without binding or
// changing anything here; a bare document/ledger link is not receipt evidence.
async function verifiedFirstCommonPayment(tx,scope,row,original){
 const paymentId=original.paymentTransactionId,receipt=row.rawPayload?.mydataPosReceipt;
 const validReceipt=value=>value&&value.paymentTransactionId===paymentId&&value.requiresHumanReceiptReview===true
  &&typeof value.receivedAt==="string"&&Number.isFinite(Date.parse(value.receivedAt))
  &&Array.isArray(value.attachmentIds)&&value.attachmentIds.length>0&&value.attachmentIds.length<=5
  &&value.attachmentIds.every(id=>typeof id==="string"&&id.length>0)&&new Set(value.attachmentIds).size===value.attachmentIds.length;
 if(!validReceipt(receipt))return false;
 const jobs=await tx.$queryRaw`SELECT "resultJson" FROM "AiReaderJob" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId}
  AND "attachmentId"=${row.attachmentId} AND "purchaseDocumentId"=${original.documentId} ORDER BY "createdAt","id" LIMIT 1 FOR SHARE`;
 const stored=jobs[0]?.resultJson?.mydataPosReceipt;
 if(!validReceipt(stored)||stored.receivedAt!==receipt.receivedAt||JSON.stringify([...stored.attachmentIds].sort())!==JSON.stringify([...receipt.attachmentIds].sort()))return false;
 const attachments=await tx.$queryRaw`SELECT "id","mimeType" FROM "DocumentAttachment" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "id"=ANY(${receipt.attachmentIds}::text[]) FOR SHARE`;
 if(attachments.length!==receipt.attachmentIds.length||attachments.some(a=>!["application/pdf","image/jpeg","image/png","image/webp"].includes(a.mimeType)))return false;
 const payments=await tx.$queryRaw`SELECT t.*,s."taxId" AS "supplierTaxId" FROM "StoreTransaction" t
  JOIN "Supplier" s ON s."id"=t."supplierId" AND s."companyId"=t."companyId"
  WHERE t."id"=${paymentId} AND t."companyId"=${scope.companyId} AND t."storeId"=${scope.storeId} FOR SHARE OF t`;
 if(inboundType(row)==="CREDIT_NOTE"&&original.creditPaymentVerified===true)return true;
 try{assertReusableInvoicePayment(payments[0],{companyId:scope.companyId,storeId:scope.storeId,supplierId:original.supplierId,supplierTaxId:row.issuerVat,
  documentNumber:original.documentNumber,totalGross:row.totalGross});return true}catch{return false}
}
// A completed common draft may accept another reviewed member, but its root
// and all existing aliases must stay flat. Never reinterpret an alias chain or
// an incomplete/cross-scope family as permission to consolidate more records.
async function stableCommonFamily(tx,scope,row,original,recorded,pos){
 const fail=()=>{throw error("Η κοινή αγορά ή οι ιστορικές συνδέσεις της χρειάζονται χωριστό έλεγχο.","INVOICE_COMMON_FAMILY_REVIEW_REQUIRED")};
 const official=invoiceNumberParts([row.series,row.documentNumber].filter(Boolean).join(" ")),orderNumber=invoiceNumberParts(original?.invoiceNumber);
 const recordedPayment=recorded.paymentTransactionId??null,currentPayment=original?.paymentTransactionId??null;
 const validPaymentId=value=>value===null||typeof value==="string"&&value.length>0;
 if(!official.number||official.number!==orderNumber.number||official.series!==orderNumber.series
  ||!validPaymentId(recordedPayment)||!validPaymentId(currentPayment)||recordedPayment!==null&&recordedPayment!==currentPayment)fail();
 if(!original||!original.exact||recorded.orderId!==original.orderId||recorded.documentId!==original.documentId
  ||recorded.inboxId!==scope.inboxId||String(recorded.mark)!==String(row.mark)
  ||row.rawPayload?.mydataDraftOrderId!==recorded.orderId||row.rawPayload?.mydataDraftDocumentId!==recorded.documentId
  ||row.jobDocumentId!==recorded.documentId||tax(original.taxId)!==tax(row.issuerVat)||!tax(original.taxId)
  ||original.supplierId!==original.documentSupplierId||!Array.isArray(recorded.aliasOrderIds)
  ||recorded.aliasOrderIds.some(id=>typeof id!=="string"||!id||id===recorded.orderId)
  ||new Set(recorded.aliasOrderIds).size!==recorded.aliasOrderIds.length)fail();
 const documents=await tx.$queryRaw`SELECT "id","purchaseOrderId","sourceType" FROM "PurchaseDocument" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "id"=ANY(${[original.documentId,pos.documentId]}::text[])`;
 if(documents.length!==2||documents.some(d=>d.sourceType!=="POS_OCR_DRAFT"||d.purchaseOrderId!==(d.id===original.documentId?original.orderId:pos.orderId)))fail();
 const family=await tx.$queryRaw`SELECT a.*,o."status" AS "aliasOrderStatus",o."sourceDocumentId" AS "aliasOrderDocumentId",
   d."status" AS "aliasDocumentStatus",d."purchaseOrderId" AS "aliasDocumentOrderId",
   EXISTS(SELECT 1 FROM "PurchaseOrderPosting" p WHERE p."companyId"=a."companyId" AND p."orderId"=a."aliasOrderId") AS "aliasOrderPosted",
   EXISTS(SELECT 1 FROM "InvoiceStockPosting" p WHERE p."companyId"=a."companyId" AND p."sourceDocumentId"=a."aliasDocumentId") AS "aliasStockPosted"
  FROM "InvoiceDraftAlias" a
  LEFT JOIN "PurchaseOrder" o ON o."id"=a."aliasOrderId" AND o."companyId"=a."companyId" AND o."storeId"=a."storeId"
  LEFT JOIN "PurchaseDocument" d ON d."id"=a."aliasDocumentId" AND d."companyId"=a."companyId" AND d."storeId"=a."storeId"
  WHERE a."companyId"=${scope.companyId} AND (a."canonicalOrderId"=${recorded.orderId} OR a."canonicalDocumentId"=${recorded.documentId}
   OR a."aliasOrderId"=ANY(${recorded.aliasOrderIds}::text[]) OR a."aliasOrderId"=${recorded.orderId} OR a."aliasDocumentId"=${recorded.documentId}
   OR a."canonicalOrderId"=${pos.orderId} OR a."canonicalDocumentId"=${pos.documentId} OR a."aliasDocumentId"=${pos.documentId})
  ORDER BY a."aliasOrderId" FOR UPDATE OF a`;
 if(family.length!==recorded.aliasOrderIds.length||family.some(a=>a.storeId!==scope.storeId||a.canonicalOrderId!==recorded.orderId||a.canonicalDocumentId!==recorded.documentId
  ||a.inboxId!==scope.inboxId||String(a.mark)!==String(row.mark)||!recorded.aliasOrderIds.includes(a.aliasOrderId)
  ||a.aliasOrderId===recorded.orderId||a.aliasDocumentId===recorded.documentId||a.aliasOrderStatus!=="MERGED"||a.aliasDocumentStatus!=="MERGED"
  ||a.aliasOrderDocumentId!==a.aliasDocumentId||a.aliasDocumentOrderId!==a.aliasOrderId||a.aliasOrderPosted||a.aliasStockPosted
  ||a.details?.completed!==true||a.details?.orderId!==recorded.orderId||a.details?.documentId!==recorded.documentId
  ||a.details?.inboxId!==scope.inboxId||String(a.details?.mark)!==String(row.mark)||!Array.isArray(a.details?.aliasOrderIds)||!a.details.aliasOrderIds.includes(a.aliasOrderId)))fail();
 if(family.some(a=>{const established=a.details?.paymentTransactionId??null;return !validPaymentId(established)||established!==null&&established!==currentPayment}))fail();
 if(recordedPayment===null&&currentPayment!==null&&!await verifiedFirstCommonPayment(tx,scope,row,original))fail();
 return family;
}
// Caller holds the store lock. A merge changes references, not money or stock.
export async function reconcileInvoiceDrafts(tx,scope,{posOrderId,expectedVersion,confirmSameInvoice=false,confirmMark,confirmPaymentDiscrepancy=false,verifiedSupplierId=null,confirmSupplierCorrection=false,confirmPaymentSupplierCorrection=false,selectedRowsOrderId=null,confirmHeaderCorrection=false,reason="",automatic=false,actorId=null}){
 await lockInvoiceStore(tx,scope.companyId,scope.storeId);
 const row=await inbound(tx,scope);
 const previous=await invoiceAlias(tx,scope.companyId,{orderId:posOrderId});
 if(previous){if(previous.storeId!==scope.storeId||previous.inboxId!==scope.inboxId||(row.rawPayload?.commonDraft?.completed&&(previous.canonicalOrderId!==row.rawPayload.commonDraft.orderId||previous.canonicalDocumentId!==row.rawPayload.commonDraft.documentId)))throw error("Η παλιά αντιστοίχιση ανήκει σε άλλη εγγραφή.");return {ok:true,reused:true,orderId:previous.canonicalOrderId,documentId:previous.canonicalDocumentId,stockUpdated:false,paymentChanged:false};}
 let orders=await candidateOrders(tx,row);
 if((row.rawPayload?.mydataDraftOrderId||row.jobDocumentId)&&!orders.some(o=>o.isMyData))throw error("Το συνδεδεμένο πρόχειρο έχει διαγραφεί. Δεν δημιουργείται δεύτερο.");
 const pos=orders.find(o=>o.orderId===posOrderId);
 if(!pos)throw error("Δεν βρέθηκε το επιλεγμένο πρόχειρο POS.");
 if(pos.headerReviewRequired&&(automatic||!confirmHeaderCorrection||!confirmSameInvoice||String(reason).trim().length<10))throw error("Οι αριθμοί, ημερομηνίες ή αξίες διαφέρουν. Επιβεβαίωσε τη διόρθωση από τα δύο πρωτότυπα και γράψε αναλυτική αιτιολογία.","INVOICE_HEADER_REVIEW_REQUIRED");
 const supplierCorrection=tax(pos.taxId)!==tax(row.issuerVat);
 if(supplierCorrection&&(automatic||!confirmSupplierCorrection||!verifiedSupplierId))throw error("Δεν συμφωνεί το ΑΦΜ του επιλεγμένου προχείρου POS. Επιβεβαίωσε τον σωστό προμηθευτή από τα πρωτότυπα.");
 if(supplierCorrection&&!sameInvoiceIdentityForReview(pos,{documentNumber:[row.series,row.documentNumber].filter(Boolean).join(" "),documentDate:row.issueDate,documentType:inboundType(row),totalGross:row.totalGross}))throw error("Η διόρθωση προμηθευτή απαιτεί ίδιο πλήρη αριθμό, ημερομηνία, τύπο και ποσό.");
 if(pos.documentType!==(String(row.invoiceType).startsWith("5.")?"CREDIT_NOTE":"INVOICE"))throw error("Ο τύπος τιμολογίου/πιστωτικού δεν συμφωνεί.");
 if(!row.attachmentId||row.mimeType!=="application/pdf")throw error("Απαιτείται το πρωτότυπο PDF της συγκεκριμένης εγγραφής myDATA.");
 const original=orders.find(o=>o.isMyData);
 // After a completed merge, opening its canonical order is idempotent as well.
 const recorded=row.rawPayload?.commonDraft;
 if(recorded?.orderId===posOrderId&&recorded?.completed===true)return {ok:true,reused:true,orderId:recorded.orderId,documentId:recorded.documentId,stockUpdated:false,paymentChanged:false};
 const continuing=recorded?.completed===true;
 if(continuing&&(automatic||!expectedVersion))throw error("Η προσθήκη επιπλέον προχείρου απαιτεί νέα χειροκίνητη προεπισκόπηση.","INVOICE_COMMON_CONTINUATION_REVIEW_REQUIRED");
 if(continuing&&(pos.status!=="NEW"||pos.documentStatus!=="DRAFT"||original?.status!=="NEW"||original?.documentStatus!=="DRAFT"))throw error("Η προσθήκη επιπλέον προχείρου επιτρέπεται μόνο πριν από οριστικοποίηση ή καταχώρηση.","INVOICE_COMMON_CONTINUATION_POSTED");
 if(pos.isMyData)throw error("Επίλεξε το υπάρχον πρόχειρο POS για αντιστοίχιση.");
 if(expectedVersion&&version(row,orders)!==expectedVersion)throw error("Τα πρόχειρα άλλαξαν. Άνοιξε νέα προεπισκόπηση πριν από την αντιστοίχιση.","INVOICE_RECONCILIATION_STALE");
 if(!automatic&&(!confirmSameInvoice||String(confirmMark)!==String(row.mark)||String(reason).trim().length<5))throw error("Επιβεβαίωσε τα δύο πρωτότυπα, το MARK και την αιτιολογία της αντιστοίχισης.");
 if(automatic&&!pos.exact)throw error("Τα στοιχεία χρειάζονται ανθρώπινο έλεγχο πριν από την αντιστοίχιση.");
 const initialVersion=version(row,orders);
 const pair=[pos,...(original&&original.orderId!==pos.orderId?[original]:[])];
 await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "id"=ANY(${pair.map(o=>o.orderId).sort()}::text[]) ORDER BY "id" FOR UPDATE`;
 await tx.$queryRaw`SELECT "id" FROM "PurchaseDocument" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "id"=ANY(${pair.map(o=>o.documentId).sort()}::text[]) ORDER BY "id" FOR UPDATE`;
 await tx.$queryRaw`SELECT "id" FROM "StoreTransaction" WHERE "companyId"=${scope.companyId} AND "id"=ANY(${pair.map(o=>o.paymentTransactionId).filter(Boolean).sort()}::text[]) ORDER BY "id" FOR UPDATE`;
 const refreshed=await candidateOrders(tx,row);
 if(version(row,refreshed)!==initialVersion)throw error("Τα πρόχειρα άλλαξαν κατά τον έλεγχο. Ανανέωσε την προεπισκόπηση.","INVOICE_RECONCILIATION_STALE");
 const family=continuing?await stableCommonFamily(tx,scope,row,original,recorded,pos):[];
 const posted=await postedOrders(tx,scope.companyId,pair);
 if(continuing&&posted.length)throw error("Η κοινή αγορά έχει ήδη οριστικοποιηθεί ή καταχωρηθεί. Δεν έγινε ενοποίηση.","INVOICE_COMMON_CONTINUATION_POSTED");
 if(continuing&&selectedRowsOrderId&&selectedRowsOrderId!==recorded.orderId)throw error("Διατηρείται ο ήδη ελεγμένος πίνακας της κοινής αγοράς. Δεν επιτρέπεται αλλαγή πηγής γραμμών.","INVOICE_COMMON_CANONICAL_CHANGE");
 const extraDocumentLines=continuing&&!original.lineCount?await tx.$queryRaw`SELECT "id" FROM "PurchaseDocumentLine" WHERE "purchaseDocumentId"=${pos.documentId} LIMIT 1`:[];
 if(continuing&&(pos.lineCount>0||extraDocumentLines.length)&&!original.lineCount)throw error("Ο πίνακας της κοινής αγοράς είναι κενός. Απαιτείται χωριστός έλεγχος γραμμών πριν προστεθεί άλλο πρόχειρο.","INVOICE_COMMON_EMPTY_ROWS");
 if((supplierCorrection||selectedRowsOrderId)&&posted.length)throw error("Η διόρθωση προμηθευτή ή επιλογή πίνακα επιτρέπεται μόνο σε δύο μη καταχωρημένα πρόχειρα.");
 let verifiedSupplier=null;
 if(supplierCorrection){
  const suppliers=await tx.$queryRaw`SELECT "id","name","taxId" FROM "Supplier" WHERE "id"=${verifiedSupplierId} AND "companyId"=${scope.companyId} AND "active"=true FOR SHARE`;
  verifiedSupplier=suppliers[0];
  if(!verifiedSupplier||tax(verifiedSupplier.taxId)!==tax(row.issuerVat))throw error("Ο επιλεγμένος ενεργός προμηθευτής πρέπει να έχει το ΑΦΜ myDATA στην ίδια εταιρεία.");
 }
 if(posted.length>1)throw error("Και τα δύο παραστατικά έχουν ήδη καταχώρηση. Απαιτείται χωριστός έλεγχος κινήσεων αποθήκης· δεν έγινε νέα κίνηση.","INVOICE_ALREADY_DOUBLE_POSTED");
 if(continuing&&pos.paymentTransactionId&&pos.paymentTransactionId!==original.paymentTransactionId)throw error("Το επιπλέον πρόχειρο έχει χωριστή σύνδεση πληρωμής. Η πληρωμή της κοινής αγοράς δεν αλλάζει.","INVOICE_COMMON_CONTINUATION_PAYMENT");
 const payments=pair.filter(o=>o.paymentTransactionId);
 if(new Set(payments.map(o=>o.paymentTransactionId)).size>1)throw error("Υπάρχουν διαφορετικές πληρωμές στα δύο πρόχειρα. Απαιτείται έλεγχος πριν από την ενοποίηση.");
 for(const p of payments){
  if(p.reversedAt||p.paymentType!=="SUPPLIER_PAYMENT"||p.paymentStoreId!==scope.storeId||!(inboundType(row)==="CREDIT_NOTE"?p.paymentAmount<0&&p.creditPaymentVerified===true:p.paymentAmount>0))throw error("Η υπάρχουσα πληρωμή χρειάζεται έλεγχο· δεν μεταβλήθηκε.");
  if(tax(p.paymentTaxId)!==tax(row.issuerVat)&&(!supplierCorrection||!confirmPaymentSupplierCorrection||!pair.some(o=>o.supplierId===p.paymentSupplierId)||invoiceNumberParts(p.paymentInvoiceNumber).number!==invoiceNumberParts(pos.invoiceNumber).number||invoiceNumberParts(p.paymentInvoiceNumber).series!==invoiceNumberParts(pos.invoiceNumber).series))throw error("Επιβεβαίωσε χωριστά τη διόρθωση προμηθευτή της ίδιας αρχικής πληρωμής· δεν δημιουργείται νέα πληρωμή.");
 }
 const payment=payments[0]||null,settledCredit=Boolean(payment&&payment.paymentAmount<0);
 const reviewedAdditionalCreditSeries=Boolean(continuing&&!automatic&&expectedVersion&&confirmSameInvoice===true&&confirmHeaderCorrection===true
  &&selectedRowsOrderId===original?.orderId&&refreshed.find(o=>o.orderId===pos.orderId)?.additionalCreditSeriesReviewEligible===true);
 if(settledCredit&&(automatic||!expectedVersion||supplierCorrection||(pos.headerReviewRequired&&!reviewedAdditionalCreditSeries)||!payment.creditPaymentVerified))throw error("Το ήδη εφαρμοσμένο πιστωτικό απαιτεί χειροκίνητο έλεγχο του αρχικού ιστορικού.","INVOICE_CREDIT_REVIEW_REQUIRED");
 if(settledCredit&&selectedRowsOrderId&&selectedRowsOrderId!==payment.orderId)throw error("Διατηρείται το αρχικό πιστωτικό και ο πίνακάς του, ώστε να παραμείνει έγκυρος ο υπάρχων συμψηφισμός.","INVOICE_CREDIT_CANONICAL_CHANGE");
 if(settledCredit&&!payment.lineCount&&pair.some(o=>o.orderId!==payment.orderId&&o.lineCount>0))throw error("Έλεγξε πρώτα τις γραμμές του αρχικού πιστωτικού. Δεν αντικαθίστανται από άλλο πρόχειρο.","INVOICE_CREDIT_EMPTY_ROWS");
 const difference=payment?round(payment.paymentAmount-(inboundType(row)==="CREDIT_NOTE"?-amount(row.totalGross):amount(row.totalGross))):0;
 if(Math.abs(difference)>.050001&&(automatic||!confirmPaymentDiscrepancy))throw error(`Η υπάρχουσα πληρωμή διαφέρει κατά ${difference.toFixed(2)} €. Επιβεβαίωσε ότι διατηρείται αμετάβλητη για έλεγχο.`);
 // Prefer the posted invoice; otherwise retain the payment's original source ID.
 const populated=pair.filter(o=>o.lineCount>0);
 const selectedRows=selectedRowsOrderId?pair.find(o=>o.orderId===selectedRowsOrderId&&o.lineCount>0):null;
 if(selectedRowsOrderId&&!selectedRows)throw error("Επίλεξε έναν υπάρχοντα πίνακα γραμμών αυτής της αντιστοίχισης.");
 if(populated.length>1&&(automatic||!selectedRows))throw error("Και τα δύο πρόχειρα περιέχουν γραμμές. Επίλεξε τον σωστό πίνακα· ο άλλος διατηρείται στο ιστορικό.","INVOICE_REVIEWED_ROWS_CONFLICT");
 const canonical=continuing?original:settledCredit?payment:selectedRows||pair.find(o=>posted.includes(o.orderId))||payment||pos;
 let inheritedSupplier=null;
 if(pos.headerReviewRequired&&!supplierCorrection&&!posted.length&&(!canonical.supplierId||!canonical.documentSupplierId)){
  if(canonical.supplierId&&canonical.supplierId!==pos.supplierId||canonical.documentSupplierId&&canonical.documentSupplierId!==pos.supplierId)throw error("Ο προμηθευτής του επιλεγμένου πίνακα χρειάζεται χωριστή επιβεβαίωση.");
  inheritedSupplier=(await tx.$queryRaw`SELECT "id","name","taxId" FROM "Supplier" WHERE "id"=${pos.supplierId} AND "companyId"=${scope.companyId} AND "active"=true AND REGEXP_REPLACE(COALESCE("taxId",''),'[^0-9]','','g')=${tax(row.issuerVat)} FOR SHARE`)[0];
  if(!inheritedSupplier)throw error("Δεν βρέθηκε ενεργός επιβεβαιωμένος προμηθευτής για το κοινό πρόχειρο.");
 }
 const aliases=pair.filter(o=>o.orderId!==canonical.orderId);
 for(const alias of aliases)if(alias.documentStatus!=="DRAFT"||alias.status!=="NEW")throw error("Μόνο το μη καταχωρημένο δεύτερο πρόχειρο γίνεται ιστορική αναφορά.");
 if(posted.length&&populated.some(o=>o.orderId!==canonical.orderId))throw error("Η ήδη καταχωρημένη αγορά δεν αντικαθίσταται από άλλο πίνακα γραμμών.");
 const jobRows=await tx.$queryRaw`SELECT j."id",j."attachmentId",j."resultJson",j."createdAt",j."purchaseDocumentId",a."mimeType"
  FROM "AiReaderJob" j JOIN "DocumentAttachment" a ON a."id"=j."attachmentId" AND a."companyId"=j."companyId" AND a."storeId"=j."storeId"
  WHERE j."companyId"=${scope.companyId} AND j."storeId"=${scope.storeId} AND (j."purchaseDocumentId"=ANY(${pair.map(o=>o.documentId)}::text[]) OR j."attachmentId"=${row.attachmentId})
  ORDER BY j."createdAt",j."id" FOR UPDATE OF j`;
 const primary=jobRows[0];if(!primary)throw error("Δεν βρέθηκαν οι εργασίες και τα πρωτότυπα του τιμολογίου.");
 const photoIds=[...new Set(jobRows.flatMap(j=>[...(j.mimeType?.startsWith("image/")?[j.attachmentId]:[]),...(j.resultJson?.mydataPosReceipt?.attachmentIds||[])]))];
 if(photoIds.length>5)throw error("Περισσότερες από πέντε φωτογραφίες χρειάζονται έλεγχο πριν από την ενοποίηση.");
 if(photoIds.length){const pages=await tx.$queryRaw`SELECT "id","mimeType" FROM "DocumentAttachment" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "id"=ANY(${photoIds}::text[])`;
  if(pages.length!==photoIds.length||pages.some(p=>!['application/pdf','image/jpeg','image/png','image/webp'].includes(p.mimeType)))throw error("Δεν βρέθηκαν όλα τα πρωτότυπα POS στο ίδιο κατάστημα και εταιρεία.");
 }
 const common={completed:true,orderId:canonical.orderId,documentId:canonical.documentId,inboxId:row.inboxId,mark:row.mark,
  aliasOrderIds:continuing?[...new Set([...family.map(a=>a.aliasOrderId),...aliases.map(o=>o.orderId)])].sort():aliases.map(o=>o.orderId),paymentTransactionId:payment?.paymentTransactionId||null,paymentDifference:difference,requiresPaymentReview:Math.abs(difference)>.050001};
 const paymentSupplierCorrection=Boolean(payment&&tax(payment.paymentTaxId)!==tax(row.issuerVat));
 if(continuing&&paymentSupplierCorrection)throw error("Η αρχική πληρωμή απαιτεί χωριστό έλεγχο προμηθευτή. Δεν μεταβλήθηκε.","INVOICE_COMMON_CONTINUATION_PAYMENT");
 if(paymentSupplierCorrection){
  const settlementTable=await tx.$queryRaw`SELECT to_regclass('"SupplierPaymentSettlement"') IS NOT NULL AS "exists"`;
  if(settlementTable[0]?.exists){const settlements=await tx.$queryRaw`SELECT "id" FROM "SupplierPaymentSettlement" WHERE "companyId"=${scope.companyId} AND "transactionId"=${payment.paymentTransactionId} LIMIT 1`;if(settlements.length)throw error("Η πληρωμή έχει ήδη διακανονισμό ή κατανομή. Απαιτείται χωριστός έλεγχος προμηθευτή· δεν μεταβλήθηκε.");}
  const linked=await tx.$queryRaw`SELECT "id" FROM "PurchaseDocument" WHERE "companyId"=${scope.companyId} AND "paymentTransactionId"=${payment.paymentTransactionId} AND NOT ("id"=ANY(${pair.map(o=>o.documentId)}::text[])) LIMIT 1`;
  if(linked.length)throw error("Η ίδια πληρωμή συνδέεται με άλλο παραστατικό· δεν μεταβλήθηκε.");
 }
 const paymentRows=payment?await tx.$queryRaw`SELECT row_to_json(t) AS "row" FROM "StoreTransaction" t WHERE "id"=${payment.paymentTransactionId} AND "companyId"=${scope.companyId}`:[];
 const details={...common,headerCorrection:Boolean(pos.headerReviewRequired),...(reviewedAdditionalCreditSeries?{reviewedAdditionalCreditSeries:true}:{}),lineEvidence:pos.lineEvidence||null,inheritedSupplier,reason:automatic?"Exact verified invoice identity":String(reason).trim(),automatic,actorId,before:pair,selectedRowsOrderId:selectedRows?.orderId||null,verifiedSupplier:verifiedSupplier||null,supplierCorrection,paymentSupplierCorrection,paymentBefore:paymentRows[0]?.row||null,photoAttachmentIds:photoIds,pdfAttachmentId:row.attachmentId,stockChanged:false,paymentChanged:false};
 if(inheritedSupplier&&!continuing){
  await tx.$executeRaw`UPDATE "PurchaseOrder" SET "supplierId"=${inheritedSupplier.id},"updatedAt"=NOW() WHERE "id"=${canonical.orderId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "status"='NEW'`;
  await tx.$executeRaw`UPDATE "PurchaseDocument" SET "supplierId"=${inheritedSupplier.id},"updatedAt"=NOW() WHERE "id"=${canonical.documentId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "status"='DRAFT'`;
 }
 if(supplierCorrection&&!continuing){
  await tx.$executeRaw`UPDATE "PurchaseOrder" SET "supplierId"=${verifiedSupplier.id},"updatedAt"=NOW() WHERE "id"=${canonical.orderId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "status"='NEW'`;
  await tx.$executeRaw`UPDATE "PurchaseDocument" SET "supplierId"=${verifiedSupplier.id},"updatedAt"=NOW() WHERE "id"=${canonical.documentId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "status"='DRAFT'`;
  if(paymentSupplierCorrection)await tx.$executeRaw`UPDATE "StoreTransaction" SET "supplierId"=${verifiedSupplier.id} WHERE "id"=${payment.paymentTransactionId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "type"='SUPPLIER_PAYMENT' AND "reversedAt" IS NULL`;
 }
 if(!posted.length&&!continuing&&!settledCredit){
  await tx.$executeRaw`UPDATE "PurchaseDocument" SET "documentNumber"=${[row.series,row.documentNumber].filter(Boolean).join(" ")},"documentDate"=${new Date(row.issueDate)},"totalGross"=${amount(row.totalGross)},
   "paymentTransactionId"=COALESCE("paymentTransactionId",${payment?.paymentTransactionId||null}),"settlementMode"=CASE WHEN ${Boolean(payment)} THEN 'PAID' ELSE "settlementMode" END,"updatedAt"=NOW()
   WHERE "id"=${canonical.documentId} AND "companyId"=${scope.companyId} AND "status"='DRAFT'`;
  const paymentNote=Math.abs(difference)>.050001?` • Διαφορά πληρωμής ${difference.toFixed(2)} € — απαιτείται έλεγχος`:"";
  await tx.$executeRaw`UPDATE "PurchaseOrder" SET "invoiceNumber"=${[row.series,row.documentNumber].filter(Boolean).join(" ")},"description"=COALESCE("description",'')||${` • Κοινό POS/myDATA • MARK ${row.mark}${paymentNote}`},"updatedAt"=NOW() WHERE "id"=${canonical.orderId} AND "companyId"=${scope.companyId}`;
 }
 for(const alias of aliases){
  if(alias.lineCount>0&&!selectedRows&&!continuing)await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "orderId"=${canonical.orderId} WHERE "orderId"=${alias.orderId}`;
  await tx.$executeRaw`INSERT INTO "InvoiceDraftAlias"("aliasOrderId","aliasDocumentId","companyId","storeId","canonicalOrderId","canonicalDocumentId","inboxId","mark","details","actorId")
   VALUES(${alias.orderId},${alias.documentId},${scope.companyId},${scope.storeId},${canonical.orderId},${canonical.documentId},${row.inboxId},${row.mark},${JSON.stringify(details)}::jsonb,${actorId})`;
  await tx.$executeRaw`UPDATE "PurchaseOrder" SET "status"='MERGED',"updatedAt"=NOW() WHERE "id"=${alias.orderId} AND "companyId"=${scope.companyId}`;
  await tx.$executeRaw`UPDATE "PurchaseDocument" SET "status"='MERGED',"updatedAt"=NOW() WHERE "id"=${alias.documentId} AND "companyId"=${scope.companyId}`;
 }
 const paymentId=common.paymentTransactionId;
 const paymentHandoff=paymentId&&jobRows.find(j=>{
  const handoff=j.resultJson?.posHandoff;
  return handoff?.paymentTransactionId===paymentId&&Number(handoff.pageIndex??0)===0;
 });
 const existingReceipt=paymentId&&jobRows.some(j=>j.resultJson?.mydataPosReceipt?.paymentTransactionId===paymentId);
 // The first job displays the POS photos. Preserve the original payment source
 // so the projected photo receipt does not appear as a second payment binding.
 const distinctPaymentSource=existingReceipt||(paymentHandoff&&paymentHandoff.id!==primary.id);
 const receipt=photoIds.length&&!primary.resultJson?.mydataPosReceipt
  ?{attachmentIds:photoIds,paymentTransactionId:distinctPaymentSource?null:paymentId,receivedAt:jobRows.find(j=>j.resultJson?.posHandoff)?.createdAt||new Date().toISOString(),requiresHumanReceiptReview:true}
  :null;
 for(const j of jobRows)await tx.$executeRaw`UPDATE "AiReaderJob" SET "purchaseDocumentId"=${canonical.documentId},"resultJson"=COALESCE("resultJson",'{}'::jsonb)||${JSON.stringify({commonDraft:common,...(j.id===primary.id&&receipt?{mydataPosReceipt:receipt}:{})})}::jsonb,"updatedAt"=NOW() WHERE "id"=${j.id} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId}`;
 await tx.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"=COALESCE("rawPayload",'{}'::jsonb)||${JSON.stringify({mydataDraftOrderId:canonical.orderId,mydataDraftDocumentId:canonical.documentId,commonDraft:common,...(supplierCorrection||selectedRows?{reconciliationAudit:details}:{})})}::jsonb WHERE "inboxId"=${row.inboxId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId}`;
 return {ok:true,reused:false,orderId:canonical.orderId,documentId:canonical.documentId,aliasOrderIds:common.aliasOrderIds,paymentDifference:difference,requiresPaymentReview:common.requiresPaymentReview,supplierCorrection,paymentSupplierCorrection,stockUpdated:false,paymentChanged:false};
}
// 31/12/2026 (Πανόρμου): a purchase that is already the draft of ANOTHER myDATA
// document (own, different MARK) is a different invoice, unless both carry the same
// number and type: the same number under two MARKs is a correction and stays for review.
export async function purchasesOfOtherMarks(db,row,orders){
 const ids=orders.filter(o=>!o.isMyData).map(o=>o.orderId);
 if(!ids.length||!row.mark)return new Set();
 const linked=await db.$queryRaw`SELECT "mark","series","documentNumber","invoiceType","rawPayload"->>'mydataDraftOrderId' AS "orderId" FROM "MyDataInboundDocument"
  WHERE "companyId"=${row.companyId} AND "storeId"=${row.storeId} AND "inboxId"<>${row.inboxId} AND "rawPayload"->>'mydataDraftOrderId'=ANY(${ids}::text[])`;
 return new Set(ids.filter(id=>{
  const own=linked.filter(x=>x.orderId===id);
  return own.length>0&&own.every(x=>x.mark&&x.mark!==row.mark
   &&(inboundType(x)!==inboundType(row)||!sameInvoiceNumber([x.series,x.documentNumber].filter(Boolean).join(" "),row.series,row.documentNumber)));
 }));
}
// Suppliers often give a credit note the number of its invoice (ΚΑΡΑΔΗΜΑΣ, EURONET).
// The other type blocks only while it is not known to be another myDATA document.
export async function withoutOtherTypeOfOtherMark(db,row,documents){
 const other=documents.filter(d=>d.documentType&&d.documentType!==inboundType(row)&&d.sourceType!=="VALUE_CREDIT");
 const keep=documents.filter(d=>!d.documentType||d.documentType===inboundType(row));
 if(!other.length)return keep;
 // The posted copy of a purchase has the id of its order.
 const orderOf=d=>d.purchaseOrderId||d.id;
 const different=await purchasesOfOtherMarks(db,row,other.map(d=>({orderId:orderOf(d)})));
 return [...keep,...other.filter(d=>!different.has(orderOf(d)))];
}
// Printed numbers of those look-alikes, for the warning on the new draft.
export async function similarPurchasesOfOtherMarks(tx,scope){
 const row=await inbound(tx,scope),orders=await candidateOrders(tx,row),others=await purchasesOfOtherMarks(tx,row,orders);
 return orders.filter(o=>others.has(o.orderId)).slice(0,3).map(o=>o.documentNumber||o.invoiceNumber||"χωρίς αριθμό");
}
// Called during original acquisition. Exact POS-first headers can reuse its
// existing draft; uncertain candidates keep the PDF for the review screen.
export async function attachInboundToExistingDraft(tx,scope,actorId,{reviewOnly=false}={}){
 const row=await inbound(tx,scope),orders=await candidateOrders(tx,row),others=await purchasesOfOtherMarks(tx,row,orders);
 const pos=orders.filter(o=>!o.isMyData&&!others.has(o.orderId));
 if((row.rawPayload?.mydataDraftOrderId||row.jobDocumentId)&&!orders.some(o=>o.isMyData))throw error("Το συνδεδεμένο πρόχειρο έχει διαγραφεί. Δεν δημιουργείται δεύτερο.");
 if(!pos.length){
  const recorded=row.rawPayload?.commonDraft;
  const canonical=recorded?.completed===true&&orders.find(o=>o.isMyData&&o.orderId===recorded.orderId&&o.documentId===recorded.documentId);
  return canonical?{ok:true,reused:true,orderId:canonical.orderId,documentId:canonical.documentId,purchaseOrderId:canonical.orderId,downloaded:false,stockUpdated:false,paymentChanged:false}:null;
 }
 const exact=pos.filter(o=>o.exact);
 if(reviewOnly||exact.length!==1||pos.length!==1)return {reconciliationRequired:true,candidateOrderIds:pos.map(o=>o.orderId),downloaded:false};
 try{
  const result=await reconcileInvoiceDrafts(tx,scope,{posOrderId:exact[0].orderId,automatic:true,actorId});
  return {...result,purchaseOrderId:result.orderId,downloaded:false};
 }
 catch(e){if(e.status===409)return {reconciliationRequired:true,candidateOrderIds:pos.map(o=>o.orderId),downloaded:false};throw e}
}
async function inboundTableExists(tx){const rows=await tx.$queryRaw`SELECT to_regclass('"MyDataInboundDocument"') IS NOT NULL AS "exists"`;return rows[0]?.exists===true}
export async function assertNoUnresolvedInbound(tx,identity){
 if(!await inboundTableExists(tx))return;
 const parts=invoiceNumberParts(identity.documentNumber);if(!parts.number)return;
 const rows=await tx.$queryRaw`SELECT "mark","issuerVat","series","documentNumber","issueDate","invoiceType","totalGross","rawPayload" FROM "MyDataInboundDocument"
  WHERE "companyId"=${identity.companyId} AND "storeId"=${identity.storeId}
   AND (("issuerVat"=${tax(identity.supplierTaxId)} AND ${Boolean(tax(identity.supplierTaxId))}
    AND ("issueDate" AT TIME ZONE 'UTC')::date=${day(identity.documentDate)||null}::date
    AND "totalGross">0 AND ABS("totalGross"-${amount(identity.totalGross)})<=0.050001
    AND (CASE WHEN "invoiceType" LIKE '5.%' THEN 'CREDIT_NOTE' ELSE 'INVOICE' END)=${identity.documentType||"INVOICE"})
   OR ("issuerVat"=${tax(identity.supplierTaxId)} AND ${Boolean(tax(identity.supplierTaxId))}
    AND "issueDate" IS NOT NULL AND "totalGross">0 AND ABS("totalGross"-${amount(identity.totalGross)})<=0.050001
    AND (CASE WHEN "invoiceType" LIKE '5.%' THEN 'CREDIT_NOTE' ELSE 'INVOICE' END)=${identity.documentType||"INVOICE"}
    AND CONCAT_WS(' ',"series","documentNumber") ~ '^[0-9[:space:]]+$'
    AND LTRIM(REGEXP_REPLACE(CONCAT_WS(' ',"series","documentNumber"),'[[:space:]]','','g'),'0')=${longNumericReviewKey(identity.documentNumber)}
    AND ${Boolean(longNumericReviewKey(identity.documentNumber))})
   OR (COALESCE(NULLIF(LTRIM("documentNumber",'0'),''),'0')=${parts.number}
   AND ("issuerVat"=${tax(identity.supplierTaxId)} OR (
    REGEXP_REPLACE(TRANSLATE(UPPER(COALESCE("series",'')),'ABEHIKMNOPTXYZ','ΑΒΕΗΙΚΜΝΟΡΤΧΥΖ'),'[^A-ZΑ-Ω0-9]','','g')=${parts.series}
    AND ("issueDate" AT TIME ZONE 'UTC')::date=${day(identity.documentDate)||null}::date
    AND ABS("totalGross"-${amount(identity.totalGross)})<=0.050001
    AND (CASE WHEN "invoiceType" LIKE '5.%' THEN 'CREDIT_NOTE' ELSE 'INVOICE' END)=${identity.documentType||"INVOICE"})))) LIMIT 21`;
 if(rows.length>20)throw error("Πολλά πιθανά παραστατικά· έλεγξε τη θυρίδα πριν από νέα πληρωμή ή πρόχειρο.");
 const receiptMatches=rows.filter(r=>sameSupplierReceiptForReview({...identity,documentType:identity.documentType||"INVOICE"},
  {supplierTaxId:r.issuerVat,documentDate:r.issueDate,documentType:inboundType(r),totalGross:r.totalGross}));
 const exactHeader=rows.filter(r=>tax(identity.supplierTaxId)&&tax(r.issuerVat)===tax(identity.supplierTaxId)&&inboundType(r)===(identity.documentType||"INVOICE")&&sameInvoiceNumber(identity.documentNumber,r.series,r.documentNumber)&&day(r.issueDate)===day(identity.documentDate)&&Math.abs(amount(r.totalGross)-amount(identity.totalGross))<=.050001);
 // An explicitly selected exact invoice is not a duplicate of another invoice
 // merely sharing supplier/day/amount. Payment and receipt checks still follow.
 if(exactHeader.length!==1&&receiptMatches.some(r=>!sameInvoiceNumber(identity.documentNumber,r.series,r.documentNumber)))throw error("Υπάρχει παραστατικό myDATA με ίδιο προμηθευτή, ημερομηνία, τύπο και κοντινό ποσό, αλλά διαφορετικό αριθμό. Έλεγξε τα δύο πρωτότυπα στο BackOffice πριν από νέα πληρωμή ή πρόχειρο.","INVOICE_HEADER_REVIEW_REQUIRED");
 if(rows.some(r=>sameGroupedNumberReceiptForReview({...identity,documentType:identity.documentType||"INVOICE"},{supplierTaxId:r.issuerVat,documentNumber:[r.series,r.documentNumber].filter(Boolean).join(" "),documentDate:r.issueDate,documentType:inboundType(r),totalGross:r.totalGross})&&!sameInvoiceIdentityForReview({...identity,documentType:identity.documentType||"INVOICE"},{documentNumber:[r.series,r.documentNumber].filter(Boolean).join(" "),documentDate:r.issueDate,documentType:inboundType(r),totalGross:r.totalGross})))throw error("Υπάρχει πιθανό ίδιο παραστατικό myDATA με διαφορετική ημερομηνία ή μορφή αριθμού. Έλεγξε τα δύο πρωτότυπα στο BackOffice πριν από νέα πληρωμή ή πρόχειρο.","INVOICE_HEADER_REVIEW_REQUIRED");
 const sameSupplier=rows.filter(r=>tax(identity.supplierTaxId)&&tax(r.issuerVat)===tax(identity.supplierTaxId));
 const crossSupplier=rows.filter(r=>(!tax(identity.supplierTaxId)||tax(r.issuerVat)!==tax(identity.supplierTaxId))&&sameInvoiceIdentityForReview(
  {...identity,documentType:identity.documentType||"INVOICE"},{documentNumber:[r.series,r.documentNumber].filter(Boolean).join(" "),documentDate:r.issueDate,documentType:inboundType(r),totalGross:r.totalGross}));
 if(crossSupplier.length)throw error(`Πιθανό διπλό τιμολόγιο ${identity.documentNumber}: ίδιος αριθμός, ημερομηνία και ποσό στη θυρίδα myDATA, αλλά διαφορετικό ή κενό ΑΦΜ. Έλεγξε τα πρωτότυπα και τον προμηθευτή πριν από νέα πληρωμή ή πρόχειρο.`,"INVOICE_SUPPLIER_IDENTITY_REVIEW");
 const exact=sameSupplier.filter(r=>sameInvoiceNumber(identity.documentNumber,r.series,r.documentNumber)&&day(r.issueDate)===day(identity.documentDate)&&Math.abs(amount(r.totalGross)-amount(identity.totalGross))<=.050001);
 if(sameSupplier.length&&exact.length!==1)throw error("Υπάρχει πιθανό ίδιο τιμολόγιο στη θυρίδα myDATA με διαφορετικά στοιχεία. Αντιστοίχισε τα πρωτότυπα στο BackOffice πριν από νέα πληρωμή ή πρόχειρο.","INVOICE_HEADER_REVIEW_REQUIRED");
}
// Covers the race where myDATA created its shell after POS's initial precheck.
// Payment validation has already run in the POS route; this binds stored pages.
export async function reuseInboundDraftForPosJob(tx,identity,{jobId,paymentTransactionId=null,additionalPageJobIds=null}){
 if(!await inboundTableExists(tx))return null;
 await assertNoUnresolvedInbound(tx,identity);
 const numeric=invoiceNumberParts(identity.documentNumber).number;
 const rows=await tx.$queryRaw`SELECT m.*,i."attachmentId",j."id" AS "originalJobId",j."resultJson",d."id" AS "documentId",d."paymentTransactionId",d."documentNumber" AS "purchaseNumber",d."documentType",o."id" AS "orderId"
  FROM "MyDataInboundDocument" m JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
  JOIN "AiReaderJob" j ON j."attachmentId"=i."attachmentId" AND j."companyId"=m."companyId" AND j."storeId"=m."storeId"
  JOIN "PurchaseDocument" d ON d."id"=j."purchaseDocumentId" AND d."companyId"=m."companyId" AND d."storeId"=m."storeId"
  JOIN "PurchaseOrder" o ON o."sourceDocumentId"=d."id" AND o."companyId"=m."companyId" AND o."storeId"=m."storeId"
  WHERE m."companyId"=${identity.companyId} AND m."storeId"=${identity.storeId} AND m."issuerVat"=${tax(identity.supplierTaxId)}
   AND COALESCE(NULLIF(LTRIM(m."documentNumber",'0'),''),'0')=${numeric}
   AND (${invoiceNumberParts(identity.documentNumber).series}='' OR REGEXP_REPLACE(TRANSLATE(UPPER(COALESCE(m."series",'')),'ABEHIKMNOPTXYZ','ΑΒΕΗΙΚΜΝΟΡΤΧΥΖ'),'[^A-ZΑ-Ω0-9]','','g')=${invoiceNumberParts(identity.documentNumber).series}) AND d."status"='DRAFT' AND o."status"='NEW' LIMIT 2`;
 if(!rows.length)return null;
 if(rows.length!==1)throw error("Πολλαπλά πρόχειρα myDATA απαιτούν έλεγχο πριν από τη σύνδεση POS.");
 const row=rows[0];
 if(!sameInvoiceNumber(identity.documentNumber,row.series,row.documentNumber)||day(row.issueDate)!==day(identity.documentDate)||Math.abs(amount(row.totalGross)-amount(identity.totalGross))>.050001||row.documentType!==identity.documentType)throw error("Τα στοιχεία POS και myDATA δεν συμφωνούν για κοινό πρόχειρο.");
 if(row.paymentTransactionId&&row.paymentTransactionId!==paymentTransactionId)throw error("Η κοινή αγορά έχει διαφορετική πληρωμή· δεν αντικαθίσταται.");
 if(row.resultJson?.mydataPosReceipt?.receivedAt)throw error("Το τιμολόγιο έχει ήδη παραληφθεί από POS· δεν συνδέεται δεύτερη υποβολή.");
 const jobs=await tx.$queryRaw`SELECT "id","resultJson","attachmentId" FROM "AiReaderJob" WHERE "id"=${jobId} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId} LIMIT 1`;
 if(!jobs[0])throw error("Δεν βρέθηκε η αποθηκευμένη παραλαβή POS.");
 const ids=[...new Set([jobId,...(additionalPageJobIds??jobs[0].resultJson?.posHandoff?.pageJobIds??[])])];
 if(ids.length>5)throw error("Περισσότερες από πέντε σελίδες POS απαιτούν έλεγχο.");
 const pages=await tx.$queryRaw`SELECT j."id",j."attachmentId",j."purchaseDocumentId",a."mimeType" FROM "AiReaderJob" j
  JOIN "DocumentAttachment" a ON a."id"=j."attachmentId" AND a."companyId"=j."companyId" AND a."storeId"=j."storeId"
  WHERE j."companyId"=${identity.companyId} AND j."storeId"=${identity.storeId} AND j."id"=ANY(${ids}::text[]) ORDER BY j."id"`;
 if(pages.length!==ids.length||pages.some(p=>p.purchaseDocumentId&&p.purchaseDocumentId!==row.documentId))throw error("Οι φωτογραφίες ανήκουν σε διαφορετικό πρόχειρο.");
 const orderedPages=additionalPageJobIds?ids.map(id=>pages.find(page=>page.id===id)):pages;
 const handoff=jobs[0].resultJson?.posHandoff;
 const paymentSourceJobId=paymentTransactionId&&handoff?.paymentTransactionId===paymentTransactionId&&String(handoff.pageIndex??0)==='0'?jobId:null;
 const receipt={attachmentIds:[...new Set(orderedPages.map(p=>p.attachmentId))],paymentTransactionId,receivedAt:new Date().toISOString(),requiresHumanReceiptReview:true,...(paymentSourceJobId?{paymentSourceJobId}:{})};
 const commonDraft={completed:true,documentId:row.documentId,orderId:row.orderId,inboxId:row.inboxId,mark:row.mark,paymentTransactionId,requiresPaymentReview:false};
 if(additionalPageJobIds)for(const page of orderedPages)await tx.$executeRaw`UPDATE "AiReaderJob"
  SET "status"=${page.id===jobId?"AWAITING_APPROVAL":"MERGED_PAGE"},"updatedAt"=NOW()
  WHERE "id"=${page.id} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId}`;
 for(const page of pages)await tx.$executeRaw`UPDATE "AiReaderJob" SET "purchaseDocumentId"=${row.documentId},"resultJson"=COALESCE("resultJson",'{}'::jsonb)||${JSON.stringify(page.id===paymentSourceJobId?{commonDraft}:{})}::jsonb,"updatedAt"=NOW() WHERE "id"=${page.id} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId}`;
 await tx.$executeRaw`UPDATE "AiReaderJob" SET "resultJson"=COALESCE("resultJson",'{}'::jsonb)||${JSON.stringify({mydataPosReceipt:receipt})}::jsonb,"updatedAt"=NOW() WHERE "id"=${row.originalJobId} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId}`;
 await tx.$executeRaw`UPDATE "PurchaseDocument" SET "paymentTransactionId"=COALESCE("paymentTransactionId",${paymentTransactionId}),"settlementMode"=CASE WHEN ${Boolean(paymentTransactionId)} THEN 'PAID' ELSE "settlementMode" END,"updatedAt"=NOW() WHERE "id"=${row.documentId} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId}`;
 await tx.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||${JSON.stringify({mydataPosReceipt:receipt,mydataDraftOrderId:row.orderId,mydataDraftDocumentId:row.documentId})}::jsonb WHERE "inboxId"=${row.inboxId} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId}`;
 return {documentId:row.documentId,orderId:row.orderId,reused:true,myDataMatched:true};
}
export async function assertInvoiceStockAvailable(tx,{companyId,storeId,sourceDocumentId,orderId=null,allowReopenedOrder=false}){
 await lockInvoiceStore(tx,companyId,storeId);
 if(!allowReopenedOrder){const reopened=await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND ("id"=${orderId} OR "sourceDocumentId"=${sourceDocumentId}) AND "reopenVersion">0 LIMIT 1`;if(reopened.length)throw error("Η αγορά έχει επαναφερθεί. Οριστικοποίησε την ίδια παραγγελία από τις Παραγγελίες και Αγορές.");}
 const alias=await invoiceAlias(tx,companyId,{orderId,documentId:sourceDocumentId});
 if(alias)throw Object.assign(error("Το δεύτερο πρόχειρο έχει ενοποιηθεί. Άνοιξε την κοινή αγορά· δεν έγινε δεύτερη καταχώρηση.","INVOICE_DRAFT_MERGED"),{canonicalOrderId:alias.canonicalOrderId});
 const posted=await tx.$queryRaw`SELECT * FROM "InvoiceStockPosting" WHERE "companyId"=${companyId} AND "sourceDocumentId"=${sourceDocumentId} LIMIT 1`;
 if(posted[0])throw error("Το κοινό τιμολόγιο έχει ήδη ενημερώσει την αποθήκη. Δεν έγινε δεύτερη καταχώρηση.","INVOICE_ALREADY_POSTED");
 const legacy=await tx.$queryRaw`SELECT "id" FROM "PurchaseDocument" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND ("id"=${sourceDocumentId} OR "id"=${orderId}) AND "status"='APPROVED' LIMIT 1`;
 const legacyOrders=await tx.$queryRaw`SELECT p."orderId" FROM "PurchaseOrderPosting" p JOIN "PurchaseOrder" o ON o."id"=p."orderId" AND o."companyId"=p."companyId" WHERE p."companyId"=${companyId} AND o."storeId"=${storeId} AND o."sourceDocumentId"=${sourceDocumentId} LIMIT 1`;
 if(legacy.length||legacyOrders.length)throw error("Το πρωτότυπο έχει ήδη εγκριθεί στην αποθήκη. Δεν έγινε δεύτερη καταχώρηση.","INVOICE_ALREADY_POSTED");
 if(await inboundTableExists(tx)){await assertNoLineEvidenceDuplicate(tx,{companyId,storeId,sourceDocumentId});await assertNotCombinedInvoices(tx,{companyId,storeId,sourceDocumentId});}
 // Check both approval entry points, even when no orderId was supplied. The
 // store lock serializes concurrent postings; aliases retain MERGED status.
 const current=await tx.$queryRaw`SELECT d."id",d."documentNumber",d."documentDate",d."documentType",d."totalGross",s."taxId" AS "supplierTaxId" FROM "PurchaseDocument" d
  LEFT JOIN "Supplier" s ON s."id"=d."supplierId" AND s."companyId"=d."companyId"
  WHERE d."id"=${sourceDocumentId} AND d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."sourceType"='POS_OCR_DRAFT' LIMIT 1`;
 if(current[0]){
  const doc=current[0],parts=invoiceNumberParts(doc.documentNumber);
  if(parts.number){
   const duplicates=await tx.$queryRaw`SELECT d."id",d."documentNumber",d."documentDate",d."documentType",d."totalGross",o."id" AS "orderId",s."taxId" AS "supplierTaxId"
    FROM "PurchaseDocument" d JOIN "PurchaseOrder" o ON o."sourceDocumentId"=d."id" AND o."companyId"=d."companyId" AND o."storeId"=d."storeId"
    LEFT JOIN "Supplier" s ON s."id"=d."supplierId" AND s."companyId"=d."companyId"
    WHERE d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."id"<>${sourceDocumentId} AND d."sourceType"='POS_OCR_DRAFT'
     AND d."status" IN ('DRAFT','APPROVED') AND o."status" IN ('NEW','FINAL','INVOICED')
     AND d."documentType"=${doc.documentType} AND ((d."documentDate" AT TIME ZONE 'UTC')::date=${day(doc.documentDate)}::date
      OR (d."documentDate" IS NOT NULL AND REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g')=${tax(doc.supplierTaxId)} AND ${Boolean(tax(doc.supplierTaxId))}
       AND d."documentNumber" ~ '^[0-9[:space:]]+$'
       AND LTRIM(REGEXP_REPLACE(d."documentNumber",'[[:space:]]','','g'),'0')=${longNumericReviewKey(doc.documentNumber)} AND ${Boolean(longNumericReviewKey(doc.documentNumber))}))
     AND ABS(d."totalGross"-${amount(doc.totalGross)})<=0.050001
     AND ((REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g')=${tax(doc.supplierTaxId)} AND ${Boolean(tax(doc.supplierTaxId))})
     OR (COALESCE(NULLIF(LTRIM(SUBSTRING(d."documentNumber" FROM '([0-9]+)[^0-9]*$'),'0'),''),'0')=${parts.number}
     AND (${parts.number.length>=4} OR REGEXP_REPLACE(TRANSLATE(UPPER(REGEXP_REPLACE(COALESCE(d."documentNumber",''),'[0-9]+[^0-9]*$','')),'ABEHIKMNOPTXYZ','ΑΒΕΗΙΚΜΝΟΡΤΧΥΖ'),'[^A-ZΑ-Ω0-9]','','g')=${parts.series}))) LIMIT 21`;
   const acknowledged=duplicates.length?await acknowledgedDuplicates(tx,{companyId,storeId,sourceDocumentId}):new Set();
   const flagged=duplicates.filter(other=>!acknowledged.has('DOC:'+other.id)&&(sameInvoiceIdentityForReview(doc,other)||sameSupplierReceiptForReview(doc,other)||sameNumberReceiptForReview(doc,other)||sameGroupedNumberReceiptForReview(doc,other)));
   const other=flagged[0],when=other?.documentDate?new Date(other.documentDate).toISOString().slice(0,10).split("-").reverse().join("/"):null;
   if(duplicates.length>20||flagged.length)throw Object.assign(error(`Πιθανό διπλό τιμολόγιο ${doc.documentNumber}: υπάρχουν δύο ενεργά πρόχειρα με κοινά στοιχεία προμηθευτή ή αριθμού, ημερομηνία, τύπο και κοντινό ποσό.${other?` Θεωρείται διπλό με το ${other.documentNumber||"χωρίς αριθμό"}${when?` της ${when}`:""} (${Number(other.totalGross).toFixed(2).replace(".",",")} €).`:""} Έλεγξε τα πρωτότυπα και τον προμηθευτή πριν από την καταχώρηση. Δεν έγινε κίνηση αποθήκης.`,"INVOICE_DUPLICATE_REVIEW_REQUIRED"),other?{duplicateOf:{documentId:other.id,orderId:other.orderId,documentNumber:other.documentNumber,documentDate:other.documentDate,totalGross:Number(other.totalGross)}}:{});
  }
 }
 const manualDuplicate=await findManualDuplicate(tx,{companyId,storeId,orderId},{numberParts:invoiceNumberParts,seriesReadingOf});
 if(manualDuplicate)throw manualDuplicateError(manualDuplicate);
 if(orderId&&await inboundTableExists(tx)){
  const originals=await tx.$queryRaw`SELECT m.* FROM "MyDataInboundDocument" m
   JOIN "Supplier" s ON REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g')=m."issuerVat" AND s."companyId"=m."companyId"
   JOIN "PurchaseOrder" o ON o."supplierId"=s."id" AND o."companyId"=s."companyId" AND o."storeId"=m."storeId"
   WHERE o."id"=${orderId} AND m."companyId"=${companyId} AND m."storeId"=${storeId}
    AND COALESCE(NULLIF(LTRIM(m."documentNumber",'0'),''),'0')=COALESCE(NULLIF(LTRIM(SUBSTRING(o."invoiceNumber" FROM '([0-9]+)[^0-9]*$'),'0'),''),'0') LIMIT 21`;
  if(originals.some(row=>row.rawPayload?.commonDraft?.completed&&row.rawPayload.commonDraft.orderId===orderId))return;
  // A look-alike of another MARK has already passed the acknowledged check above.
  for(const row of originals){const others=await candidateOrders(tx,row),different=await purchasesOfOtherMarks(tx,row,others);if(others.some(o=>o.orderId!==orderId&&!different.has(o.orderId)))throw error("Υπάρχουν δύο ενεργά πρόχειρα για έλεγχο POS/myDATA. Κάνε πρώτα αντιστοίχιση των πρωτοτύπων· δεν έγινε κίνηση αποθήκης.");}
 }
}
export async function recordInvoiceStockPosting(tx,{companyId,storeId,sourceDocumentId,orderId=null,postedDocumentId,path}){
 await tx.$executeRaw`INSERT INTO "InvoiceStockPosting"("companyId","sourceDocumentId","storeId","orderId","postedDocumentId","path") VALUES(${companyId},${sourceDocumentId},${storeId},${orderId},${postedDocumentId},${path})`;
}

// 26/12/2026: an older invoice entered late must not replace the cost of a newer purchase.
// Product cost is company-wide, so every store's posted purchases count. Same-day invoices keep the entry order,
// and a wrongly read future date never blocks a cost.
export async function productIdsWithNewerPurchase(tx,{companyId,orderId}){
 const rows=await tx.$queryRaw`
  WITH current_order AS (
   SELECT o."id",COALESCE(d."documentDate",o."createdAt")::date AS "day"
   FROM "PurchaseOrder" o LEFT JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId"
   WHERE o."id"=${orderId} AND o."companyId"=${companyId}
  )
  SELECT DISTINCT l."productId" FROM current_order c
  JOIN "PurchaseOrderLine" l ON l."orderId"=c."id" AND l."productId" IS NOT NULL
  WHERE EXISTS (
   SELECT 1 FROM "PurchaseOrderLine" nl
   JOIN "PurchaseOrder" n ON n."id"=nl."orderId" AND n."companyId"=${companyId} AND n."status" IN ('FINAL','INVOICED')
   JOIN "PurchaseOrderPosting" np ON np."orderId"=n."id"
   LEFT JOIN "PurchaseDocument" nd ON nd."id"=n."sourceDocumentId" AND nd."companyId"=n."companyId"
   WHERE nl."productId"=l."productId" AND n."id"<>c."id" AND nl."netAmount">0.01
    AND COALESCE(nd."documentType",'INVOICE')<>'CREDIT_NOTE'
    AND COALESCE(nd."documentDate",n."createdAt")::date>c."day"
    AND COALESCE(nd."documentDate",n."createdAt")::date<=CURRENT_DATE+1
  )`;
 return new Set(rows.map(row=>row.productId));
}
