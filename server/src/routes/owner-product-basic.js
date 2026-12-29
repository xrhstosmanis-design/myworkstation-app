// 21/12/2026 (λίστα ιδιοκτήτη §5): στενές αλλαγές καρτέλας είδους χωρίς πλήρη αντικατάσταση (η PATCH /:id/card
// ξαναγράφει όλη την καρτέλα με προεπιλογές). Πίσω από requireOwnerProductAccess + productAuditCapture.
//  PATCH /api/owner-products/:productId/basic     {expectedName, name?, categoryId?, subcategoryId?}
//  POST  /api/owner-products/:productId/barcodes  {barcode, unitMultiplier?}
import crypto from "crypto";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {applyCategoryLayout,deleteHiddenCategories,hideEmptyCategories} from "../services/category-layout.js";
import {productsFromDrafts} from "../services/products-from-drafts.js";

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

// 28/12/2026: μαζική διάταξη κατηγοριών για ένα κατάστημα, μόνο Super Admin. preview:true δεν γράφει τίποτα.
const layout=z.object({storeId:z.string().min(1).max(180),preview:z.boolean().default(true),
  groups:z.array(z.object({category:z.string(),subcategory:z.string(),productIds:z.array(z.string()).max(2000).default([])}).strict()).min(1).max(400)}).strict();
const isSuperAdmin=user=>user?.isSuperAdmin===true||[user?.role,user?.platformRole].some(r=>String(r||"").toUpperCase()==="SUPER_ADMIN");
router.post("/category-layout",async(req,res,next)=>{try{
  if(!isSuperAdmin(req.user))return res.status(403).json({error:"Η μαζική διάταξη κατηγοριών γίνεται μόνο από Super Admin."});
  const b=layout.parse(req.body||{});
  res.json(await applyCategoryLayout(prisma,{companyId:req.user.companyId,...b,actorId:req.user.id||null,actorName:req.user.fullName||req.user.name||req.user.email||"Super Admin"}));
}catch(error){if(error?.status)return res.status(error.status).json({error:error.message});next(error)}});

// 29/12/2026: απόκρυψη άδειων κατηγοριών μετά τη νέα διάταξη. preview:true δεν γράφει τίποτα.
const hideEmpty=z.object({storeId:z.string().min(1).max(180),preview:z.boolean().default(true),ids:z.array(z.string().min(1).max(180)).max(5000).optional()}).strict();
router.post("/category-hide-empty",async(req,res,next)=>{try{
  if(!isSuperAdmin(req.user))return res.status(403).json({error:"Η απόκρυψη κατηγοριών γίνεται μόνο από Super Admin."});
  const b=hideEmpty.parse(req.body||{});
  res.json(await hideEmptyCategories(prisma,{companyId:req.user.companyId,...b,actorId:req.user.id||null,actorName:req.user.fullName||req.user.name||req.user.email||"Super Admin"}));
}catch(error){if(error?.status)return res.status(error.status).json({error:error.message});next(error)}});

// 29/12/2026: οριστική διαγραφή ήδη κρυμμένων κατηγοριών χωρίς κανένα είδος. preview:true δεν γράφει τίποτα.
router.post("/category-delete-hidden",async(req,res,next)=>{try{
  if(!isSuperAdmin(req.user))return res.status(403).json({error:"Η διαγραφή κατηγοριών γίνεται μόνο από Super Admin."});
  const b=hideEmpty.parse(req.body||{});
  res.json(await deleteHiddenCategories(prisma,{companyId:req.user.companyId,...b,actorId:req.user.id||null,actorName:req.user.fullName||req.user.name||req.user.email||"Super Admin"}));
}catch(error){if(error?.status)return res.status(error.status).json({error:error.message});next(error)}});

// 29/12/2026: νέα είδη χωρίς barcode από τα πρόχειρα του myDATA (άδειο κατάστημα). preview:true δεν γράφει τίποτα.
const fromDrafts=z.object({storeId:z.string().min(1).max(180),content:z.string().min(1).max(60000),fingerprint:z.string().length(64).optional(),preview:z.boolean()}).strict();
router.post("/products-from-drafts",async(req,res,next)=>{try{
  if(!isSuperAdmin(req.user))return res.status(403).json({error:"Η μαζική δημιουργία ειδών γίνεται μόνο από Super Admin."});
  const b=fromDrafts.parse(req.body||{});
  res.json(await productsFromDrafts(prisma,{companyId:req.user.companyId,...b,actorId:req.user.id||null,actorName:req.user.fullName||req.user.name||req.user.email||"Super Admin"}));
}catch(error){if(error?.status)return res.status(error.status).json({error:error.message});next(error)}});

export default router;
