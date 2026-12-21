// 21/12/2026 (λίστα ιδιοκτήτη §7β): «δεν είναι διπλό» για συγκεκριμένο ζεύγος παραστατικών.
// GET  /api/purchase-orders/:orderId/duplicate-check?storeId=…  → ποιο παραστατικό θεωρείται διπλό (χωρίς αλλαγές)
// POST /api/purchase-orders/:orderId/not-duplicate {storeId, otherDocumentId|mydataDocumentId, reason}
// Μόνο Ιδιοκτήτης (και Super Admin με πρόσβαση υποστήριξης)· όχι Προσωπικό/POS. Η επιβεβαίωση
// καταγράφεται στο "StoreOperatorAudit" και επηρεάζει ΜΟΝΟ αυτό το ζεύγος στους ελέγχους διπλοεγγραφής.
import crypto from "crypto";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {assertInvoiceStockAvailable} from "../lib/invoice-common-draft.js";
import {NOT_DUPLICATE_EVENT} from "../lib/invoice-not-duplicate.js";

const ROLLBACK=Symbol("duplicate-check-rollback");
const ownerOnly=req=>req.user?.role==="OWNER"&&req.user?.staffAccess!==true&&req.user?.tokenType!=="STORE_OPERATOR";

async function scopedOrder(db,req,storeId){
  const [order]=await db.$queryRaw`SELECT o."id",o."storeId",o."sourceDocumentId",o."invoiceNumber",o."status" FROM "PurchaseOrder" o
    WHERE o."id"=${req.params.orderId} AND o."companyId"=${req.user.companyId} AND o."storeId"=${storeId} LIMIT 1`;
  return order||null;
}

export function createInvoiceNotDuplicateHandlers({db=prisma}={}){
  const duplicateCheck=async(req,res,next)=>{try{
    if(!ownerOnly(req))return res.sendStatus(403);
    const {storeId}=z.object({storeId:z.string().min(1).max(180)}).parse(req.query||{});
    const order=await scopedOrder(db,req,storeId);
    if(!order)return res.sendStatus(404);
    if(!order.sourceDocumentId)return res.json({ok:true,duplicate:null,note:"Το πρόχειρο δεν έχει κοινό παραστατικό· δεν ελέγχεται για διπλοεγγραφή."});
    let found=null,blocked=null;
    try{
      await db.$transaction(async tx=>{
        try{await assertInvoiceStockAvailable(tx,{companyId:req.user.companyId,storeId,sourceDocumentId:order.sourceDocumentId,orderId:order.id,allowReopenedOrder:true});}
        catch(error){if(error?.duplicateOf)found={code:error.code,message:error.message,...error.duplicateOf};else if(error?.status===409)blocked={code:error.code||null,message:error.message};else throw error;}
        throw ROLLBACK;// μόνο ανάγνωση
      },{timeout:15000});
    }catch(error){if(error!==ROLLBACK)throw error;}
    res.json({ok:true,orderId:order.id,invoiceNumber:order.invoiceNumber||null,sourceDocumentId:order.sourceDocumentId,duplicate:found,otherBlock:blocked});
  }catch(error){next(error)}};

  const notDuplicate=async(req,res,next)=>{try{
    if(!ownerOnly(req))return res.sendStatus(403);
    const body=z.object({storeId:z.string().min(1).max(180),otherDocumentId:z.string().min(1).max(180).optional(),mydataDocumentId:z.string().min(1).max(180).optional(),
      reason:z.string().trim().min(10).max(500),mark:z.string().trim().regex(/^\d{9,20}$/,"Το MARK του πρωτοτύπου είναι 9–20 ψηφία.")}).strict().parse(req.body||{});
    if(Boolean(body.otherDocumentId)===Boolean(body.mydataDocumentId))return res.status(400).json({error:"Όρισε ακριβώς ένα από otherDocumentId ή mydataDocumentId."});
    const order=await scopedOrder(db,req,body.storeId);
    if(!order||!order.sourceDocumentId)return res.sendStatus(404);
    const companyId=req.user.companyId;
    const other=body.otherDocumentId
      ?(await db.$queryRaw`SELECT d."id",d."documentNumber",(SELECT m."mark" FROM "MyDataInboundDocument" m WHERE m."companyId"=d."companyId" AND m."storeId"=d."storeId"
          AND m."rawPayload"->>'mydataDraftDocumentId'=d."id" LIMIT 1) AS "mark" FROM "PurchaseDocument" d WHERE d."id"=${body.otherDocumentId} AND d."companyId"=${companyId} AND d."storeId"=${body.storeId} LIMIT 1`)[0]
      :(await db.$queryRaw`SELECT "id",CONCAT_WS(' ',NULLIF("series",''),"documentNumber") AS "documentNumber","mark" FROM "MyDataInboundDocument" WHERE "id"=${body.mydataDocumentId} AND "companyId"=${companyId} AND "storeId"=${body.storeId} LIMIT 1`)[0];
    if(!other)return res.status(404).json({error:"Το άλλο παραστατικό δεν βρέθηκε σε αυτό το κατάστημα."});
    if(body.otherDocumentId===order.sourceDocumentId)return res.status(400).json({error:"Το παραστατικό δεν μπορεί να συγκριθεί με τον εαυτό του."});
    // Λίστα ιδιοκτήτη 2 §2: επιτρέπεται ΜΟΝΟ όταν τα δύο έχουν διαφορετικό αριθμό ΚΑΙ διαφορετικό MARK.
    const norm=v=>String(v||"").toUpperCase().replace(/[^A-ZΑ-Ω0-9]/g,"");
    const [own]=await db.$queryRaw`SELECT m."mark" FROM "MyDataInboundDocument" m WHERE m."companyId"=${companyId} AND m."storeId"=${body.storeId}
      AND m."rawPayload"->>'mydataDraftDocumentId'=${order.sourceDocumentId} LIMIT 1`;
    if(own?.mark&&String(own.mark)!==body.mark)return res.status(409).json({error:`Το MARK δεν είναι του πρωτοτύπου αυτού του τιμολογίου (myDATA: ${own.mark}).`});
    if(!norm(order.invoiceNumber)||norm(order.invoiceNumber)===norm(other.documentNumber))return res.status(409).json({error:"Τα δύο παραστατικά έχουν τον ίδιο αριθμό· δεν επιβεβαιώνεται «δεν είναι διπλό»."});
    if(other.mark&&String(other.mark)===body.mark)return res.status(409).json({error:"Τα δύο παραστατικά έχουν το ίδιο MARK· είναι το ίδιο παραστατικό."});
    const otherKey=body.otherDocumentId?`DOC:${other.id}`:`MYDATA:${other.id}`;
    const [existing]=await db.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "companyId"=${companyId} AND "storeId"=${body.storeId} AND "eventType"=${NOT_DUPLICATE_EVENT}
      AND "details"->>'sourceDocumentId'=${order.sourceDocumentId} AND "details"->>'otherKey'=${otherKey} LIMIT 1`;
    if(existing)return res.json({ok:true,idempotent:true,auditId:existing.id});
    const auditId=crypto.randomUUID();
    await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${auditId},${companyId},${body.storeId},${req.user.operatorId||null},${req.user.id},${NOT_DUPLICATE_EVENT},
        ${JSON.stringify({orderId:order.id,sourceDocumentId:order.sourceDocumentId,invoiceNumber:order.invoiceNumber||null,otherKey,otherNumber:other.documentNumber||null,
          mark:other.mark||null,originalMark:body.mark,reason:body.reason,support:Boolean(req.user.supportContext),stockChanged:false})}::jsonb)`;
    res.status(201).json({ok:true,auditId,otherKey});
  }catch(error){next(error)}};
  return {duplicateCheck,notDuplicate};
}
