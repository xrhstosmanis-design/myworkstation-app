import { buildEfoodPromotionWorkbook } from "../efood-promotion-workbook.js";
import {executeHotTableBootstrap} from "../hot-table-schema.js";
import crypto from "crypto";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {auth} from "../middleware/auth.js";
import {transferVatDepartment} from "../services/store-catalog-replace.js";

const router=Router();
const uid=()=>crypto.randomUUID();
const allowed=req=>req.user?.isSuperAdmin===true||req.user?.platformRole==="SUPER_ADMIN";

router.use(auth);
router.use((req,res,next)=>allowed(req)?next():res.status(403).json({error:"Απαιτείται πρόσβαση Platform Super Admin."}));

let schemaReady;
async function ensureSchema(){
  if(!schemaReady)schemaReady=(async()=>{
    await executeHotTableBootstrap(prisma,`ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "subcategoryId" TEXT`);
    await executeHotTableBootstrap(prisma,`ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "vatDepartmentId" TEXT`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PlatformBulkCatalogAudit" (
      "id" TEXT PRIMARY KEY,"actorId" TEXT,"productIdsJson" JSONB NOT NULL,"storeIdsJson" JSONB NOT NULL,
      "createdProducts" INTEGER NOT NULL DEFAULT 0,"activatedMappings" INTEGER NOT NULL DEFAULT 0,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PlatformBulkPromotionAudit" (
      "id" TEXT PRIMARY KEY,"actorId" TEXT,"promotionType" TEXT NOT NULL,"masterProductIdsJson" JSONB NOT NULL,"storeIdsJson" JSONB NOT NULL,
      "createdPromotions" INTEGER NOT NULL DEFAULT 0,"createdProducts" INTEGER NOT NULL DEFAULT 0,"activatedMappings" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PlatformStoreCatalogTransferAudit" (
      "id" TEXT PRIMARY KEY,"actorId" TEXT,"companyId" TEXT NOT NULL,"sourceStoreId" TEXT NOT NULL,
      "destinationStoreId" TEXT NOT NULL,"productIdsJson" JSONB NOT NULL,"createdCount" INTEGER NOT NULL DEFAULT 0,
      "updatedCount" INTEGER NOT NULL DEFAULT 0,"excludedCount" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await prisma.$executeRawUnsafe(`ALTER TABLE "PriceCatalogPromotion" ADD COLUMN IF NOT EXISTS "offerMode" TEXT NOT NULL DEFAULT 'FIXED_PRICE'`);
    await prisma.$executeRawUnsafe(`ALTER TABLE "PriceCatalogPromotion" ADD COLUMN IF NOT EXISTS "discountAmount" NUMERIC(14,4) NOT NULL DEFAULT 0`);
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PriceCatalogPromotionGiftProduct" ("promotionId" TEXT NOT NULL,"companyId" TEXT NOT NULL,"productId" TEXT NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY("promotionId","productId"))`);
  })().catch(error=>{schemaReady=undefined;throw error});
  return schemaReady;
}
router.use(async(req,res,next)=>{try{await ensureSchema();next()}catch(error){next(error)}});

router.get("/targets",async(req,res,next)=>{
  try{
    const companies=await prisma.company.findMany({where:{active:true},select:{id:true,name:true,stores:{where:{active:true},select:{id:true,name:true,city:true},orderBy:{name:"asc"}}},orderBy:{name:"asc"}});
    const efoodStores = await prisma.$queryRaw`SELECT DISTINCT sp."storeId" FROM "StoreProduct" sp
      JOIN "Store" s ON s.id = sp."storeId"
      JOIN "Company" c ON c.id = s."companyId"
      JOIN "Product" p ON p.id = sp."productId" AND p."companyId" = s."companyId"
      WHERE s.active AND c.active AND sp.active AND p.active AND p."efoodEnabled" AND p."efoodPrice" > 0`;
    res.json({companies, efoodStoreIds: efoodStores.map(row => row.storeId)});
  }catch(error){next(error)}
});

router.get("/products",async(req,res,next)=>{
  try{
    const q=String(req.query.q||"").trim(),category=String(req.query.category||"").trim(),subcategory=String(req.query.subcategory||"").trim(),like=`%${q}%`;
    const rows=await prisma.$queryRaw`
      SELECT p."id",p."sourceCode",p."name",p."categoryName",p."subcategoryName",p."brandName",p."defaultRetailPrice",p."defaultCostPrice",p."vatRate",p."vatVerified",
        COALESCE((SELECT json_agg(b."barcode" ORDER BY b."barcode") FROM "MasterProductBarcode" b WHERE b."masterProductId"=p."id" AND b."scanEnabled"=true),'[]') AS barcodes
      FROM "MasterProduct" p
      WHERE p."active"=true
        AND (${q===""} OR p."name" ILIKE ${like} OR p."sourceCode" ILIKE ${like} OR EXISTS(SELECT 1 FROM "MasterProductBarcode" bx WHERE bx."masterProductId"=p."id" AND bx."barcode" ILIKE ${like}))
        AND (${category===""} OR p."categoryName"=${category})
        AND (${subcategory===""} OR p."subcategoryName"=${subcategory})
      ORDER BY p."categoryName" NULLS LAST,p."subcategoryName" NULLS LAST,p."name" LIMIT 500`;
    const categories=await prisma.$queryRaw`SELECT DISTINCT "categoryName" AS name FROM "MasterProduct" WHERE "active"=true AND "categoryName" IS NOT NULL ORDER BY "categoryName"`;
    const subcategories=category?await prisma.$queryRaw`SELECT DISTINCT "subcategoryName" AS name FROM "MasterProduct" WHERE "active"=true AND "categoryName"=${category} AND "subcategoryName" IS NOT NULL ORDER BY "subcategoryName"`:[];
    res.json({rows:rows.map(row=>({...row,defaultRetailPrice:row.defaultRetailPrice===null?null:Number(row.defaultRetailPrice),defaultCostPrice:row.defaultCostPrice===null?null:Number(row.defaultCostPrice),vatRate:row.vatRate===null?null:Number(row.vatRate)})),categories:categories.map(x=>x.name),subcategories:subcategories.map(x=>x.name)});
  }catch(error){next(error)}
});

const dispatchSchema=z.object({masterProductIds:z.array(z.string().min(1)).min(1).max(500),storeIds:z.array(z.string().min(1)).min(1).max(200)}).superRefine((body,ctx)=>{
  if(body.masterProductIds.length*body.storeIds.length>10000)ctx.addIssue({code:z.ZodIssueCode.custom,message:"Επιτρέπονται έως 10.000 συνδυασμοί προϊόν × κατάστημα."});
});

const storeCatalogTransferSchema=z.object({
  sourceStoreId:z.string().min(1),destinationStoreId:z.string().min(1),
  productIds:z.array(z.string().min(1)).min(1).max(10000),confirm:z.boolean().default(false)
}).refine(value=>value.sourceStoreId!==value.destinationStoreId,{message:"Τα καταστήματα πρέπει να είναι διαφορετικά."});

const excludedCatalogProduct=row=>/(εισιτ|ticket|scratch|σκρατς)/i.test(`${row.name||""} ${row.categoryName||""} ${row.subcategoryName||""}`);

async function storeCatalogTransferRows(sourceStoreId,destinationStoreId,sourceCompanyId,destinationCompanyId,productIds=null){
  return prisma.$queryRaw`
    SELECT p."id",p."name",p."sku",p."salePrice",p."vatRate",p."categoryId",p."subcategoryId",
      COALESCE(src."salePrice",p."salePrice") AS "sourceSalePrice",
      COALESCE((SELECT json_agg(pb."barcode" ORDER BY pb."barcode") FROM "ProductBarcode" pb WHERE pb."productId"=p."id"),'[]') AS barcodes,
      COALESCE((SELECT json_agg(json_build_object('id',v."id",'description',v."description",'vatRate',v."vatRate") ORDER BY v."description")
        FROM "ManagementVatDepartment" v WHERE v."companyId"=${destinationCompanyId} AND v."active"=true),'[]') AS "destinationVatDepartments",
      dst."id" AS "destinationMappingId",dst."vatDepartmentIdOverride" AS "destinationVatDepartmentId",
      sv."id" AS "sourceVatDepartmentId",sv."description" AS "sourceVatDescription",sv."legacyVatCode" AS "sourceVatCode",
      sv."vatRate"::float8 AS "sourceVatRate",sv."cashRegisterDepartment" AS "sourceVatRegister"
    FROM "Product" p
    JOIN "StoreProduct" src ON src."productId"=p."id" AND src."storeId"=${sourceStoreId} AND src."active"=true
    LEFT JOIN "ManagementVatDepartment" sv ON sv."id"=COALESCE(src."vatDepartmentIdOverride",p."vatDepartmentId") AND sv."companyId"=p."companyId"
    LEFT JOIN "StoreProduct" dst ON dst."productId"=p."id" AND dst."storeId"=${destinationStoreId}
    WHERE p."companyId"=${sourceCompanyId} AND p."active"=true
      AND (${productIds===null} OR p."id"=ANY(${productIds||[]}::text[]))
    ORDER BY p."name"`;
}

// 19/12/2026: VAT department by Kiosk code (+rate, register for code-less),
// never by rate alone: several destination departments can share 0% or 24%.
async function destinationVatDepartments(db,companyId){
  return db.$queryRaw`SELECT "id","description","legacyVatCode" AS code,"vatRate"::float8 AS "vatRate","cashRegisterDepartment" AS register
    FROM "ManagementVatDepartment" WHERE "companyId"=${companyId} AND "active"=true`;
}

router.post("/store-catalog-transfer/preview",async(req,res,next)=>{
  try{
    const body=storeCatalogTransferSchema.parse(req.body||{});
    const stores=await prisma.store.findMany({where:{id:{in:[body.sourceStoreId,body.destinationStoreId]},active:true},select:{id:true,name:true,companyId:true}});
    if(stores.length!==2)return res.status(400).json({error:"Τα καταστήματα πρέπει να είναι ενεργά."});
    const source=stores.find(x=>x.id===body.sourceStoreId),destination=stores.find(x=>x.id===body.destinationStoreId);
    const rows=await storeCatalogTransferRows(body.sourceStoreId,body.destinationStoreId,source.companyId,destination.companyId,body.productIds);
    const excluded=rows.filter(excludedCatalogProduct),eligible=rows.filter(row=>!excludedCatalogProduct(row));
    const departments=await destinationVatDepartments(prisma,destination.companyId);
    const unmapped=eligible.map(row=>({row,match:transferVatDepartment(row,departments)})).filter(x=>!x.match.department).map(x=>({id:x.row.id,name:x.row.name,sku:x.row.sku,reason:x.match.reason}));
    res.json({unmapped,unmappedCount:unmapped.length,sourceStore:stores.find(x=>x.id===body.sourceStoreId),destinationStore:stores.find(x=>x.id===body.destinationStoreId),items:eligible.map(row=>({...row,sourceSalePrice:Number(row.sourceSalePrice||0),vatRate:Number(row.vatRate||0),barcodes:Array.isArray(row.barcodes)?row.barcodes:[]})),excluded:excluded.map(row=>({id:row.id,name:row.name,sku:row.sku})),count:eligible.length,excludedCount:excluded.length,note:"Η αντιστοίχιση τμήματος ΦΠΑ γίνεται μόνο με ενεργό τμήμα του καταστήματος προορισμού."});
  }catch(error){if(error?.name==="ZodError")return res.status(400).json({error:"Ελέγξτε τα καταστήματα και τα προϊόντα."});next(error)}
});

router.get("/store-catalog-transfer/products",async(req,res,next)=>{
  try{
    const storeId=String(req.query.storeId||"").trim(),q=String(req.query.q||"").trim();
    if(!storeId)return res.status(400).json({error:"Λείπει το κατάστημα προέλευσης."});
    const [store]=await prisma.store.findMany({where:{id:storeId,active:true},select:{id:true,companyId:true,name:true}});
    if(!store)return res.status(404).json({error:"Δεν βρέθηκε ενεργό κατάστημα."});
    const like=`%${q}%`;
    const rows=await prisma.$queryRaw`SELECT p."id",p."name",p."sku",p."salePrice",p."vatRate",COALESCE(sp."salePrice",p."salePrice") AS "sourceSalePrice",
      COALESCE((SELECT json_agg(pb."barcode" ORDER BY pb."barcode") FROM "ProductBarcode" pb WHERE pb."productId"=p."id"),'[]') AS barcodes
      FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} AND sp."active"=true
      WHERE p."companyId"=${store.companyId} AND p."active"=true AND (${q===""} OR p."name" ILIKE ${like} OR p."sku" ILIKE ${like} OR EXISTS(SELECT 1 FROM "ProductBarcode" pb WHERE pb."productId"=p."id" AND pb."barcode" ILIKE ${like}))
      ORDER BY p."name" LIMIT 10000`;
    res.json({store,items:rows.map(row=>({...row,sourceSalePrice:Number(row.sourceSalePrice||0),vatRate:Number(row.vatRate||0),barcodes:Array.isArray(row.barcodes)?row.barcodes:[]}))});
  }catch(error){next(error)}
});

router.post("/store-catalog-transfer/commit",async(req,res,next)=>{
  try{
    const body=storeCatalogTransferSchema.parse(req.body||{});
    if(body.confirm!==true)return res.status(400).json({error:"Απαιτείται επιβεβαίωση οριστικής καταχώρισης."});
    const stores=await prisma.store.findMany({where:{id:{in:[body.sourceStoreId,body.destinationStoreId]},active:true},select:{id:true,name:true,companyId:true}});
    if(stores.length!==2)return res.status(400).json({error:"Τα καταστήματα πρέπει να είναι ενεργά."});
    const source=stores.find(x=>x.id===body.sourceStoreId),destination=stores.find(x=>x.id===body.destinationStoreId),companyId=destination.companyId;
    const rows=await storeCatalogTransferRows(body.sourceStoreId,body.destinationStoreId,source.companyId,destination.companyId,body.productIds),eligible=rows.filter(row=>!excludedCatalogProduct(row));
    let createdCount=0,updatedCount=0;const unmapped=[];
    await prisma.$transaction(async tx=>{
      const departments=await destinationVatDepartments(tx,companyId);
      for(const row of eligible){
        const match=transferVatDepartment(row,departments);
        if(!match.department){unmapped.push({id:row.id,name:row.name,sku:row.sku,reason:match.reason});continue;}
        const vatDepartmentId=match.department.id,vatRate=Number(match.department.vatRate);
        let destinationProduct=(await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "companyId"=${companyId} AND "sku"=${row.sku} LIMIT 1`)[0];
        if(!destinationProduct){
          const productId=uid();
          await tx.$executeRaw`INSERT INTO "Product" ("id","companyId","sku","name","unit","vatRate","vatDepartmentId","salePrice","costPrice","trackStock","active") VALUES (${productId},${companyId},${row.sku},${row.name},'PIECE',${vatRate},${vatDepartmentId},${Number(row.sourceSalePrice||0)},0,true,true)`;
          destinationProduct={id:productId};
          for(const barcode of (Array.isArray(row.barcodes)?row.barcodes:[])){
            const exists=await tx.$queryRaw`SELECT pb."id" FROM "ProductBarcode" pb JOIN "Product" p ON p."id"=pb."productId" WHERE p."companyId"=${companyId} AND pb."barcode"=${barcode} LIMIT 1`;
            if(!exists[0])await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier") VALUES (${uid()},${productId},${barcode},1)`;
          }
        }else{
          await tx.$executeRaw`UPDATE "Product" SET "name"=${row.name},"vatRate"=${vatRate},"vatDepartmentId"=${vatDepartmentId},"salePrice"=${Number(row.sourceSalePrice||0)},"active"=true WHERE "id"=${destinationProduct.id} AND "companyId"=${companyId}`;
        }
        const before=await tx.$queryRaw`SELECT "id" FROM "StoreProduct" WHERE "storeId"=${body.destinationStoreId} AND "productId"=${destinationProduct.id} LIMIT 1`;
        // No store-level VAT override: the POS prefers it over the product department,
        // which would hide later BackOffice department fixes.
        await tx.$executeRaw`INSERT INTO "StoreProduct" ("id","storeId","productId","salePrice","currentStock","active","vatDepartmentIdOverride") VALUES (${uid()},${body.destinationStoreId},${destinationProduct.id},${Number(row.sourceSalePrice||0)},0,true,NULL) ON CONFLICT ("storeId","productId") DO UPDATE SET "salePrice"=EXCLUDED."salePrice","currentStock"=0,"active"=true,"vatDepartmentIdOverride"=NULL,"updatedAt"=CURRENT_TIMESTAMP`;
        if(before[0])updatedCount++;else createdCount++;
      }
      await tx.$executeRaw`INSERT INTO "PlatformStoreCatalogTransferAudit" ("id","actorId","companyId","sourceStoreId","destinationStoreId","productIdsJson","createdCount","updatedCount","excludedCount") VALUES (${uid()},${req.user.id},${companyId},${body.sourceStoreId},${body.destinationStoreId},${JSON.stringify(eligible.map(x=>x.id))}::jsonb,${createdCount},${updatedCount},${rows.length-eligible.length})`;
    });
    res.json({ok:true,sourceStoreId:body.sourceStoreId,destinationStoreId:body.destinationStoreId,createdCount,updatedCount,excludedCount:rows.length-eligible.length,unmappedCount:unmapped.length,unmapped,stockChanged:false,vatSource:"DESTINATION_KIOSK_CODE"});
  }catch(error){if(error?.name==="ZodError")return res.status(400).json({error:"Η τελική επιβεβαίωση δεν είναι έγκυρη."});next(error)}
});

async function ensureCategory(tx,companyId,name){
  if(!name)return null;
  const rows=await tx.$queryRaw`SELECT "id" FROM "ProductCategory" WHERE "companyId"=${companyId} AND "name"=${name} LIMIT 1`;
  if(rows[0])return rows[0].id;
  const id=uid();await tx.$executeRaw`INSERT INTO "ProductCategory" ("id","companyId","name") VALUES (${id},${companyId},${name})`;return id;
}
async function ensureSubcategory(tx,companyId,categoryId,name){
  if(!categoryId||!name)return null;
  const rows=await tx.$queryRaw`SELECT "id" FROM "ProductSubcategory" WHERE "companyId"=${companyId} AND "categoryId"=${categoryId} AND "name"=${name} LIMIT 1`;
  if(rows[0])return rows[0].id;
  const id=uid();await tx.$executeRaw`INSERT INTO "ProductSubcategory" ("id","companyId","categoryId","name") VALUES (${id},${companyId},${categoryId},${name})`;return id;
}
async function ensureVat(tx,companyId,rate){
  if(rate===null||rate===undefined)return null;
  const n=Number(rate);const rows=await tx.$queryRaw`SELECT "id" FROM "ManagementVatDepartment" WHERE "companyId"=${companyId} AND "vatRate"=${n} AND "active"=true ORDER BY "createdAt" LIMIT 1`;
  if(rows[0])return rows[0].id;
  const id=uid(),description=`ΦΠΑ ${n}%`;await tx.$executeRaw`INSERT INTO "ManagementVatDepartment" ("id","companyId","description","vatRate","active","commerce") VALUES (${id},${companyId},${description},${n},true,true)`;return id;
}
async function ensureTenantProduct(tx,companyId,master,targetStores){
  const existing=await tx.$queryRaw`SELECT "id","salePrice" FROM "Product" WHERE "companyId"=${companyId} AND "masterProductId"=${master.id} LIMIT 1`;
  let productId=existing[0]?.id,createdProduct=false,activatedMappings=0;
  if (!productId) {
    const [sameSku] = await tx.$queryRaw`
      SELECT p."id", p."masterProductId", EXISTS (
        SELECT 1 FROM "ProductBarcode" pb
        JOIN "MasterProductBarcode" mb ON mb."barcode" = pb."barcode"
        WHERE pb."productId" = p."id" AND mb."masterProductId" = ${master.id}
          AND mb."scanEnabled" = true
      ) AS "matchingBarcode"
      FROM "Product" p WHERE p."companyId" = ${companyId} AND p."sku" = ${master.sourceCode}
    `;
    if (sameSku) {
      if (sameSku.masterProductId !== null || !sameSku.matchingBarcode) {
        const error = new Error(`Ο κωδικός «${master.sourceCode}» χρησιμοποιείται ήδη από διαφορετικό είδος.`);
        error.status = 409;
        throw error;
      }
      productId = sameSku.id;
    }
  }
  if(!productId){
    const categoryId=await ensureCategory(tx,companyId,master.categoryName),subcategoryId=await ensureSubcategory(tx,companyId,categoryId,master.subcategoryName),vatDepartmentId=await ensureVat(tx,companyId,master.vatRate);
    productId=uid();const salePrice=Number(master.defaultRetailPrice||0),costPrice=Number(master.defaultCostPrice||0),vatRate=Number(master.vatRate||0),verified=master.vatVerified===true;
    await tx.$executeRaw`INSERT INTO "Product" ("id","companyId","categoryId","subcategoryId","vatDepartmentId","sku","name","unit","vatRate","vatVerified","salePrice","costPrice","trackStock","active","masterProductId") VALUES (${productId},${companyId},${categoryId},${subcategoryId},${vatDepartmentId},${master.sourceCode},${master.name},'PIECE',${vatRate},${verified},${salePrice},${costPrice},true,true,${master.id})`;
    const barcodes=await tx.$queryRaw`SELECT "barcode" FROM "MasterProductBarcode" WHERE "masterProductId"=${master.id} AND "scanEnabled"=true ORDER BY "barcode"`;
    for(const row of barcodes){const dup=await tx.$queryRaw`SELECT pb."id" FROM "ProductBarcode" pb JOIN "Product" p ON p."id"=pb."productId" WHERE p."companyId"=${companyId} AND pb."barcode"=${row.barcode} LIMIT 1`;if(!dup[0])await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier") VALUES (${uid()},${productId},${row.barcode},1)`}
    createdProduct=true;
  }
  const fallback=Number(master.defaultRetailPrice??existing[0]?.salePrice??0);
  for(const store of targetStores){
    const before=await tx.$queryRaw`SELECT "id" FROM "StoreProduct" WHERE "storeId"=${store.id} AND "productId"=${productId} LIMIT 1`;
    await tx.$executeRaw`INSERT INTO "StoreProduct" ("id","storeId","productId","salePrice","active") VALUES (${uid()},${store.id},${productId},${fallback},true) ON CONFLICT ("storeId","productId") DO UPDATE SET "active"=true,"updatedAt"=CURRENT_TIMESTAMP`;
    if(!before[0])activatedMappings++;
  }
  const product=(await tx.$queryRaw`SELECT "id","name","salePrice" FROM "Product" WHERE "id"=${productId} LIMIT 1`)[0];
  return {product,createdProduct,activatedMappings};
}

router.post("/dispatch",async(req,res,next)=>{
  try{
    const body=dispatchSchema.parse(req.body||{}),productIds=[...new Set(body.masterProductIds)],storeIds=[...new Set(body.storeIds)];
    const [masters,stores]=await Promise.all([
      prisma.$queryRaw`SELECT "id","sourceCode","name","categoryName","subcategoryName","defaultRetailPrice","defaultCostPrice","vatRate","vatVerified","active" FROM "MasterProduct" WHERE "id"=ANY(${productIds}::text[]) AND "active"=true`,
      prisma.store.findMany({where:{id:{in:storeIds},active:true},select:{id:true,name:true,companyId:true}})
    ]);
    if(masters.length!==productIds.length)return res.status(400).json({error:"Ένα ή περισσότερα προϊόντα δεν είναι ενεργά στον Master Catalog."});
    if(stores.length!==storeIds.length)return res.status(400).json({error:"Ένα ή περισσότερα καταστήματα δεν είναι ενεργά."});
    const byCompany=new Map();for(const store of stores){const list=byCompany.get(store.companyId)||[];list.push(store);byCompany.set(store.companyId,list)}
    let createdProducts=0,activatedMappings=0;
    await prisma.$transaction(async tx=>{
      for(const [companyId,targetStores] of byCompany){
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`platform-dispatch:${companyId}`}))::text AS "lock"`;
        for(const master of masters){const ensured=await ensureTenantProduct(tx,companyId,master,targetStores);if(ensured.createdProduct)createdProducts++;activatedMappings+=ensured.activatedMappings}
      }
      await tx.$executeRaw`INSERT INTO "PlatformBulkCatalogAudit" ("id","actorId","productIdsJson","storeIdsJson","createdProducts","activatedMappings") VALUES (${uid()},${req.user.id},${JSON.stringify(productIds)}::jsonb,${JSON.stringify(storeIds)}::jsonb,${createdProducts},${activatedMappings})`;
      for(const store of stores)await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","actorId","eventType","details") VALUES (${uid()},${store.companyId},${store.id},${req.user.id},'MASTER_PRODUCTS_DISPATCHED',${JSON.stringify({productCount:masters.length,productNames:masters.map(product=>product.name),masterProductIds:productIds,createdProducts,activatedMappings})}::jsonb)`;
    });
    res.json({ok:true,products:masters.length,stores:stores.length,createdProducts,activatedMappings});
  }catch(error){if(error?.name==="ZodError")return res.status(400).json({error:"Ελέγξτε την επιλογή προϊόντων και καταστημάτων.",details:error.issues});next(error)}
});

const promotionSchema=z.object({
  masterProductIds:z.array(z.string().min(1)).min(1).max(200),storeIds:z.array(z.string().min(1)).min(1).max(200),
  giftMasterProductIds:z.array(z.string().min(1)).max(200).default([]),
  promotionType:z.enum(["LEAFLET","GIFT"]),offerMode:z.enum(["DISCOUNT_PERCENT","DISCOUNT_AMOUNT","FIXED_PRICE"]).default("DISCOUNT_PERCENT"),
  discountPercent:z.coerce.number().min(0).max(100).default(0),discountAmount:z.coerce.number().min(0).max(999999).default(0),offerPrice:z.coerce.number().min(0).nullable().optional(),
  saleQuantity:z.coerce.number().positive().max(9999).default(1),bonusQuantity:z.coerce.number().min(0).max(9999).default(0),
  validFrom:z.string().min(1),validUntil:z.string().nullable().optional(),active:z.boolean().default(true)
}).superRefine((body,ctx)=>{
  if(body.masterProductIds.length*body.storeIds.length>10000)ctx.addIssue({code:z.ZodIssueCode.custom,message:"Επιτρέπονται έως 10.000 συνδυασμοί προϊόν × κατάστημα."});
  if(body.promotionType==="LEAFLET"&&body.offerMode==="FIXED_PRICE"&&(body.offerPrice===null||body.offerPrice===undefined))ctx.addIssue({code:z.ZodIssueCode.custom,path:["offerPrice"],message:"Χρειάζεται τιμή προσφοράς."});
  if(body.promotionType==="LEAFLET"&&body.offerMode==="DISCOUNT_AMOUNT"&&body.discountAmount<=0)ctx.addIssue({code:z.ZodIssueCode.custom,path:["discountAmount"],message:"Χρειάζεται ποσό έκπτωσης μεγαλύτερο από 0."});
  if(body.promotionType==="GIFT"&&body.bonusQuantity<=0)ctx.addIssue({code:z.ZodIssueCode.custom,path:["bonusQuantity"],message:"Η ποσότητα δώρου πρέπει να είναι μεγαλύτερη από 0."});
  if(body.promotionType==="GIFT"&&!body.giftMasterProductIds.length)ctx.addIssue({code:z.ZodIssueCode.custom,path:["giftMasterProductIds"],message:"Επίλεξε τουλάχιστον ένα επιτρεπόμενο προϊόν δώρου."});
});
const asDate=value=>{const d=new Date(value);return Number.isNaN(d.getTime())?null:d};

router.get("/promotions/efood-xlsx", async (req, res, next) => {
  try {
    const storeId = typeof req.query.storeId === "string" ? req.query.storeId : "";
    const store = await prisma.store.findFirst({
      where: { id: storeId, active: true, company: { active: true } },
      select: { companyId: true },
    });
    if (!store) return res.status(404).json({error: "Δεν βρέθηκε ενεργό κατάστημα."});
    const eligibleStores = await prisma.$queryRaw`SELECT DISTINCT sp."storeId" FROM "StoreProduct" sp
      JOIN "Store" s ON s.id = sp."storeId"
      JOIN "Company" c ON c.id = s."companyId"
      JOIN "Product" p ON p.id = sp."productId" AND p."companyId" = s."companyId"
      WHERE s.active AND c.active AND sp.active AND p.active AND p."efoodEnabled" AND p."efoodPrice" > 0 AND s.id = ${storeId}`;
    if (!eligibleStores.length) return res.status(422).json({error: "Το κατάστημα δεν έχει ενεργά είδη με τιμή efood."});
    res.set("Cache-Control", "no-store").json(await buildEfoodPromotionWorkbook(store.companyId, storeId));
  } catch (error) {
    next(error);
  }
});

router.get("/promotions",async(req,res,next)=>{
  try{
    const rows=await prisma.$queryRaw`
      SELECT pr."id",pr."companyId",c."name" AS "companyName",pr."productId",p."name" AS "productName",p."sku",
        pr."promotionType",pr."offerMode",pr."originalPrice",pr."offerPrice",pr."discountPercent",pr."discountAmount",
        pr."saleQuantity",pr."bonusQuantity",pr."validFrom",pr."validUntil",pr."active",pr."createdAt",pr."createdByName",
        COALESCE(json_agg(json_build_object('id',s."id",'name',s."name")) FILTER (WHERE s."id" IS NOT NULL),'[]'::json) AS "stores"
      FROM "PriceCatalogPromotion" pr
      JOIN "Company" c ON c."id"=pr."companyId"
      JOIN "Product" p ON p."id"=pr."productId" AND p."companyId"=pr."companyId"
      LEFT JOIN "PriceCatalogPromotionStore" ps ON ps."promotionId"=pr."id" AND ps."companyId"=pr."companyId"
      LEFT JOIN "Store" s ON s."id"=ps."storeId" AND s."companyId"=pr."companyId"
      GROUP BY pr."id",c."name",p."name",p."sku"
      ORDER BY pr."validFrom" DESC,pr."createdAt" DESC LIMIT 1000`;
    res.json({items:rows,count:rows.length});
  }catch(error){next(error)}
});

router.get("/promotions/analysis",async(req,res,next)=>{
  try{
    const rows=await prisma.$queryRaw`
      SELECT pr."id",pr."companyId",c."name" AS "companyName",p."name" AS "productName",pr."promotionType",pr."active",pr."validFrom",pr."validUntil",
        COUNT(DISTINCT sl."saleId") FILTER (WHERE sale."id" IS NOT NULL AND sl."quantity">0)::int AS "salesCount",
        COALESCE(SUM(CASE WHEN sale."id" IS NOT NULL AND sl."quantity">0 THEN sl."quantity" ELSE 0 END),0) AS "soldQuantity",
        COALESCE(SUM(CASE WHEN sale."id" IS NOT NULL AND sl."quantity">0 THEN sl."lineTotal" ELSE 0 END),0) AS "salesAmount",
        COALESCE(SUM(CASE WHEN sale."id" IS NOT NULL AND sl."quantity">0 THEN sl."discount" ELSE 0 END),0) AS "discountAmount",
        COALESCE(SUM(CASE WHEN sale."id" IS NOT NULL AND sl."quantity"<0 THEN -sl."quantity" ELSE 0 END),0) AS "returnedQuantity",
        COALESCE(SUM(CASE WHEN sale."id" IS NOT NULL AND sl."quantity"<0 THEN -sl."lineTotal" ELSE 0 END),0) AS "returnedAmount"
      FROM "PriceCatalogPromotion" pr
      JOIN "Company" c ON c."id"=pr."companyId"
      JOIN "Product" p ON p."id"=pr."productId" AND p."companyId"=pr."companyId"
      LEFT JOIN "SaleLine" sl ON sl."promotionId"=pr."id"
      LEFT JOIN "Sale" sale ON sale."id"=sl."saleId" AND sale."companyId"=pr."companyId" AND sale."status"='COMPLETED'
      GROUP BY pr."id",c."name",p."name"
      ORDER BY "salesAmount" DESC,pr."validFrom" DESC LIMIT 1000`;
    const totals=rows.reduce((sum,row)=>({
      salesCount:sum.salesCount+Number(row.salesCount||0),soldQuantity:sum.soldQuantity+Number(row.soldQuantity||0),
      salesAmount:sum.salesAmount+Number(row.salesAmount||0),discountAmount:sum.discountAmount+Number(row.discountAmount||0),
      returnedQuantity:sum.returnedQuantity+Number(row.returnedQuantity||0),returnedAmount:sum.returnedAmount+Number(row.returnedAmount||0)
    }),{salesCount:0,soldQuantity:0,salesAmount:0,discountAmount:0,returnedQuantity:0,returnedAmount:0});
    res.json({items:rows,totals,note:"Η ανάλυση περιλαμβάνει όλες τις εταιρείες και μόνο πωλήσεις με συγκεκριμένο promotionId."});
  }catch(error){next(error)}
});

router.post("/promotions",async(req,res,next)=>{
  try{
    const body=promotionSchema.parse(req.body||{}),productIds=[...new Set(body.masterProductIds)],giftMasterProductIds=[...new Set(body.giftMasterProductIds)],storeIds=[...new Set(body.storeIds)],validFrom=asDate(body.validFrom),validUntil=body.validUntil?asDate(body.validUntil):null;
    if(!validFrom||body.validUntil&&!validUntil)return res.status(400).json({error:"Μη έγκυρη ημερομηνία προσφοράς."});
    if(validUntil&&validUntil<validFrom)return res.status(400).json({error:"Η λήξη δεν μπορεί να είναι πριν από την έναρξη."});
    const [masters,giftMasters,stores]=await Promise.all([
      prisma.$queryRaw`SELECT "id","sourceCode","name","categoryName","subcategoryName","defaultRetailPrice","defaultCostPrice","vatRate","vatVerified" FROM "MasterProduct" WHERE "id"=ANY(${productIds}::text[]) AND "active"=true`,
      giftMasterProductIds.length?prisma.$queryRaw`SELECT "id","sourceCode","name","categoryName","subcategoryName","defaultRetailPrice","defaultCostPrice","vatRate","vatVerified" FROM "MasterProduct" WHERE "id"=ANY(${giftMasterProductIds}::text[]) AND "active"=true`:Promise.resolve([]),
      prisma.store.findMany({where:{id:{in:storeIds},active:true},select:{id:true,name:true,companyId:true}})
    ]);
    if(masters.length!==productIds.length)return res.status(400).json({error:"Ένα ή περισσότερα προϊόντα δεν είναι ενεργά στον Master Catalog."});
    if(giftMasters.length!==giftMasterProductIds.length)return res.status(400).json({error:"Ένα ή περισσότερα επιτρεπόμενα δώρα δεν είναι ενεργά στον Master Catalog."});
    if(stores.length!==storeIds.length)return res.status(400).json({error:"Ένα ή περισσότερα καταστήματα δεν είναι ενεργά."});
    const byCompany=new Map();for(const store of stores){const list=byCompany.get(store.companyId)||[];list.push(store);byCompany.set(store.companyId,list)}
    let createdPromotions=0,createdProducts=0,activatedMappings=0;
    await prisma.$transaction(async tx=>{
      for(const [companyId,targetStores] of byCompany){
        const allowedGiftProducts=[];for(const giftMaster of giftMasters){const ensuredGift=await ensureTenantProduct(tx,companyId,giftMaster,targetStores);if(ensuredGift.createdProduct)createdProducts++;activatedMappings+=ensuredGift.activatedMappings;allowedGiftProducts.push(ensuredGift.product)}
        for(const master of masters){
          const ensured=await ensureTenantProduct(tx,companyId,master,targetStores);if(ensured.createdProduct)createdProducts++;activatedMappings+=ensured.activatedMappings;
          const product=ensured.product,targetStoreIds=targetStores.map(s=>s.id).sort();
          for(const storeId of targetStoreIds)await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`platform-promo:${companyId}:${product.id}:${body.promotionType}:${storeId}`}))::text AS "lock"`;
          if(body.active){
            const overlaps=await tx.$queryRaw`SELECT DISTINCT pr."id",ps."storeId" FROM "PriceCatalogPromotion" pr JOIN "PriceCatalogPromotionStore" ps ON ps."promotionId"=pr."id" AND ps."companyId"=pr."companyId" WHERE pr."companyId"=${companyId} AND pr."productId"=${product.id} AND pr."promotionType"=${body.promotionType} AND pr."active"=true AND ps."storeId"=ANY(${targetStoreIds}::text[]) AND pr."validFrom"<=${validUntil||new Date("9999-12-31T23:59:59.999Z")} AND COALESCE(pr."validUntil",'infinity'::timestamptz)>=${validFrom}`;
            if(overlaps.length){const e=new Error(`Υπάρχει ήδη ενεργή ${body.promotionType==="LEAFLET"?"προσφορά":"ενέργεια δώρου"} για το «${product.name}» σε ${new Set(overlaps.map(x=>x.storeId)).size} επιλεγμένο/α κατάστημα/τα.`);e.status=409;throw e}
          }
          const originalPrice=Number(product.salePrice||0),offerPrice=body.promotionType==="LEAFLET"?(body.offerMode==="FIXED_PRICE"?Number(body.offerPrice):Math.max(0,Number((originalPrice*(1-body.discountPercent/100)).toFixed(4)))):null;
          const discount=body.promotionType==="LEAFLET"&&originalPrice>0?Number((((originalPrice-Number(offerPrice))/originalPrice)*100).toFixed(4)):0,promotionId=uid(),actor=req.user.fullName||req.user.email||"Platform Super Admin";
          await tx.$executeRaw`INSERT INTO "PriceCatalogPromotion" ("id","companyId","productId","promotionType","offerMode","originalPrice","offerPrice","discountPercent","discountAmount","saleQuantity","bonusQuantity","customerPoints","validFrom","validUntil","active","createdByUserId","createdByName") VALUES (${promotionId},${companyId},${product.id},${body.promotionType},${body.promotionType==="LEAFLET"?body.offerMode:"FIXED_PRICE"},${originalPrice},${offerPrice},${body.promotionType==="LEAFLET"&&body.offerMode==="DISCOUNT_PERCENT"?body.discountPercent:discount},${body.promotionType==="LEAFLET"&&body.offerMode==="DISCOUNT_AMOUNT"?body.discountAmount:0},${body.promotionType==="GIFT"?body.saleQuantity:1},${body.promotionType==="GIFT"?body.bonusQuantity:0},0,${validFrom},${validUntil},${body.active},${req.user.id},${actor})`;
          for(const store of targetStores)await tx.$executeRaw`INSERT INTO "PriceCatalogPromotionStore" ("promotionId","companyId","storeId") VALUES (${promotionId},${companyId},${store.id}) ON CONFLICT ("promotionId","storeId") DO NOTHING`;
          for(const giftProduct of allowedGiftProducts)await tx.$executeRaw`INSERT INTO "PriceCatalogPromotionGiftProduct" ("promotionId","companyId","productId") VALUES (${promotionId},${companyId},${giftProduct.id}) ON CONFLICT ("promotionId","productId") DO NOTHING`;
          createdPromotions++;
        }
      }
      await tx.$executeRaw`INSERT INTO "PlatformBulkPromotionAudit" ("id","actorId","promotionType","masterProductIdsJson","storeIdsJson","createdPromotions","createdProducts","activatedMappings") VALUES (${uid()},${req.user.id},${body.promotionType},${JSON.stringify(productIds)}::jsonb,${JSON.stringify(storeIds)}::jsonb,${createdPromotions},${createdProducts},${activatedMappings})`;
    });
    res.status(201).json({ok:true,createdPromotions,products:masters.length,stores:stores.length,createdProducts,activatedMappings});
  }catch(error){if(error?.name==="ZodError")return res.status(400).json({error:"Ελέγξτε τα στοιχεία της προσφοράς/δώρου.",details:error.issues});next(error)}
});

export default router;
