// 21/12/2026 (λίστα ιδιοκτήτη §3, επιλογή Α): πιστωτικό «μόνο αξίας».
// Ένα πρόχειρο πιστωτικό αγοράς (π.χ. έκπτωση, διαφορά τιμής) που δεν επιστρέφει τεμάχια
// καταχωρείται ως εγκεκριμένο πιστωτικό ΧΩΡΙΣ γραμμές και ΧΩΡΙΣ κίνηση αποθήκης, στην καρτέλα
// του προμηθευτή (sourceType VALUE_CREDIT). Το πρόχειρο με τις ποσότητες αρχειοθετείται με
// τους ίδιους ελέγχους ασφαλείας της αρχειοθέτησης (§1). Ένα πρόχειρο → ένα πιστωτικό (ίδιο id
// κάθε φορά), με καταγραφή στο "StoreOperatorAudit".
import crypto from "crypto";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {lockInvoiceStore} from "../lib/invoice-common-draft.js";
import {archiveOne} from "./purchase-archive.js";
import {creditHeaderAmounts} from "../lib/credit-header-amounts.js";

const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const allowed=req=>req.user?.staffAccess!==true&&req.user?.tokenType!=="STORE_OPERATOR"&&roles.has(req.user?.role);
const cents=value=>Math.round(Number(value||0)*100);
export const valueCreditId=(companyId,documentId)=>{
  const h=crypto.createHash("sha256").update(`value-credit:${companyId}:${documentId}`).digest("hex");
  return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;
};

export async function valueCreditOne(tx,req,{storeId,orderId,reason,category=null}){
  const companyId=req.user.companyId;
  const [order]=await tx.$queryRaw`SELECT "status","sourceDocumentId","supplierId" FROM "PurchaseOrder"
    WHERE "id"=${orderId} AND "companyId"=${companyId} AND "storeId"=${storeId} FOR UPDATE`;
  if(!order)return {orderId,ok:false,reason:"NOT_FOUND"};
  if(!order.sourceDocumentId)return {orderId,ok:false,reason:"NO_DOCUMENT"};
  const creditId=valueCreditId(companyId,order.sourceDocumentId);
  const [done]=await tx.$queryRaw`SELECT "id" FROM "PurchaseDocument" WHERE "id"=${creditId} AND "companyId"=${companyId}`;
  if(done)return {orderId,ok:true,idempotent:true,creditDocumentId:creditId};
  const [doc]=await tx.$queryRaw`SELECT "id","documentType","documentNumber","documentDate","supplierId","totalNet","totalVat","totalGross","status"
    FROM "PurchaseDocument" WHERE "id"=${order.sourceDocumentId} AND "companyId"=${companyId} AND "storeId"=${storeId} FOR UPDATE`;
  if(!doc)return {orderId,ok:false,reason:"NO_DOCUMENT"};
  if(doc.documentType!=="CREDIT_NOTE")return {orderId,ok:false,reason:"NOT_CREDIT_NOTE"};
  const supplierId=doc.supplierId||order.supplierId;
  if(!supplierId)return {orderId,ok:false,reason:"NO_SUPPLIER"};
  const amounts=await creditHeaderAmounts(tx,{companyId,storeId,orderId,doc});
  const net=cents(amounts.totalNet),vat=cents(amounts.totalVat),gross=cents(amounts.totalGross);
  if(gross<=0||net<0||vat<0||Math.abs(net+vat-gross)>1)return {orderId,ok:false,reason:"BAD_AMOUNTS"};
  if(!String(doc.documentNumber||"").trim())return {orderId,ok:false,reason:"NO_NUMBER"};
  // Να μην υπάρχει ήδη εγκεκριμένο πιστωτικό με τον ίδιο αριθμό στον ίδιο προμηθευτή.
  const twin=await tx.$queryRaw`SELECT 1 FROM "PurchaseDocument" WHERE "companyId"=${companyId} AND "supplierId"=${supplierId}
    AND "documentType"='CREDIT_NOTE' AND "status"='APPROVED' AND UPPER(REGEXP_REPLACE("documentNumber",'\\s','','g'))=UPPER(REGEXP_REPLACE(${doc.documentNumber},'\\s','','g')) LIMIT 1`;
  if(twin.length)return {orderId,ok:false,reason:"ALREADY_POSTED"};
  const archived=await archiveOne(tx,req,{storeId,orderId,reason:`Πιστωτικό μόνο αξίας: ${reason}`});
  if(!archived.ok)return archived;
  await tx.$executeRaw`INSERT INTO "PurchaseDocument" ("id","companyId","storeId","supplierId","documentType","documentNumber","documentDate",
      "totalNet","totalVat","totalGross","sourceType","status","createdByUserId","updatedAt")
    VALUES (${creditId},${companyId},${storeId},${supplierId},'CREDIT_NOTE',${doc.documentNumber},${doc.documentDate},
      ${net/100},${vat/100},${gross/100},'VALUE_CREDIT','APPROVED',${req.user.tokenType==="STORE_OPERATOR"?null:req.user.id},NOW())`;
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${crypto.randomUUID()},${companyId},${storeId},${req.user.operatorId||null},${req.user.id},'PURCHASE_VALUE_CREDIT_POSTED',
      ${JSON.stringify({orderId,draftDocumentId:doc.id,creditDocumentId:creditId,documentNumber:doc.documentNumber,totalGross:gross/100,category,reason,stockChanged:false})}::jsonb)`;
  return {orderId,ok:true,creditDocumentId:creditId,totalGross:gross/100};
}

export const CREDIT_CATEGORY_KEYS=["TURNOVER_DISCOUNT","RETURN_PROGRAM","PRICE_DIFFERENCE","PROMOTION","OTHER"];
const body=z.object({storeId:z.string().min(1).max(180),orderIds:z.array(z.string().min(1).max(180)).min(1).max(50),reason:z.string().trim().min(3).max(300),
  category:z.enum(CREDIT_CATEGORY_KEYS)}).strict();

export function createPurchaseValueCreditHandler({db=prisma}={}){
  return async(req,res,next)=>{try{
    if(!allowed(req))return res.sendStatus(403);
    const input=body.parse(req.body||{});
    if(new Set(input.orderIds).size!==input.orderIds.length)return res.status(400).json({error:"Διπλό orderId."});
    const [store]=await db.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${input.storeId} AND "companyId"=${req.user.companyId} LIMIT 1`;
    if(!store)return res.sendStatus(404);
    const results=await db.$transaction(async tx=>{
      await lockInvoiceStore(tx,req.user.companyId,input.storeId);
      const out=[];
      for(const orderId of input.orderIds)out.push(await valueCreditOne(tx,req,{storeId:input.storeId,orderId,reason:input.reason,category:input.category}));
      return out;
    },{timeout:60000});
    res.json({ok:results.every(r=>r.ok),done:results.filter(r=>r.ok).length,refused:results.filter(r=>!r.ok).length,results});
  }catch(error){next(error)}};
}
