// 21/12/2026 (λίστα ιδιοκτήτη §1): αρχειοθέτηση πρόχειρων τιμολογίων αγοράς με αιτιολογία,
// έως 50 μαζί, και επαναφορά από αρχειοθέτηση. Τα κριτήρια ασφαλείας είναι του native
// POST /:orderId/archive (κατάσταση NEW, χωρίς καταχώριση/απόθεμα, χωρίς πληρωμή ή κατανομή,
// όχι επαναφερμένο, όχι «αναμονή τιμολογίου»), αλλά χωρίς τον περιορισμό «μόνο myDATA».
// Κάθε κίνηση καταγράφεται στο "StoreOperatorAudit" με την αιτιολογία.
import crypto from "crypto";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {lockInvoiceStore} from "../lib/invoice-common-draft.js";

const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const allowed=req=>req.user?.staffAccess!==true&&req.user?.tokenType!=="STORE_OPERATOR"&&roles.has(req.user?.role);
// Πληρωμένο πρόχειρο αρχειοθετείται μόνο με ρητό archivePaid, από Ιδιοκτήτη ή Super Admin, και μόνο όταν
// είναι πριν από κανονική οριστική απογραφή του καταστήματος: το εμπόρευμά του έχει ήδη μετρηθεί.
// Μια διόρθωση λίγων ειδών δεν μετράει ως απογραφή. Η πληρωμή δεν αλλάζει.
const paidRoles=new Set(["SUPER_ADMIN","OWNER"]);
export const PAID_ARCHIVE_MIN_COUNTED=100;
async function paidRefusal(tx,req,{storeId,documentId,archivePaid}){
  if(archivePaid!==true)return "PAID";
  if(!paidRoles.has(req.user.role))return "PAID_OWNER_ONLY";
  const counted=await tx.$queryRaw`SELECT st."id" FROM "Stocktake" st JOIN "PurchaseDocument" d ON d."id"=${documentId} AND d."companyId"=st."companyId" AND d."storeId"=st."storeId"
    WHERE st."companyId"=${req.user.companyId} AND st."storeId"=${storeId} AND st."status"='FINALIZED'
      AND d."documentDate"::date<(st."startedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Athens')::date
      AND (SELECT COUNT(*) FROM "StocktakeLine" l WHERE l."stocktakeId"=st."id" AND l."countedQuantity" IS NOT NULL)>=${PAID_ARCHIVE_MIN_COUNTED}
    ORDER BY st."startedAt" LIMIT 1`;
  return counted.length?null:"PAID_NOT_BEFORE_STOCKTAKE";
}
const audit=(tx,req,storeId,eventType,details)=>tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
  VALUES (${crypto.randomUUID()},${req.user.companyId},${storeId},${req.user.operatorId||null},${req.user.id},${eventType},${JSON.stringify({...details,stockChanged:false})}::jsonb)`;

export async function archiveOne(tx,req,{storeId,orderId,reason,archivePaid=false}){
  const companyId=req.user.companyId;
  const [order]=await tx.$queryRaw`SELECT "status","sourceDocumentId","awaitingInvoice","reopenVersion","invoiceNumber" FROM "PurchaseOrder"
    WHERE "id"=${orderId} AND "companyId"=${companyId} AND "storeId"=${storeId} FOR UPDATE`;
  if(!order)return {orderId,ok:false,reason:"NOT_FOUND"};
  if(order.status==="ARCHIVED")return {orderId,ok:true,idempotent:true};
  // Λίστα ιδιοκτήτη 2 §3: και ΟΡΙΣΤΙΚΟ που περιμένει τιμολόγηση (δεν έχει περάσει απόθεμα).
  const finalNoStock=order.status==="FINAL"&&order.awaitingInvoice===true;
  if(order.status!=="NEW"&&!finalNoStock)return {orderId,ok:false,reason:order.status==="FINAL"?"FINAL_WITH_STOCK":"NOT_DRAFT",status:order.status};
  if(order.status==="NEW"&&order.awaitingInvoice)return {orderId,ok:false,reason:"AWAITING_INVOICE"};
  if(Number(order.reopenVersion)>0)return {orderId,ok:false,reason:"REOPENED"};
  const posted=await tx.$queryRaw`SELECT 1 FROM "PurchaseOrderPosting" WHERE "orderId"=${orderId} LIMIT 1`;
  if(posted.length)return {orderId,ok:false,reason:"POSTED"};
  let document=null,inbox=null,paid=false;
  if(order.sourceDocumentId){
    [document]=await tx.$queryRaw`SELECT "id","status","paymentTransactionId" FROM "PurchaseDocument"
      WHERE "id"=${order.sourceDocumentId} AND "companyId"=${companyId} AND "storeId"=${storeId} FOR UPDATE`;
    if(document){
      if(document.status!=="DRAFT")return {orderId,ok:false,reason:"DOCUMENT_NOT_DRAFT",status:document.status};
      paid=Boolean(document.paymentTransactionId);
      const stock=await tx.$queryRaw`SELECT 1 FROM "InvoiceStockPosting" WHERE "companyId"=${companyId} AND "sourceDocumentId"=${document.id} LIMIT 1`;
      if(stock.length)return {orderId,ok:false,reason:"POSTED"};
      const table=await tx.$queryRaw`SELECT to_regclass('public."SupplierPaymentAllocation"')::text AS name`;
      if(table[0]?.name){const a=await tx.$queryRaw`SELECT 1 FROM "SupplierPaymentAllocation" WHERE "companyId"=${companyId} AND "purchaseDocumentId"=${document.id} LIMIT 1`;if(a.length)paid=true;}
      if(paid){const refusal=await paidRefusal(tx,req,{storeId,documentId:document.id,archivePaid});if(refusal)return {orderId,ok:false,reason:refusal};}
      [inbox]=await tx.$queryRaw`SELECT i."id",i."status" FROM "MyDataInboundDocument" m JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
        WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND m."rawPayload"->>'mydataDraftDocumentId'=${document.id} LIMIT 1`;
    }
  }
  await tx.$executeRaw`UPDATE "PurchaseOrder" SET "status"='ARCHIVED',"updatedAt"=NOW(),"updatedByName"=${req.user.fullName||"Χρήστης"} WHERE "id"=${orderId}`;
  if(document)await tx.$executeRaw`UPDATE "PurchaseDocument" SET "status"='ARCHIVED',"updatedAt"=NOW() WHERE "id"=${document.id}`;
  if(inbox)await tx.$executeRaw`UPDATE "DocumentInbox" SET "status"='ARCHIVED',"updatedAt"=NOW() WHERE "id"=${inbox.id}`;
  await audit(tx,req,storeId,"PURCHASE_INVOICE_DRAFT_ARCHIVED",{orderId,documentId:document?.id||null,invoiceNumber:order.invoiceNumber||null,reason,previousStatus:order.status,
    previousInbox:inbox?{id:inbox.id,status:inbox.status}:null,batch:true,...(paid?{paidKept:true,paymentTransactionId:document.paymentTransactionId||null}:{})});
  return {orderId,ok:true,...(paid?{paidKept:true}:{})};
}

async function unarchiveOne(tx,req,{storeId,orderId,reason}){
  const companyId=req.user.companyId;
  const [order]=await tx.$queryRaw`SELECT "status","sourceDocumentId","invoiceNumber" FROM "PurchaseOrder" WHERE "id"=${orderId} AND "companyId"=${companyId} AND "storeId"=${storeId} FOR UPDATE`;
  if(!order)return {orderId,ok:false,reason:"NOT_FOUND"};
  if(order.status==="NEW"||order.status==="FINAL")return {orderId,ok:true,idempotent:true};
  if(order.status!=="ARCHIVED")return {orderId,ok:false,reason:"NOT_ARCHIVED",status:order.status};
  const posted=await tx.$queryRaw`SELECT 1 FROM "PurchaseOrderPosting" WHERE "orderId"=${orderId} LIMIT 1`;
  if(posted.length)return {orderId,ok:false,reason:"POSTED"};
  const [last]=await tx.$queryRaw`SELECT "details" FROM "StoreOperatorAudit" WHERE "companyId"=${companyId} AND "storeId"=${storeId}
    AND "eventType"='PURCHASE_INVOICE_DRAFT_ARCHIVED' AND "details"->>'orderId'=${orderId} ORDER BY "createdAt" DESC LIMIT 1`;
  // Επιστρέφει στην κατάσταση πριν από την αρχειοθέτηση (πρόχειρο ή οριστικό που περιμένει τιμολόγηση).
  const restoreTo=last?.details?.previousStatus==="FINAL"?"FINAL":"NEW";
  await tx.$executeRaw`UPDATE "PurchaseOrder" SET "status"=${restoreTo},"updatedAt"=NOW(),"updatedByName"=${req.user.fullName||"Χρήστης"} WHERE "id"=${orderId}`;
  if(order.sourceDocumentId)await tx.$executeRaw`UPDATE "PurchaseDocument" SET "status"='DRAFT',"updatedAt"=NOW()
    WHERE "id"=${order.sourceDocumentId} AND "companyId"=${companyId} AND "storeId"=${storeId} AND "status"='ARCHIVED'`;
  const previous=last?.details?.previousInbox;
  // Η θυρίδα επιστρέφει στην κατάσταση πριν από την αρχειοθέτηση (αλλιώς «IN_REVIEW»).
  let inboxId=previous?.id||null;
  if(!inboxId&&order.sourceDocumentId){const [m]=await tx.$queryRaw`SELECT "inboxId" FROM "MyDataInboundDocument" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "rawPayload"->>'mydataDraftDocumentId'=${order.sourceDocumentId} LIMIT 1`;inboxId=m?.inboxId||null;}
  if(inboxId)await tx.$executeRaw`UPDATE "DocumentInbox" SET "status"=${previous?.status&&previous.status!=="ARCHIVED"?previous.status:"IN_REVIEW"},"updatedAt"=NOW()
    WHERE "id"=${inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId} AND "status"='ARCHIVED'`;
  await audit(tx,req,storeId,"PURCHASE_INVOICE_DRAFT_UNARCHIVED",{orderId,documentId:order.sourceDocumentId||null,invoiceNumber:order.invoiceNumber||null,reason,restoredStatus:restoreTo});
  return {orderId,ok:true,status:restoreTo};
}

const body=z.object({storeId:z.string().min(1).max(180),orderIds:z.array(z.string().min(1).max(180)).min(1).max(50),reason:z.string().trim().min(3).max(300),archivePaid:z.boolean().optional()}).strict();

export function createPurchaseArchiveHandlers({db=prisma}={}){
  const run=fn=>async(req,res,next)=>{try{
    if(!allowed(req))return res.sendStatus(403);
    const input=body.parse(req.body||{});
    if(new Set(input.orderIds).size!==input.orderIds.length)return res.status(400).json({error:"Διπλό orderId."});
    const [store]=await db.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${input.storeId} AND "companyId"=${req.user.companyId} LIMIT 1`;
    if(!store)return res.sendStatus(404);
    const results=await db.$transaction(async tx=>{
      await lockInvoiceStore(tx,req.user.companyId,input.storeId);
      const out=[];
      for(const orderId of input.orderIds)out.push(await fn(tx,req,{storeId:input.storeId,orderId,reason:input.reason,archivePaid:input.archivePaid===true}));
      return out;
    },{timeout:60000});
    res.json({ok:results.every(r=>r.ok),done:results.filter(r=>r.ok).length,refused:results.filter(r=>!r.ok).length,results});
  }catch(error){next(error)}};
  return {archiveBatch:run(archiveOne),unarchiveBatch:run(unarchiveOne)};
}
