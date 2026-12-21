// 21/12/2026 (λίστα ιδιοκτήτη §5): στενές αλλαγές καρτέλας είδους χωρίς πλήρη αντικατάσταση (η PATCH /:id/card
// ξαναγράφει όλη την καρτέλα με προεπιλογές). Πίσω από requireOwnerProductAccess + productAuditCapture.
//  PATCH /api/owner-products/:productId/basic     {expectedName, name?, categoryId?, subcategoryId?}
//  POST  /api/owner-products/:productId/barcodes  {barcode, unitMultiplier?}
import crypto from "crypto";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";

const router=Router();
const owned=async(db,companyId,productId)=>(await db.$queryRaw`SELECT "id","name","categoryId","subcategoryId","active" FROM "Product" WHERE "id"=${productId} AND "companyId"=${companyId} LIMIT 1`)[0]||null;
const basic=z.object({expectedName:z.string().max(250),name:z.string().trim().min(2).max(250).optional(),
  categoryId:z.string().min(1).max(180).nullable().optional(),subcategoryId:z.string().min(1).max(180).nullable().optional()}).strict()
  .refine(v=>v.name!==undefined||v.categoryId!==undefined||v.subcategoryId!==undefined,{message:"Καμία αλλαγή."});

router.patch("/:productId/basic",async(req,res,next)=>{try{
  const b=basic.parse(req.body||{}),companyId=req.user.companyId;
  const out=await prisma.$transaction(async tx=>{
    const [p]=await tx.$queryRaw`SELECT "id","name","categoryId","subcategoryId" FROM "Product" WHERE "id"=${req.params.productId} AND "companyId"=${companyId} FOR UPDATE`;
    if(!p)return {status:404,error:"Δεν βρέθηκε το προϊόν."};
    if(p.name!==b.expectedName)return {status:409,error:"Η καρτέλα άλλαξε στο μεταξύ. Άνοιξέ την ξανά."};
    const categoryId=b.categoryId===undefined?p.categoryId:b.categoryId;
    let subcategoryId=b.subcategoryId===undefined?p.subcategoryId:b.subcategoryId;
    if(b.categoryId!==undefined&&b.categoryId!==p.categoryId&&b.subcategoryId===undefined)subcategoryId=null;
    if(categoryId){const c=await tx.$queryRaw`SELECT 1 FROM "ProductCategory" WHERE "id"=${categoryId} AND "companyId"=${companyId} AND "active"=true LIMIT 1`;if(!c.length)return {status:400,error:"Η κατηγορία δεν είναι ενεργή στην εταιρεία."};}
    if(subcategoryId){const c=await tx.$queryRaw`SELECT 1 FROM "ProductSubcategory" WHERE "id"=${subcategoryId} AND "categoryId"=${categoryId||""} AND "companyId"=${companyId} AND "active"=true LIMIT 1`;if(!c.length)return {status:400,error:"Η υποκατηγορία δεν ανήκει στην κατηγορία."};}
    const name=b.name??p.name;
    await tx.$executeRaw`UPDATE "Product" SET "name"=${name},"categoryId"=${categoryId},"subcategoryId"=${subcategoryId},"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${p.id}`;
    return {ok:true,productId:p.id,before:{name:p.name,categoryId:p.categoryId,subcategoryId:p.subcategoryId},after:{name,categoryId,subcategoryId}};
  });
  return out.status?res.status(out.status).json({error:out.error}):res.json(out);
}catch(error){next(error)}});

const addBarcode=z.object({barcode:z.string().trim().regex(/^\d{6,18}$/),unitMultiplier:z.number().positive().max(100000).default(1)}).strict();
router.post("/:productId/barcodes",async(req,res,next)=>{try{
  const b=addBarcode.parse(req.body||{}),companyId=req.user.companyId;
  const out=await prisma.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${companyId+":barcode:"+b.barcode}))`;
    const p=await owned(tx,companyId,req.params.productId);
    if(!p)return {status:404,error:"Δεν βρέθηκε το προϊόν."};
    const [taken]=await tx.$queryRaw`SELECT pb."productId",p."name" FROM "ProductBarcode" pb JOIN "Product" p ON p."id"=pb."productId" AND p."companyId"=${companyId}
      WHERE pb."barcode"=${b.barcode} LIMIT 1`;
    if(taken&&taken.productId===p.id)return {ok:true,already:true,productId:p.id,barcode:b.barcode};
    if(taken)return {status:409,error:`Το barcode ${b.barcode} ανήκει ήδη στο «${taken.name}». Χρησιμοποίησε μεταφορά barcode ή συγχώνευση ειδών.`};
    const [{count}]=await tx.$queryRaw`SELECT COUNT(*)::int AS "count" FROM "ProductBarcode" WHERE "productId"=${p.id}`;
    if(count>=30)return {status:409,error:"Το είδος έχει ήδη 30 barcode."};
    await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier") VALUES (${crypto.randomUUID()},${p.id},${b.barcode},${b.unitMultiplier})`;
    return {ok:true,productId:p.id,barcode:b.barcode,unitMultiplier:b.unitMultiplier};
  });
  return out.status?res.status(out.status).json({error:out.error}):res.status(out.already?200:201).json(out);
}catch(error){next(error)}});

export default router;
