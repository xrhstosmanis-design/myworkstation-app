// 21/12/2026 (λίστα ιδιοκτήτη 2, §1): διόρθωση του τυπωμένου συνόλου («Πληρωτέο / Τελική αξία»)
// στην επικεφαλίδα πρόχειρου τιμολογίου, όταν γράφτηκε λάθος (π.χ. από χειρόγραφη είσπραξη) και οι
// γραμμές είναι σωστές. Αλλάζει ΜΟΝΟ το πρόχειρο παραστατικό (DRAFT) της αγοράς· όχι γραμμές, απόθεμα,
// πληρωμές. Αρνείται αν το παραστατικό έχει πληρωμή ή καταχώριση. Αιτιολογία υποχρεωτική, audit πριν/μετά.
import crypto from "crypto";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {lockInvoiceStore} from "../lib/invoice-common-draft.js";
import {creditHeaderAmounts} from "../lib/credit-header-amounts.js";

const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const allowed=req=>req.user?.staffAccess!==true&&req.user?.tokenType!=="STORE_OPERATOR"&&roles.has(req.user?.role);
const cents=v=>Math.round(Number(v||0)*100);
const body=z.object({storeId:z.string().min(1).max(180),totalGross:z.number().min(0).max(9999999),totalNet:z.number().min(0).max(9999999).optional(),
  totalVat:z.number().min(0).max(9999999).optional(),reason:z.string().trim().min(5).max(300)}).strict()
  .refine(v=>(v.totalNet===undefined)===(v.totalVat===undefined),{message:"Δώσε και καθαρή αξία και ΦΠΑ, ή κανένα."})
  .refine(v=>v.totalNet===undefined||Math.abs(cents(v.totalNet)+cents(v.totalVat)-cents(v.totalGross))<=1,{message:"Καθαρή + ΦΠΑ ≠ σύνολο."});

// preview=true (GET): ίδιοι έλεγχοι και υπολογισμός, χωρίς εγγραφή.
export function createPurchaseDraftPrintedTotalHandler({db=prisma,preview=false}={}){
  return async(req,res,next)=>{try{
    if(!allowed(req))return res.sendStatus(403);
    // GET χωρίς totalGross: μόνο τα τρέχοντα ποσά της επικεφαλίδας (για πρόχειρα myDATA χωρίς γραμμές).
    if(preview&&req.query.totalGross===undefined){
      const storeId=z.string().min(1).max(180).parse(req.query.storeId);
      const [row]=await db.$queryRaw`SELECT o."id",o."status",o."invoiceNumber",d."documentType",d."status" AS "documentStatus",d."totalNet",d."totalVat",d."totalGross",
          (SELECT m."issuerVat" FROM "MyDataInboundDocument" m WHERE m."companyId"=o."companyId" AND m."storeId"=o."storeId" AND m."rawPayload"->>'mydataDraftOrderId'=o."id" LIMIT 1) AS "issuerVat",
          (SELECT COUNT(*)::int FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id") AS "lineCount"
        FROM "PurchaseOrder" o LEFT JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId"
        WHERE o."id"=${String(req.params.orderId||"")} AND o."companyId"=${req.user.companyId} AND o."storeId"=${storeId} LIMIT 1`;
      if(!row)return res.sendStatus(404);
      return res.json({ok:true,orderId:row.id,status:row.status,invoiceNumber:row.invoiceNumber||null,documentType:row.documentType||null,documentStatus:row.documentStatus||null,issuerVat:row.issuerVat||null,
        header:row.totalGross==null?null:await creditHeaderAmounts(db,{companyId:req.user.companyId,storeId,orderId:row.id,doc:row}),lineCount:row.lineCount});
    }
    const raw=preview?{storeId:req.query.storeId,totalGross:Number(req.query.totalGross),reason:"προεπισκόπηση",
      ...(req.query.totalNet!==undefined?{totalNet:Number(req.query.totalNet),totalVat:Number(req.query.totalVat)}:{})}:req.body||{};
    const input=body.parse(raw),companyId=req.user.companyId,orderId=String(req.params.orderId||"");
    const result=await db.$transaction(async tx=>{
      if(!preview)await lockInvoiceStore(tx,companyId,input.storeId);
      const [order]=await tx.$queryRaw`SELECT "id","status","sourceDocumentId","invoiceNumber" FROM "PurchaseOrder"
        WHERE "id"=${orderId} AND "companyId"=${companyId} AND "storeId"=${input.storeId} FOR UPDATE`;
      if(!order)return {status:404,error:"Δεν βρέθηκε η αγορά."};
      if(!["NEW","FINAL"].includes(order.status))return {status:409,error:"Το σύνολο αλλάζει μόνο σε πρόχειρο ή οριστικό που δεν έχει τιμολογηθεί."};
      if(!order.sourceDocumentId)return {status:409,error:"Η αγορά δεν έχει πρωτότυπο παραστατικό."};
      const [doc]=await tx.$queryRaw`SELECT "id","status","totalNet","totalVat","totalGross","paymentTransactionId" FROM "PurchaseDocument"
        WHERE "id"=${order.sourceDocumentId} AND "companyId"=${companyId} AND "storeId"=${input.storeId} FOR UPDATE`;
      if(!doc||doc.status!=="DRAFT")return {status:409,error:"Το παραστατικό δεν είναι πρόχειρο."};
      if(doc.paymentTransactionId)return {status:409,error:"Το παραστατικό έχει πληρωμή· δεν αλλάζει το σύνολό του."};
      const [alloc]=await tx.$queryRaw`SELECT to_regclass('"SupplierPaymentAllocation"')::text AS "name"`;
      if(alloc?.name){const a=await tx.$queryRaw`SELECT 1 FROM "SupplierPaymentAllocation" WHERE "companyId"=${companyId} AND "purchaseDocumentId"=${doc.id} LIMIT 1`;
        if(a.length)return {status:409,error:"Το παραστατικό έχει κατανομή πληρωμής· δεν αλλάζει το σύνολό του."};}
      const [lines]=await tx.$queryRaw`SELECT COALESCE(SUM("netAmount"),0) AS "net",COALESCE(SUM("grossAmount"),0) AS "gross",COUNT(*)::int AS "count" FROM "PurchaseOrderLine" WHERE "orderId"=${order.id}`;
      const gross=cents(input.totalGross);
      let net,vat;
      if(input.totalNet!==undefined){net=cents(input.totalNet);vat=gross-net}
      else if(cents(lines.gross)>0){net=Math.round(cents(lines.net)*gross/cents(lines.gross));vat=gross-net}
      else{net=cents(doc.totalNet);vat=gross-net}
      if(net<0||vat<0)return {status:409,error:"Δεν προκύπτουν έγκυρα ποσά καθαρής αξίας/ΦΠΑ· δώσε τα ρητά."};
      const before={totalNet:Number(doc.totalNet),totalVat:Number(doc.totalVat),totalGross:Number(doc.totalGross)},after={totalNet:net/100,totalVat:vat/100,totalGross:gross/100};
      if(cents(before.totalGross)===gross&&cents(before.totalNet)===net)return {ok:true,unchanged:true,orderId,before,after,linesGross:Math.round(Number(lines.gross)*100)/100};
      if(preview)return {ok:true,preview:true,orderId,before,after,linesGross:Math.round(Number(lines.gross)*100)/100};
      await tx.$executeRaw`UPDATE "PurchaseDocument" SET "totalNet"=${net/100},"totalVat"=${vat/100},"totalGross"=${gross/100},"updatedAt"=NOW() WHERE "id"=${doc.id}`;
      await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
        VALUES (${crypto.randomUUID()},${companyId},${input.storeId},${req.user.operatorId||null},${req.user.id},'PURCHASE_DRAFT_PRINTED_TOTAL_CORRECTED',
          ${JSON.stringify({orderId,documentId:doc.id,invoiceNumber:order.invoiceNumber||null,before,after,linesGross:Number(lines.gross),reason:input.reason,stockChanged:false})}::jsonb)`;
      return {ok:true,orderId,before,after,linesGross:Math.round(Number(lines.gross)*100)/100};
    },{timeout:30000});
    if(result.status)return res.status(result.status).json({error:result.error});
    res.json(result);
  }catch(error){next(error)}};
}
