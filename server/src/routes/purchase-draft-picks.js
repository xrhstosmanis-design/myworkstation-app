// 30/12/2026: ποια πρόχειρα είναι έτοιμα για μαζική οριστικοποίηση ή καταχώριση πιστωτικού. Μόνο ανάγνωση· κανένας έλεγχος δεν παρακάμπτεται,
// γιατί κάθε πρόχειρο ξαναελέγχεται ένα-ένα στην προεπισκόπηση και στην εκτέλεση.
import {z} from "zod";
import {prisma} from "../prisma.js";

const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const allowed=req=>req.user?.staffAccess!==true&&req.user?.tokenType!=="STORE_OPERATOR"&&roles.has(req.user?.role);
const query=z.object({storeId:z.string().min(1).max(180),kind:z.enum(["INVOICE","CREDIT"]),
  offset:z.coerce.number().int().min(0).max(99999).default(0),limit:z.coerce.number().int().min(1).max(50).default(50)}).strict();

export function createPurchaseDraftPicksHandler({db=prisma}={}){
  return async(req,res,next)=>{try{
    if(!allowed(req))return res.sendStatus(403);
    const q=query.parse(req.query||{}),companyId=req.user.companyId,credit=q.kind==="CREDIT";
    const rows=await db.$queryRaw`SELECT o."id",COUNT(*) OVER()::int AS "total"
      FROM "PurchaseOrder" o JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId" AND d."storeId"=o."storeId"
      WHERE o."companyId"=${companyId} AND o."storeId"=${q.storeId} AND o."status"='NEW' AND o."supplierId" IS NOT NULL
        AND d."status"='DRAFT' AND d."totalGross">0 AND (d."documentType"::text='CREDIT_NOTE')=${credit}::boolean
        AND (${credit}::boolean OR (EXISTS(SELECT 1 FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id")
          AND NOT EXISTS(SELECT 1 FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id" AND l."productId" IS NULL)))
      ORDER BY d."documentDate",o."id" OFFSET ${q.offset}::int LIMIT ${q.limit}::int`;
    res.json({ok:true,kind:q.kind,offset:q.offset,total:rows[0]?.total??0,orderIds:rows.map(r=>r.id)});
  }catch(error){next(error)}};
}
