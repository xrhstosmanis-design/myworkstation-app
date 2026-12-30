import {executeHotTableBootstrap} from "../hot-table-schema.js";
import crypto from "node:crypto";
import {z} from "zod";
import {lockInvoiceStore,invoiceNumberParts} from "../lib/invoice-common-draft.js";
import {mappingConfirmationUserId} from "../lib/supplier-mapping-confirmation-actor.js";

import {requireStaffGrant} from "./backoffice-staff-access.js";

async function authorizeTransition(db,actor,storeId,capability){
 if(actor?.staffAccess===true){
  if(actor.storeId!==storeId)throw fail("Επίλεξε το επιτρεπόμενο κατάστημα της παραγγελίας.",403);
  await requireStaffGrant(db,actor,storeId,capability);
  return;
 }
 requireReopenActor(actor,storeId);
}

const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]),schemas=new WeakMap();
const fail=(message,status=409)=>Object.assign(new Error(message),{status});
const n=v=>Number(v||0),round=v=>Math.round(v*10000)/10000;
const raw=(db,sql,...values)=>db.$queryRawUnsafe(sql,...values);
const run=(db,sql,...values)=>db.$executeRawUnsafe(sql,...values);
export const reopenSchema=z.object({storeId:z.string().min(1).max(160),version:z.string().regex(/^[a-f0-9]{64}$/),reason:z.string().trim().min(5).max(500),confirm:z.literal(true),confirmNegativeStock:z.boolean().optional()}).strict();
export function requireReopenActor(actor,storeId){
 if(!actor?.id||!actor.companyId||actor.tokenType==="STORE_OPERATOR"||!roles.has(actor.role))throw fail("Η επαναφορά επιτρέπεται μόνο σε Super Admin, Ιδιοκτήτη ή υπεύθυνο διαχείρισης.",403);
 if(!storeId||actor.storeId&&String(actor.storeId)!==storeId)throw fail("Επίλεξε το επιτρεπόμενο κατάστημα της παραγγελίας.",403);
}
export async function ensurePurchaseOrderReopenSchema(db){
 if(!schemas.has(db))schemas.set(db,(async()=>{
  await executeHotTableBootstrap(db,'ALTER TABLE "PurchaseOrder" ADD COLUMN IF NOT EXISTS "reopenVersion" INTEGER NOT NULL DEFAULT 0');
  await run(db,`CREATE TABLE IF NOT EXISTS "PurchaseOrderReopenAudit" (
   "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"orderId" TEXT NOT NULL,
   "previewVersion" TEXT NOT NULL,"orderVersion" INTEGER NOT NULL,"reason" TEXT NOT NULL,"actorId" TEXT NOT NULL,"actorName" TEXT NOT NULL,"actorRole" TEXT NOT NULL,
   "snapshot" JSONB NOT NULL,"result" JSONB NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE("companyId","orderId","previewVersion"))`);
  await run(db,`CREATE TABLE IF NOT EXISTS "PurchaseOrderReopenMovement" (
   "movementId" TEXT PRIMARY KEY,"reopenId" TEXT NOT NULL REFERENCES "PurchaseOrderReopenAudit"("id"),"companyId" TEXT NOT NULL,"orderId" TEXT NOT NULL,"reversalMovementId" TEXT NOT NULL UNIQUE)`);
  await run(db,`CREATE INDEX IF NOT EXISTS "PurchaseOrderReopenAudit_order_idx" ON "PurchaseOrderReopenAudit"("companyId","orderId","orderVersion")`);
  await run(db,`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
 })().catch(e=>{schemas.delete(db);throw e}));return schemas.get(db);
}
async function tableExists(tx,name){return (await raw(tx,'SELECT to_regclass($1) IS NOT NULL AS "exists"','"'+name+'"'))[0]?.exists===true}
async function load(tx,actor,orderId,storeId,capability){
 const companyId=actor.companyId;
 const [order]=await raw(tx,`SELECT o.* FROM "PurchaseOrder" o JOIN "Store" s ON s."id"=o."storeId" AND s."companyId"=o."companyId" WHERE o."id"=$1 AND o."companyId"=$2 AND o."storeId"=$3 FOR UPDATE OF o`,orderId,companyId,storeId);
 if(!order)throw fail("Δεν βρέθηκε η παραγγελία στο επιλεγμένο κατάστημα.",404);
 if(!["FINAL","INVOICED"].includes(order.status))throw fail("Επαναφέρεται μόνο οριστικοποιημένη ή τιμολογημένη παραγγελία. Ανανέωσε την προβολή.");
 const postings=await raw(tx,'SELECT * FROM "PurchaseOrderPosting" WHERE "orderId"=$1 AND "companyId"=$2 FOR UPDATE',orderId,companyId);
 const stockPostings=await raw(tx,'SELECT * FROM "InvoiceStockPosting" WHERE "companyId"=$1 AND ("orderId"=$2 OR "sourceDocumentId"=$3) FOR UPDATE',companyId,orderId,order.sourceDocumentId||orderId);
 const creditCancellation=capability==="invoices.cancel"&&Boolean(order.sourceDocumentId)&&postings[0]?.purchaseDocumentId===order.sourceDocumentId;
 const postedDocumentId=creditCancellation?order.sourceDocumentId:order.id;
 if(postings.length!==1||postings[0].purchaseDocumentId!==postedDocumentId||stockPostings.length!==1||stockPostings[0].storeId!==storeId||stockPostings[0].orderId!==orderId||stockPostings[0].postedDocumentId!==postedDocumentId||stockPostings[0].sourceDocumentId!==(order.sourceDocumentId||orderId)||stockPostings[0].path!=="PURCHASE_ORDER")throw fail("Η ιστορική καταχώριση αποθήκης χρειάζεται έλεγχο. Δεν έγινε επαναφορά.");
 const documents=await raw(tx,`SELECT "id","companyId","storeId","supplierId","documentType","documentNumber","documentDate","totalNet","totalVat","totalGross","status","sourceType","purchaseOrderId","paymentTransactionId","settlementMode","updatedAt" FROM "PurchaseDocument" WHERE "companyId"=$1 AND "storeId"=$2 AND ("id"=$3 OR "id"=$4 OR "purchaseOrderId"=$3) ORDER BY "id" FOR UPDATE`,companyId,storeId,order.id,order.sourceDocumentId||order.id);
 const document=documents.find(d=>d.id===postedDocumentId);
 if(creditCancellation&&(documents.length!==1||document?.documentType!=="CREDIT_NOTE"||document.status!=="APPROVED"||document.supplierId!==order.supplierId||document.purchaseOrderId!==order.id))throw fail("Δεν επιβεβαιώθηκε η αρχική καταχώριση του πιστωτικού.");
 if(!creditCancellation){
 if(!document||document.status!=="APPROVED"||document.sourceType!=="PURCHASE_ORDER"||document.documentType!=="INVOICE"||document.supplierId!==order.supplierId||documents.some(d=>d.documentType!=="INVOICE"||d.id!==order.id&&d.status!=="DRAFT"))throw fail("Η επαναφορά αφορά κανονικό εισερχόμενο τιμολόγιο με τεκμηριωμένη καταχώριση. Πιστωτικά ή διαφορετικές συνδεδεμένες εγκρίσεις χρειάζονται χωριστό έλεγχο.");
 if(order.sourceType==="POS_OCR_DRAFT"&&(!order.sourceDocumentId||order.sourceDocumentId===order.id||!documents.some(d=>d.id===order.sourceDocumentId&&d.purchaseOrderId===order.id)))throw fail("Δεν επιβεβαιώθηκε το αρχικό παραστατικό POS.");
 }
 const documentIds=documents.map(d=>d.id);
 if(order.sourceType==="POS_OCR_DRAFT"&&await tableExists(tx,"SupplierTurnoverCreditAllocation")){
  const allocations=await raw(tx,`SELECT 1 FROM "SupplierTurnoverCreditAllocation"
   WHERE "companyId"=$1 AND ("purchaseDocumentId"=ANY($2::text[]) OR "creditDocumentId"=ANY($2::text[])) LIMIT 1`,companyId,documentIds);
  if(allocations.length)throw fail("Το παραστατικό έχει συνδεδεμένο συμψηφισμό πιστωτικού τζίρου. Χρειάζεται πρώτα έλεγχος του συμψηφισμού.");
 }
 const lines=await raw(tx,'SELECT * FROM "PurchaseOrderLine" WHERE "orderId"=$1 ORDER BY "id" FOR UPDATE',orderId);
 const documentLines=await raw(tx,'SELECT * FROM "PurchaseDocumentLine" WHERE "purchaseDocumentId"=ANY($1::text[]) ORDER BY "id" FOR UPDATE',documentIds);
 if(lines.length>2500||documentLines.length>5000)throw fail("Το μεγάλο παραστατικό χρειάζεται χωριστό έλεγχο.");
 const movementSource=creditCancellation?"CREDIT_NOTE_APPROVAL":"PURCHASE_ORDER";
 const movements=await raw(tx,`SELECT m.* FROM "StockMovement" m WHERE $1::text IS NOT NULL AND m."storeId"=$2 AND m."sourceType"=$4 AND m."sourceId"=$3 AND NOT EXISTS (SELECT 1 FROM "PurchaseOrderReopenMovement" r WHERE r."movementId"=m."id") ORDER BY m."id" FOR UPDATE OF m`,companyId,storeId,postedDocumentId,movementSource);
 if(movements.length>10000||movements.some(m=>!Number.isFinite(n(m.quantity))||(creditCancellation?m.movementType!=="SUPPLIER_RETURN"||n(m.quantity)>=0:!["PURCHASE","PURCHASE_PACK_CORRECTION"].includes(m.movementType)||n(m.quantity)<0)))throw fail("Δεν επιβεβαιώθηκαν οι αρχικές κινήσεις και οι μετατροπές συσκευασίας. Δεν έγινε επαναφορά.");
 const expectedBase=new Map(),postedBase=new Map();
 const trackedCreditProducts=creditCancellation?new Set((await raw(tx,'SELECT "id" FROM "Product" WHERE "companyId"=$1 AND "id"=ANY($2::text[]) AND "trackStock"=TRUE',companyId,documentLines.map(line=>line.productId).filter(Boolean))).map(product=>product.id)):null;
 for(const line of documentLines.filter(l=>l.purchaseDocumentId===postedDocumentId&&l.productId&&(!trackedCreditProducts||trackedCreditProducts.has(l.productId))))expectedBase.set(line.productId,round((expectedBase.get(line.productId)||0)+(creditCancellation?-1:1)*n(line.quantity)));
 const selectionAudit=await tableExists(tx,"StoreOperatorAudit")?await raw(tx,`SELECT "details" FROM "StoreOperatorAudit" WHERE "companyId"=$1 AND "storeId"=$2 AND "eventType"='INVOICE_STOCK_LINES_EXCLUDED' AND "details"->>'orderId'=$3 AND "details"->>'purchaseDocumentId'=$3 AND "details"->>'reopenVersion'=$4 ORDER BY "id" LIMIT 2`,companyId,storeId,orderId,String(n(order.reopenVersion))):[];
 if(selectionAudit.length){
  const excluded=selectionAudit[0].details?.excludedStockLineIds;
  if(selectionAudit.length!==1||!Array.isArray(excluded)||!excluded.length||new Set(excluded).size!==excluded.length)throw fail("Δεν επιβεβαιώθηκαν οι εξαιρέσεις αποθήκης.");
  const linesById=new Map(lines.map(line=>[line.id,line]));
  for(const id of excluded){
   const line=linesById.get(id);
   if(!line?.productId||!expectedBase.has(line.productId))throw fail("Δεν επιβεβαιώθηκαν οι εξαιρέσεις αποθήκης.");
   const remaining=round(expectedBase.get(line.productId)-n(line.quantity));
   expectedBase.set(line.productId,remaining);
  }
  for(const [productId,quantity] of expectedBase)if(quantity===0)expectedBase.delete(productId);
 }else if(!creditCancellation&&!movements.length)throw fail("Δεν επιβεβαιώθηκαν οι αρχικές κινήσεις αποθήκης.");
 for(const m of movements.filter(m=>m.movementType===(creditCancellation?"SUPPLIER_RETURN":"PURCHASE")))postedBase.set(m.productId,round((postedBase.get(m.productId)||0)+n(m.quantity)));
 if(expectedBase.size!==postedBase.size||[...expectedBase].some(([productId,qty])=>!Number.isFinite(qty)||Math.abs(qty-(postedBase.get(productId)??NaN))>0.00001||!postedBase.has(productId)))throw fail("Οι αρχικές κινήσεις δεν συμφωνούν με τις καταχωρημένες γραμμές. Δεν έγινε επαναφορά.");
 const quantities=new Map();for(const m of movements)quantities.set(m.productId,round((quantities.get(m.productId)||0)+n(m.quantity)));
 const stocks=await raw(tx,`SELECT sp.*,p."name" AS "productName",p."sku" FROM "StoreProduct" sp JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=$1 WHERE sp."storeId"=$2 AND sp."productId"=ANY($3::text[]) ORDER BY sp."productId" FOR UPDATE OF sp`,companyId,storeId,[...quantities.keys()]);
 if(stocks.length!==quantities.size||stocks.some(s=>!Number.isFinite(n(s.currentStock))))throw fail("Δεν επιβεβαιώθηκαν όλα τα υπόλοιπα αποθήκης.");
 const hasPack=await tableExists(tx,"PurchaseOrderPackCorrection");
 const pack=hasPack?await raw(tx,'SELECT * FROM "PurchaseOrderPackCorrection" WHERE "orderId"=$1 AND "companyId"=$2 FOR UPDATE',orderId,companyId):[];
 if(pack.length){let details;try{details=JSON.parse(pack[0].details)}catch{throw fail("Η μετατροπή συσκευασίας δεν έχει ολοκληρωθεί.")}
  if(selectionAudit.length&&Array.isArray(details))details=details.filter(row=>row.stockQty!==0||row.postedQty!==0||row.delta!==0);
  if(!Array.isArray(details)||details.length!==quantities.size||details.some(row=>!quantities.has(row.productId)||!Number.isFinite(n(row.stockQty))||Math.abs(n(row.stockQty)-quantities.get(row.productId))>0.00001))throw fail("Οι κινήσεις συσκευασίας δεν συμφωνούν με το καταγεγραμμένο ιστορικό.");
 }
 const adjustments=await tableExists(tx,"PurchaseDocumentAdjustment")?await raw(tx,'SELECT "id","status" FROM "PurchaseDocumentAdjustment" WHERE "companyId"=$1 AND "purchaseDocumentId"=ANY($2::text[]) AND "status"=\'APPROVED\' ORDER BY "id" FOR UPDATE',companyId,documentIds):[];
 if(adjustments.length)throw fail("Υπάρχει εγκεκριμένη επιστροφή ή προσαρμογή. Χρειάζεται πρώτα έλεγχος της συνδεδεμένης πράξης.");
 if(creditCancellation){
  const applied=await raw(tx,`SELECT "id" FROM "StoreOperatorAudit"
   WHERE "companyId"=$1 AND "storeId"=$2 AND "eventType"='SUPPLIER_CREDIT_CASH_APPLIED'
    AND "details"->>'creditDocumentId'=$3 LIMIT 1`,companyId,storeId,document.id);
  if(document.paymentTransactionId||applied.length)throw fail("Το πιστωτικό έχει συνδεδεμένη πληρωμή ή συμψηφισμό. Χρειάζεται πρώτα έλεγχος της οικονομικής κίνησης.");
 }
 const paymentIds=documents.map(d=>d.paymentTransactionId).filter(Boolean);
 const payments=await raw(tx,`SELECT "id","storeId","supplierId","type","amount","occurredAt","invoiceDocumentNumber","attachmentFilename","reversedAt" FROM "StoreTransaction" WHERE "companyId"=$1 AND "storeId"=$2 AND ("id"=ANY($3::text[]) OR "attachmentFilename"=ANY($4::text[])) ORDER BY "id" FOR SHARE`,companyId,storeId,paymentIds,documentIds);
 const countedProducts=capability==="invoices.reopen"&&movements.length
  ? await raw(tx,`SELECT DISTINCT sl."productId"
    FROM "StocktakeLine" sl JOIN "Stocktake" st ON st."id"=sl."stocktakeId"
    JOIN "StockMovement" m ON m."productId"=sl."productId" AND m."storeId"=st."storeId"
    WHERE st."companyId"=$1 AND st."storeId"=$2 AND st."status"='FINALIZED'
      AND sl."countedQuantity" IS NOT NULL AND m."id"=ANY($3::text[])
      AND (sl."countedAt" IS NULL OR sl."countedAt">=m."createdAt")
    ORDER BY sl."productId"`,companyId,storeId,movements.map(m=>m.id))
  : [];
 const costAudit=countedProducts.length
  ? await raw(tx,`SELECT "id" FROM "StoreOperatorAudit"
    WHERE "companyId"=$1 AND "storeId"=$2 AND "eventType"='PURCHASE_HISTORICAL_COST_CORRECTED'
      AND "details"->>'purchaseDocumentId'=$3 ORDER BY "createdAt" DESC,"id" DESC LIMIT 1`,companyId,storeId,postedDocumentId)
  : [];
 const snapshot={order,postings,stockPostings,documents,lines,documentLines,movements,stocks,pack,payments,...(countedProducts.length?{countedProducts,costAudit}:{}),...(selectionAudit.length?{selectionAudit}:{})};
 const version=crypto.createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
 const stockChanges=stocks.map(s=>({productId:s.productId,name:s.productName||s.productId,sku:s.sku||"",before:n(s.currentStock),delta:-quantities.get(s.productId),after:round(n(s.currentStock)-quantities.get(s.productId))}));
 return {snapshot,version,stockChanges,hasPack,document,order,countedProducts};
}
const LINE_AUDIT_KEYS=["id","productId","description","name","sku","quantity","unit","unitPrice","unitCost","discount","netAmount","vatRate","vatAmount","grossAmount"];
/** Compact, bounded per-line audit of what an owner reopen is about to supersede (additive; no secrets, no file bytes). */
export function summarizeReopenLines(lines,limit=500){
 const rows=(Array.isArray(lines)?lines:[]).slice(0,limit).map(l=>Object.fromEntries(LINE_AUDIT_KEYS.filter(k=>l?.[k]!=null).map(k=>[k,typeof l[k]==="string"?l[k].slice(0,200):l[k]])));
 return {lineCount:Array.isArray(lines)?lines.length:0,truncated:Array.isArray(lines)&&lines.length>limit,lines:rows};
}
export function preview(data){return {orderId:data.order.id,storeId:data.order.storeId,invoiceNumber:data.order.invoiceNumber,status:data.order.status,reopenVersion:n(data.order.reopenVersion),version:data.version,stockChanges:data.stockChanges,stocktakeProtectedProducts:data.countedProducts??[],negativeStockCount:data.stockChanges.filter(s=>s.after<0).length,expenseDelta:(data.document.documentType==="CREDIT_NOTE"?1:-1)*n(data.document.totalGross),paymentChanged:false,paymentCount:data.snapshot.payments.length,catalogPricesChanged:false,sourceFilesPreserved:true,lineAudit:summarizeReopenLines(data.snapshot.lines)};}
export const previewPurchaseOrderReopen=(db,actor,orderId,storeId)=>previewPurchaseOrderTransition(db,actor,orderId,storeId,"invoices.reopen");
export const previewPurchaseOrderCancel=(db,actor,orderId,storeId)=>previewPurchaseOrderTransition(db,actor,orderId,storeId,"invoices.cancel");
async function previewPurchaseOrderTransition(db,actor,orderId,storeId,capability){
 await authorizeTransition(db,actor,storeId,capability);await ensurePurchaseOrderReopenSchema(db);
 return db.$transaction(async tx=>{await authorizeTransition(tx,actor,storeId,capability);await lockInvoiceStore(tx,actor.companyId,storeId);return preview(await load(tx,actor,orderId,storeId,capability))},{timeout:20000});
}
const costCorrectionSchema=reopenSchema.omit({confirmNegativeStock:true}).extend({
 corrections:z.array(z.object({
  productId:z.string().min(1).max(160),
  unitCost:z.number().positive().max(1000000)
 }).strict()).min(1).max(250)
});

export async function correctCountedPurchaseCosts(db,actor,orderId,input){
 const body=costCorrectionSchema.parse(input);
 const capability="invoices.reopen";
 await authorizeTransition(db,actor,body.storeId,capability);
 await ensurePurchaseOrderReopenSchema(db);
 return db.$transaction(async tx=>{
  await authorizeTransition(tx,actor,body.storeId,capability);
  await lockInvoiceStore(tx,actor.companyId,body.storeId);
  const data=await load(tx,actor,orderId,body.storeId,capability);
  if(data.order.status!=="INVOICED"||data.version!==body.version)
   throw fail("Η αγορά άλλαξε. Άνοιξε νέα προεπισκόπηση.");
  const protectedIds=new Set(data.countedProducts.map(row=>row.productId));
  const selectedIds=new Set(body.corrections.map(row=>row.productId));
  if(selectedIds.size!==body.corrections.length||body.corrections.some(row=>!protectedIds.has(row.productId)))
   throw fail("Επίλεξε μόνο καταμετρημένα είδη του παραστατικού.");
  const corrections=body.corrections.map(row=>({...row,unitCost:Number(row.unitCost.toFixed(6))}));
  if(corrections.some(row=>row.unitCost<=0))throw fail("Καταχώρισε θετικό κόστος ανά τεμάχιο.",400);
  const auditId=crypto.createHash("sha256").update(JSON.stringify([actor.companyId,body.storeId,orderId,body.version,corrections,body.reason])).digest("hex");
  await run(tx,`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","actorId","eventType","details")
    VALUES ($1,$2,$3,$4,'PURCHASE_HISTORICAL_COST_CORRECTED',$5::jsonb) ON CONFLICT ("id") DO NOTHING`,
    auditId,actor.companyId,body.storeId,actor.id,JSON.stringify({
     orderId,purchaseDocumentId:data.document.id,reason:body.reason,corrections
    }));
  return {ok:true,corrections,auditId};
 },{timeout:20000});
}

export const cancelSchema=reopenSchema;
export const reopenPurchaseOrder=(db,actor,orderId,input)=>transitionPurchaseOrder(db,actor,orderId,input,"NEW");
// Owner/authorized-manager void of a posted purchase: same audited inverse-stock transaction as reopen, but the order ends CANCELLED (terminal, not editable).
export const cancelPurchaseOrder=(db,actor,orderId,input)=>transitionPurchaseOrder(db,actor,orderId,input,"CANCELLED");
async function transitionPurchaseOrder(db,actor,orderId,input,target){
 const cancel=target==="CANCELLED";
 const capability=cancel?"invoices.cancel":"invoices.reopen";
 await authorizeTransition(db,actor,input?.storeId,capability);const body=reopenSchema.parse(input);await ensurePurchaseOrderReopenSchema(db);
 return db.$transaction(async tx=>{
  await authorizeTransition(tx,actor,body.storeId,capability);
  await lockInvoiceStore(tx,actor.companyId,body.storeId);
  const [prior]=await raw(tx,'SELECT "result" FROM "PurchaseOrderReopenAudit" WHERE "companyId"=$1 AND "storeId"=$2 AND "orderId"=$3 AND "previewVersion"=$4',actor.companyId,body.storeId,orderId,body.version);
  if(prior){const [current]=await raw(tx,'SELECT "status","reopenVersion" FROM "PurchaseOrder" WHERE "id"=$1 AND "companyId"=$2 AND "storeId"=$3',orderId,actor.companyId,body.storeId);if(current?.status!==target||prior.result?.status!==target||n(current.reopenVersion)!==n(prior.result.reopenVersion))throw fail("Αυτή η επαναφορά έχει ήδη ολοκληρωθεί και η παραγγελία άλλαξε ξανά. Ανανέωσε την προβολή.");return {...prior.result,idempotent:true}}
  const data=await load(tx,actor,orderId,body.storeId,capability);
  if(data.version!==body.version)throw fail("Η παραγγελία ή το απόθεμα άλλαξε μετά την προεπισκόπηση. Άνοιξε νέα προεπισκόπηση.");
  if(data.countedProducts.length)throw fail("Η αγορά περιέχει είδη που καλύπτονται από μεταγενέστερη απογραφή. Η επαναφορά θα άλλαζε καταμετρημένες ποσότητες.");
  if(data.stockChanges.some(s=>s.after<0)&&!body.confirmNegativeStock)throw fail("Η επαναφορά θα αφήσει αρνητικό απόθεμα σε ορισμένα είδη. Χρειάζεται ρητή επιβεβαίωση.",400);
  const auditId=crypto.randomUUID(),reopenVersion=n(data.order.reopenVersion)+1,actorName=actor.fullName||actor.name||actor.email||actor.id;
  const result={ok:true,status:target,orderId,storeId:body.storeId,reopenVersion,auditId,stockChanges:data.stockChanges,paymentChanged:false,catalogPricesChanged:false,idempotent:false};
  await run(tx,`INSERT INTO "PurchaseOrderReopenAudit" ("id","companyId","storeId","orderId","previewVersion","orderVersion","reason","actorId","actorName","actorRole","snapshot","result") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb)`,auditId,actor.companyId,body.storeId,orderId,body.version,reopenVersion,body.reason,actor.id,actorName,actor.role,JSON.stringify(data.snapshot),JSON.stringify(result));
  const userId=await mappingConfirmationUserId(tx,{actor,companyId:actor.companyId});
  for(const m of data.snapshot.movements){const reversalId=crypto.randomUUID();await run(tx,`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId") VALUES ($1,$2,$3,'PURCHASE_REOPEN',$4::numeric,$5::numeric,'PURCHASE_ORDER_REOPEN',$6,$7,$8)`,reversalId,body.storeId,m.productId,String(-n(m.quantity)),String(m.unitCost??0),auditId,`${cancel?"Ακύρωση":"Επαναφορά"} αγοράς ${data.order.invoiceNumber||orderId}: ${body.reason}`,userId);await run(tx,'INSERT INTO "PurchaseOrderReopenMovement" ("movementId","reopenId","companyId","orderId","reversalMovementId") VALUES ($1,$2,$3,$4,$5)',m.id,auditId,actor.companyId,orderId,reversalId)}
  for(const change of data.stockChanges)await run(tx,'UPDATE "StoreProduct" SET "currentStock"="currentStock"+$1::numeric,"updatedAt"=NOW() WHERE "storeId"=$2 AND "productId"=$3',String(change.delta),body.storeId,change.productId);
  // Internal approved projection is retained, not exposed as a second editable source draft.
  await run(tx,'UPDATE "PurchaseDocument" SET "status"=$4,"updatedAt"=NOW() WHERE "id"=$1 AND "companyId"=$2 AND "storeId"=$3',data.document.id,actor.companyId,body.storeId,cancel?"CANCELLED":"REOPENED");
  await run(tx,'DELETE FROM "PurchaseOrderPosting" WHERE "orderId"=$1 AND "companyId"=$2',orderId,actor.companyId);
  await run(tx,'DELETE FROM "InvoiceStockPosting" WHERE "companyId"=$1 AND "sourceDocumentId"=$2 AND "storeId"=$3 AND "orderId"=$4',actor.companyId,data.order.sourceDocumentId||orderId,body.storeId,orderId);
  if(data.hasPack)await run(tx,'DELETE FROM "PurchaseOrderPackCorrection" WHERE "orderId"=$1 AND "companyId"=$2',orderId,actor.companyId);
  await run(tx,'UPDATE "PurchaseOrder" SET "status"=$6,"reopenVersion"=$1,"finalizedAt"=NULL,"invoicedAt"=NULL,"updatedByName"=$2,"updatedAt"=NOW() WHERE "id"=$3 AND "companyId"=$4 AND "storeId"=$5',reopenVersion,actorName,orderId,actor.companyId,body.storeId,target);
  await run(tx,`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES ($1,$2,$3,NULL,$4,$5,$6::jsonb)`,crypto.randomUUID(),actor.companyId,body.storeId,actor.id,cancel?'PURCHASE_ORDER_CANCELLED':'PURCHASE_ORDER_REOPENED',JSON.stringify({orderId,invoiceNumber:data.order.invoiceNumber,auditId,reason:body.reason,actorName,actorRole:actor.role,before:data.order.status,after:target,reopenVersion,stockChanges:data.stockChanges,paymentChanged:false,catalogPricesChanged:false,lineAudit:summarizeReopenLines(data.snapshot.lines)}));
  return result;
 },{timeout:30000});
}
// 30/12/2026: μια ακύρωση που έγινε κατά λάθος γυρίζει στα πρόχειρα. Η ακύρωση έχει ήδη αντιστρέψει την αποθήκη,
// οπότε εδώ δεν γίνεται καμία κίνηση: η αγορά μένει ακριβώς όπως μετά από «Επαναφορά για διόρθωση».
const restoreSchema=z.object({storeId:z.string().min(1).max(160),confirm:z.literal(true)}).strict();
const cents=v=>Math.round(n(v)*100);
const reenteredAs=(order,other)=>{
 const a=invoiceNumberParts(order.invoiceNumber),b=invoiceNumberParts(other.invoiceNumber),sameTotal=cents(order.gross)>0&&Math.abs(cents(order.gross)-cents(other.gross))<=5;
 if(a.number&&b.number)return a.number===b.number&&(a.series===b.series||sameTotal);
 return sameTotal&&Math.abs(new Date(order.createdAt)-new Date(other.createdAt))<=10*86400000;
};
export async function restoreCancelledPurchaseOrder(db,actor,orderId,input){
 const capability="invoices.reopen";
 await authorizeTransition(db,actor,input?.storeId,capability);const body=restoreSchema.parse(input);await ensurePurchaseOrderReopenSchema(db);
 return db.$transaction(async tx=>{
  await authorizeTransition(tx,actor,body.storeId,capability);
  await lockInvoiceStore(tx,actor.companyId,body.storeId);
  const [order]=await raw(tx,`SELECT o.*,REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g') AS "taxId",
    (SELECT COALESCE(SUM(l."grossAmount"),0) FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id") AS "gross"
   FROM "PurchaseOrder" o LEFT JOIN "Supplier" s ON s."id"=o."supplierId" AND s."companyId"=o."companyId"
   WHERE o."id"=$1 AND o."companyId"=$2 AND o."storeId"=$3 FOR UPDATE OF o`,orderId,actor.companyId,body.storeId);
  if(!order)throw fail("Δεν βρέθηκε το τιμολόγιο στο επιλεγμένο κατάστημα.",404);
  const [audit]=await raw(tx,'SELECT "id","result" FROM "PurchaseOrderReopenAudit" WHERE "companyId"=$1 AND "storeId"=$2 AND "orderId"=$3 AND "orderVersion"=$4',actor.companyId,body.storeId,orderId,n(order.reopenVersion));
  const result={ok:true,status:"NEW",orderId,storeId:body.storeId,reopenVersion:n(order.reopenVersion),stockChanged:false,paymentChanged:false};
  if(order.status==="NEW"&&audit?.result?.status==="CANCELLED")return {...result,idempotent:true};
  if(order.status!=="CANCELLED")throw fail("Στα πρόχειρα επιστρέφει μόνο ακυρωμένο τιμολόγιο. Ανανέωσε την προβολή.");
  const [document]=await raw(tx,'SELECT "id","status","sourceType","documentType" FROM "PurchaseDocument" WHERE "id"=$1 AND "companyId"=$2 AND "storeId"=$3 FOR UPDATE',orderId,actor.companyId,body.storeId);
  if(audit?.result?.status!=="CANCELLED"||document?.status!=="CANCELLED"||document.sourceType!=="PURCHASE_ORDER"||document.documentType!=="INVOICE")throw fail("Αυτό το παραστατικό δεν επιστρέφει αυτόματα στα πρόχειρα (π.χ. πιστωτικό). Πέρασέ το ξανά από το myDATA ή από φωτογραφία.");
  const others=order.supplierId?await raw(tx,`SELECT o."id",o."status",o."invoiceNumber",o."createdAt",
    (SELECT COALESCE(SUM(l."grossAmount"),0) FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id") AS "gross"
   FROM "PurchaseOrder" o LEFT JOIN "Supplier" s ON s."id"=o."supplierId" AND s."companyId"=o."companyId"
   WHERE o."companyId"=$1 AND o."storeId"=$2 AND o."id"<>$3 AND o."status" IN ('NEW','FINAL','INVOICED')
    AND (o."supplierId"=$4 OR ($5<>'' AND REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g')=$5))`,actor.companyId,body.storeId,orderId,order.supplierId,order.taxId):[];
  const again=others.find(other=>reenteredAs(order,other));
  if(again)throw fail(`Το ίδιο τιμολόγιο έχει ήδη ξαναπεραστεί (${again.invoiceNumber||"χωρίς αριθμό"}, ${again.status==="NEW"?"στα πρόχειρα":"καταχωρισμένο"}). Συνέχισε από εκείνο.`);
  const actorName=actor.fullName||actor.name||actor.email||actor.id;
  await run(tx,'UPDATE "PurchaseDocument" SET "status"=\'REOPENED\',"updatedAt"=NOW() WHERE "id"=$1 AND "companyId"=$2 AND "storeId"=$3',orderId,actor.companyId,body.storeId);
  await run(tx,'UPDATE "PurchaseOrder" SET "status"=\'NEW\',"awaitingInvoice"=FALSE,"updatedByName"=$1,"updatedAt"=NOW() WHERE "id"=$2 AND "companyId"=$3 AND "storeId"=$4',actorName,orderId,actor.companyId,body.storeId);
  await run(tx,`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES ($1,$2,$3,NULL,$4,'PURCHASE_ORDER_CANCEL_RESTORED',$5::jsonb)`,crypto.randomUUID(),actor.companyId,body.storeId,actor.id,JSON.stringify({orderId,invoiceNumber:order.invoiceNumber,auditId:audit.id,actorName,actorRole:actor.role,before:"CANCELLED",after:"NEW",reopenVersion:n(order.reopenVersion),stockChanged:false,paymentChanged:false}));
  return {...result,idempotent:false};
 },{timeout:20000});
}
export function assertReopenedIdentity(order,body){
 // 24/12/2026: αγορά που οριστικοποιήθηκε χωρίς προμηθευτή δεν έχει αρχικό προμηθευτή να διατηρηθεί· επιτρέπεται να συμπληρωθεί.
 if(n(order.reopenVersion)>0&&((body.supplierId!=null&&order.supplierId&&body.supplierId!==order.supplierId)||(body.invoiceNumber!=null&&body.invoiceNumber!==order.invoiceNumber)))throw fail("Στην επαναφερμένη αγορά διατηρούνται ο αρχικός προμηθευτής και ο αριθμός παραστατικού. Διόρθωσε τις γραμμές του ίδιου τιμολογίου.");
}
export async function reuseReopenedPurchaseDocument(tx,order,{supplierId,invoiceNumber,totalNet,totalVat,totalGross}){
 const [audit]=await raw(tx,'SELECT "id" FROM "PurchaseOrderReopenAudit" WHERE "companyId"=$1 AND "orderId"=$2 AND "storeId"=$3 AND "orderVersion"=$4',order.companyId,order.id,order.storeId,n(order.reopenVersion));
 const [doc]=await raw(tx,'SELECT "id","status","sourceType","documentType" FROM "PurchaseDocument" WHERE "id"=$1 AND "companyId"=$2 AND "storeId"=$3 FOR UPDATE',order.id,order.companyId,order.storeId);
 if(!audit||doc?.status!=="REOPENED"||doc.sourceType!=="PURCHASE_ORDER"||doc.documentType!=="INVOICE")throw fail("Δεν επιβεβαιώθηκε το ιστορικό επαναφοράς για νέα οριστικοποίηση.");
 await run(tx,'DELETE FROM "PurchaseDocumentLine" WHERE "purchaseDocumentId"=$1',doc.id);
 await run(tx,'UPDATE "PurchaseDocument" SET "supplierId"=$1,"documentNumber"=$2,"totalNet"=$3,"totalVat"=$4,"totalGross"=$5,"status"=\'APPROVED\',"updatedAt"=NOW() WHERE "id"=$6 AND "companyId"=$7 AND "storeId"=$8',supplierId,invoiceNumber,totalNet,totalVat,totalGross,doc.id,order.companyId,order.storeId);
 return doc.id;
}

export async function lockEditablePurchaseOrder(tx,order){
 await lockInvoiceStore(tx,order.companyId,order.storeId);
 const [current]=await raw(tx,'SELECT "status","reopenVersion" FROM "PurchaseOrder" WHERE "id"=$1 AND "companyId"=$2 AND "storeId"=$3 FOR UPDATE',order.id,order.companyId,order.storeId);
 if(current?.status!=="NEW"||n(current.reopenVersion)!==n(order.reopenVersion))throw fail("Η αγορά άλλαξε ή οριστικοποιήθηκε. Ανανέωσε πριν τη διόρθωση.");
}
