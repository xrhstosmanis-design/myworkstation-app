// 21/12/2026 (λίστα ιδιοκτήτη §8/§10): πρωτότυπα τιμολογίου αγοράς σε ΚΑΘΕ κατάσταση (πρόχειρο, οριστικό,
// τιμολογημένο, αρχειοθετημένο), μόνο για ανάγνωση: φωτογραφίες/σελίδες του AI Reader και το PDF του myDATA.
// GET /api/purchase-orders/:orderId/originals?storeId=…  — Ιδιοκτήτης/Διαχειριστής/Υπεύθυνος (όχι Προσωπικό/POS).
import {z} from "zod";
import {prisma} from "../prisma.js";

const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const allowed=req=>req.user?.staffAccess!==true&&req.user?.tokenType!=="STORE_OPERATOR"&&roles.has(req.user?.role);
const MAX_PAGES=6,MAX_BYTES=12_000_000;

export async function loadPurchaseOriginals(db,companyId,orderId,storeId){
  const [order]=await db.$queryRaw`SELECT o."id",o."status",o."invoiceNumber",o."sourceDocumentId" FROM "PurchaseOrder" o
    WHERE o."id"=${orderId} AND o."companyId"=${companyId} AND o."storeId"=${storeId} LIMIT 1`;
  if(!order)return null;
  const pages=[],seen=new Set();let bytes=0;
  const add=(row,kind)=>{
    if(!row?.contentData||seen.has(row.id)||pages.length>=MAX_PAGES)return;
    if(bytes+row.contentData.length>MAX_BYTES)return;
    seen.add(row.id);bytes+=row.contentData.length;
    pages.push({index:pages.length,kind,filename:row.filename||null,mimeType:row.mimeType,dataUrl:row.contentData});
  };
  if(order.sourceDocumentId){
    // Φωτογραφίες/σελίδες που διάβασε ο AI Reader για το παραστατικό (κύρια + συνενωμένες σελίδες).
    const photos=await db.$queryRaw`SELECT a."id",a."filename",a."mimeType",a."contentData" FROM "AiReaderJob" j
      JOIN "DocumentAttachment" a ON a."id"=j."attachmentId" AND a."companyId"=j."companyId" AND a."storeId"=j."storeId"
      WHERE j."companyId"=${companyId} AND j."storeId"=${storeId} AND j."purchaseDocumentId"=${order.sourceDocumentId}
      ORDER BY j."createdAt",j."id" LIMIT ${MAX_PAGES}`;
    for(const row of photos)add(row,"PHOTO");
    // Το PDF του myDATA (θυρίδα), αν υπάρχει.
    const pdf=await db.$queryRaw`SELECT a."id",a."filename",a."mimeType",a."contentData",m."mark" FROM "MyDataInboundDocument" m
      JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
      JOIN "DocumentAttachment" a ON a."id"=i."attachmentId" AND a."companyId"=i."companyId" AND a."storeId"=i."storeId"
      WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND m."rawPayload"->>'mydataDraftDocumentId'=${order.sourceDocumentId}
        AND a."mimeType"='application/pdf' LIMIT 1`;
    for(const row of pdf)add(row,"MYDATA_PDF");
  }
  const [doc]=order.sourceDocumentId?await db.$queryRaw`SELECT "documentNumber","totalGross","status" FROM "PurchaseDocument" WHERE "id"=${order.sourceDocumentId} AND "companyId"=${companyId} LIMIT 1`:[];
  return {orderId:order.id,status:order.status,invoiceNumber:order.invoiceNumber||doc?.documentNumber||null,documentStatus:doc?.status||null,
    printedTotal:doc?.totalGross==null?null:Number(doc.totalGross),pages};
}

export function createPurchaseOriginalsHandler({db=prisma}={}){
  return async(req,res,next)=>{try{
    if(!allowed(req))return res.sendStatus(403);
    const {storeId}=z.object({storeId:z.string().min(1).max(180)}).parse(req.query||{});
    const result=await loadPurchaseOriginals(db,req.user.companyId,String(req.params.orderId||""),storeId);
    if(!result)return res.sendStatus(404);
    res.set("Cache-Control","private, no-store");
    res.json(result);
  }catch(error){next(error)}};
}
