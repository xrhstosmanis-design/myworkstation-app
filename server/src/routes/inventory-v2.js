import {assertSingleBarcode} from '../lib/product-barcode-codes.js';
import {staffInventoryAction} from "../services/backoffice-staff-inventory-actions.js";
import {requireStaffGrant} from "../services/backoffice-staff-access.js";
import {inventoryStocktakeScopeAllowed,inventoryStoreScopeAllowed} from "../lib/inventory-stocktake-scope.js";
import {lockDraftInventoryStocktake} from "../lib/inventory-stocktake-draft.js";
import {finalizeInventoryStocktake} from "../lib/inventory-stocktake-finalize.js";
import {assertCustomerDemoRuntimeClosed} from "../customer-demo-runtime.js";
import {Router} from "express";
import {z} from "zod";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import {prisma} from "../prisma.js";

const router=Router(),publicRouter=Router();
const id=()=>crypto.randomUUID(),n=value=>Number(value||0),hash=value=>crypto.createHash("sha256").update(String(value)).digest("hex");
const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const finalizeGrantPrefix="finalize:";
const warehouseGrantEnabled=id=>/^(?:finalize:)?warehouse:/.test(id||"");
const warehouseEditGrantEnabled=id=>/^(?:finalize:)?warehouse:edit:/.test(id||"");
const owner=(req,res,next)=>roles.has(req.user?.role)||req.user?.isSuperAdmin||req.user?.staffAccess===true&&['inventory.create','inventory.finalize'].includes(req.staffGrant?.capability)?next():res.status(403).json({error:"Η διαχείριση Inventory 2.0 απαιτεί δικαίωμα ιδιοκτήτη ή διαχειριστή."});
const stocktakeAccess=async(req,stocktakeId)=>{const companyId=req.user.companyId,scoped=req.user.tokenType==="INVENTORY_COUNTER"?req.user.stocktakeId:null;if(scoped&&scoped!==stocktakeId)return null;const rows=await prisma.$queryRaw`SELECT st."id",st."companyId",st."storeId",st."name",st."status",st."scopeType",st."scopeJson",st."liveDuringTrading",st."recountPolicy",st."startedAt",st."finalizedAt",st."snapshotJson",s."name" AS "storeName" FROM "Stocktake" st JOIN "Store" s ON s."id"=st."storeId" WHERE st."id"=${stocktakeId} AND st."companyId"=${companyId} LIMIT 1`;return inventoryStocktakeScopeAllowed(req.user,rows[0])?rows[0]:null};

// These three personal writers retain EMPLOYEE identity and transaction-time
// authority. Ordinary Owner requests continue into the native handlers below.
for(const [method,path,capability] of [
  ['delete','/stocktakes/:stocktakeId/count/:lineId','inventory.clear'],
  ['post','/stocktakes/:stocktakeId/count/bulk-zero','inventory.bulk-zero'],
  ['delete','/stocktakes/:stocktakeId','inventory.delete']
])router[method](path,async(req,res,next)=>{
  if(req.user?.staffAccess!==true)return next();
  if(req.staffGrant?.capability!==capability)return res.status(403).json({error:'Δεν επιτρέπεται η ενέργεια.'});
  try{res.json(await staffInventoryAction(prisma,req,capability))}catch(error){next(error)}
});

router.get("/zones",owner,async(req,res,next)=>{try{const storeId=String(req.query.storeId||""),boundStoreId=req.user.storeId||"";const rows=await prisma.$queryRaw`SELECT "id","storeId","code","name","active","createdAt" FROM "InventoryZone" WHERE "companyId"=${req.user.companyId} AND (${storeId}='' OR "storeId"=${storeId}) AND (${boundStoreId}='' OR "storeId"=${boundStoreId}) ORDER BY "storeId","name"`;res.json(rows)}catch(e){next(e)}});
router.post("/zones",owner,async(req,res,next)=>{try{const b=z.object({storeId:z.string().min(1),code:z.string().trim().min(1).max(30).transform(v=>v.toUpperCase()),name:z.string().trim().min(1).max(100)}).parse(req.body||{});if(!inventoryStoreScopeAllowed(req.user,b.storeId))return res.status(404).json({error:"Δεν βρέθηκε το κατάστημα."});const store=await prisma.store.findFirst({where:{id:b.storeId,companyId:req.user.companyId,active:true},select:{id:true}});if(!store)return res.status(404).json({error:"Δεν βρέθηκε το κατάστημα."});const zoneId=id();await prisma.$executeRaw`INSERT INTO "InventoryZone" ("id","companyId","storeId","code","name","createdByUserId") VALUES (${zoneId},${req.user.companyId},${b.storeId},${b.code},${b.name},${req.user.id})`;res.status(201).json({id:zoneId,...b})}catch(e){if(e?.code==="P2010")e.status=409;next(e)}});

router.get("/stocktakes",owner,async(req,res,next)=>{try{const boundStoreId=req.user.storeId||"";const rows=await prisma.$queryRaw`SELECT st."id",st."storeId",st."name",st."status",st."scopeType",st."liveDuringTrading",st."startedAt",st."finalizedAt",st."snapshotJson",s."name" AS "storeName",COUNT(sl."id")::int AS "lineCount",COUNT(sl."id") FILTER (WHERE sl."countedQuantity" IS NOT NULL)::int AS "countedCount" FROM "Stocktake" st JOIN "Store" s ON s."id"=st."storeId" LEFT JOIN "StocktakeLine" sl ON sl."stocktakeId"=st."id" WHERE st."companyId"=${req.user.companyId} AND st."inventoryVersion"=2 AND (${boundStoreId}='' OR st."storeId"=${boundStoreId}) GROUP BY st."id",s."name" ORDER BY st."startedAt" DESC LIMIT 200`;res.json(rows)}catch(e){next(e)}});

router.delete("/stocktakes/:stocktakeId",owner,async(req,res,next)=>{try{const st=await stocktakeAccess(req,req.params.stocktakeId);if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});if(st.status!=="DRAFT")return res.status(409).json({error:"Η οριστικοποιημένη απογραφή προστατεύεται και δεν μπορεί να διαγραφεί."});await prisma.$executeRaw`DELETE FROM "Stocktake" WHERE "id"=${st.id} AND "companyId"=${req.user.companyId} AND "status"='DRAFT'`;res.json({ok:true})}catch(e){next(e)}});

router.post("/stocktakes",owner,async(req,res,next)=>{try{const b=z.object({clientEventId:z.string().uuid().optional(),storeId:z.string().min(1),name:z.string().trim().min(1).max(180),scopeType:z.enum(["FULL","PARTIAL_PRODUCTS","PARTIAL_CATEGORIES","FREE"]).default("FULL"),productIds:z.array(z.string()).max(5000).optional().default([]),categoryIds:z.array(z.string()).max(500).optional().default([]),liveDuringTrading:z.boolean().optional().default(false),recountPolicy:z.enum(["NONE","DIFFERENCES","ALL"]).default("DIFFERENCES"),zoneIds:z.array(z.string()).max(100).optional().default([])}).parse(req.body||{});if(req.user.staffAccess===true&&!b.clientEventId)return res.status(400).json({error:"Ανανέωσε τη φόρμα πριν δημιουργήσεις απογραφή."});if(b.scopeType==="PARTIAL_PRODUCTS"&&!b.productIds.length)return res.status(400).json({error:"Επίλεξε τουλάχιστον ένα προϊόν για τη μερική απογραφή."});if(b.scopeType==="PARTIAL_CATEGORIES"&&!b.categoryIds.length)return res.status(400).json({error:"Επίλεξε τουλάχιστον μία κατηγορία για τη μερική απογραφή."});if(!inventoryStoreScopeAllowed(req.user,b.storeId))return res.status(404).json({error:"Δεν βρέθηκε το κατάστημα."});const store=await prisma.store.findFirst({where:{id:b.storeId,companyId:req.user.companyId,active:true},select:{id:true}});if(!store)return res.status(404).json({error:"Δεν βρέθηκε το κατάστημα."});const stocktakeId=id(),fingerprint=hash(JSON.stringify(b)),scopeJson=JSON.stringify({productIds:b.productIds,categoryIds:b.categoryIds,...(b.clientEventId?{createClientEventId:b.clientEventId,createFingerprint:fingerprint}:{})});const result=await prisma.$transaction(async tx=>{
if(req.user.staffAccess===true)await requireStaffGrant(tx,req.user,b.storeId,'inventory.create');
if(b.clientEventId){
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${req.user.companyId+':'+b.storeId+':'+req.user.id+':'+b.clientEventId}))`;
 const replay=(await tx.$queryRaw`SELECT "id","scopeType","scopeJson","status" FROM "Stocktake" WHERE "companyId"=${req.user.companyId} AND "storeId"=${b.storeId} AND "createdByUserId"=${req.user.id} AND "scopeJson"->>'createClientEventId'=${b.clientEventId} LIMIT 1`)[0];
 if(replay){if(replay.scopeJson?.createFingerprint!==fingerprint)throw Object.assign(new Error('Η ίδια δημιουργία έχει διαφορετικά στοιχεία.'),{status:409});return {id:replay.id,scopeType:replay.scopeType,status:replay.status,replayed:true}}
}
await tx.$executeRaw`INSERT INTO "Stocktake" ("id","companyId","storeId","name","inventoryVersion","scopeType","scopeJson","liveDuringTrading","recountPolicy","createdByUserId") VALUES (${stocktakeId},${req.user.companyId},${b.storeId},${b.name},2,${b.scopeType},${scopeJson}::jsonb,${b.liveDuringTrading},${b.recountPolicy},${req.user.id})`;await tx.$executeRaw`INSERT INTO "StocktakeLine" ("id","stocktakeId","productId","expectedQuantity","unitCost","zoneId") SELECT gen_random_uuid()::text,${stocktakeId},snapshot."id",COALESCE(snapshot."currentStock",0),COALESCE(snapshot."costPrice",0),CASE WHEN cardinality(${b.zoneIds}::text[])>0 THEN (${b.zoneIds}::text[])[((snapshot."position"-1)%cardinality(${b.zoneIds}::text[])+1)::int] ELSE NULL END FROM (SELECT p."id",sp."currentStock",COALESCE(sp."costPriceOverride",p."costPrice") AS "costPrice",ROW_NUMBER() OVER (ORDER BY p."name",p."id") AS "position" FROM "StoreProduct" sp JOIN "Product" p ON p."id"=sp."productId" WHERE sp."storeId"=${b.storeId} AND sp."active"=true AND p."companyId"=${req.user.companyId} AND p."active"=true AND (${b.scopeType}='FULL' OR ${b.scopeType}='FREE' OR (${b.scopeType}='PARTIAL_PRODUCTS' AND p."id"=ANY(${b.productIds}::text[])) OR (${b.scopeType}='PARTIAL_CATEGORIES' AND COALESCE(sp."categoryIdOverride",p."categoryId")=ANY(${b.categoryIds}::text[])))) snapshot`;return {id:stocktakeId,scopeType:b.scopeType,status:"DRAFT"};});res.status(result.replayed?200:201).json(result)}catch(e){next(e)}});

// Explicit conversion keeps existing measurements and legacy finalization strict until chosen.
router.post("/stocktakes/:stocktakeId/free",owner,async(req,res,next)=>{try{
 const st=await stocktakeAccess(req,req.params.stocktakeId);
 if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});
 const b=z.object({confirmed:z.literal(true)}).parse(req.body||{});
 await prisma.$transaction(async tx=>{
  await lockDraftInventoryStocktake(tx,st);
  await tx.$executeRaw`INSERT INTO "StocktakeLine" ("id","stocktakeId","productId","expectedQuantity","unitCost") SELECT gen_random_uuid()::text,${st.id},p."id",COALESCE(sp."currentStock",0),COALESCE(sp."costPriceOverride",p."costPrice",0) FROM "StoreProduct" sp JOIN "Product" p ON p."id"=sp."productId" WHERE sp."storeId"=${st.storeId} AND sp."active"=true AND p."companyId"=${st.companyId} AND p."active"=true ON CONFLICT ("stocktakeId","productId") DO NOTHING`;
  await tx.$executeRaw`UPDATE "Stocktake" SET "scopeType"='FREE',"scopeJson"=COALESCE("scopeJson",'{}'::jsonb)||jsonb_build_object('freeConfirmedBy',${req.user.id}::text),"updatedAt"=NOW() WHERE "id"=${st.id}`;
 });res.json({ok:true,scopeType:"FREE"});
}catch(e){next(e)}});

router.get("/stocktakes/:stocktakeId/lines/:lineId/current-stock",async(req,res,next)=>{
 try{
  const st=await stocktakeAccess(req,req.params.stocktakeId);
  if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});
  const zoneId=req.user.tokenType==="INVENTORY_COUNTER"?req.user.zoneId||null:null;
  const [line]=await prisma.$queryRaw`SELECT sp."currentStock" FROM "StocktakeLine" sl
   LEFT JOIN "StoreProduct" sp ON sp."productId"=sl."productId" AND sp."storeId"=${st.storeId}
   WHERE sl."stocktakeId"=${st.id} AND sl."id"=${req.params.lineId}
   AND (${zoneId}::text IS NULL OR sl."zoneId"=${zoneId})`;
  if(!line)return res.status(404).json({error:"Δεν βρέθηκε το είδος στην απογραφή."});
  res.set("Cache-Control","no-store").json({currentStock:line.currentStock==null?null:n(line.currentStock)});
 }catch(e){next(e)}
});
router.patch("/stocktakes/:stocktakeId/warehouse/:productId",async(req,res,next)=>{
 try{
  const user=req.user;
  const st=await stocktakeAccess(req,req.params.stocktakeId);
  if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});
  if(user.tokenType!=="INVENTORY_COUNTER"||user.zoneId||user.companyId!==st.companyId||user.storeId!==st.storeId||user.stocktakeId!==st.id||!user.permissions?.includes("INVENTORY_WAREHOUSE_EDIT")||!warehouseEditGrantEnabled(user.grantId))
    return res.status(403).json({error:"Ο σύνδεσμος δεν επιτρέπει επεξεργασία αποθήκης."});
  const price=z.number().finite().min(0).max(99999999.9999);
  const key=z.string().trim().min(1).max(120);
  const values=z.object({salePrice:price,costPrice:price,vatDepartmentId:key,categoryId:key,subcategoryId:key.nullable()}).strict().parse(req.body);
  const productId=req.params.productId;
  await prisma.$transaction(async tx=>{
   const [grant]=await tx.$queryRaw`SELECT "id" FROM "InventoryAccessGrant" WHERE "id"=${user.grantId}
    AND "stocktakeId"=${st.id} AND "zoneId" IS NULL AND "revokedAt" IS NULL AND "expiresAt">NOW() FOR UPDATE`;
   if(!grant)throw Object.assign(new Error("Η πρόσβαση αποθήκης δεν είναι ενεργή."),{status:403});
   await lockDraftInventoryStocktake(tx,st);
   const [options]=await tx.$queryRaw`SELECT
    EXISTS(SELECT 1 FROM "ProductCategory" WHERE "id"=${values.categoryId} AND "companyId"=${st.companyId} AND "active") AS category,
    EXISTS(SELECT 1 FROM "ManagementVatDepartment" WHERE "id"=${values.vatDepartmentId} AND "companyId"=${st.companyId} AND "active") AS vat,
    (${values.subcategoryId}::text IS NULL OR EXISTS(SELECT 1 FROM "ProductSubcategory" WHERE "id"=${values.subcategoryId}
     AND "categoryId"=${values.categoryId} AND "companyId"=${st.companyId} AND "active")) AS subcategory`;
   if(!options.category||!options.vat||!options.subcategory)throw Object.assign(new Error("Μη έγκυρη κατηγορία, υποκατηγορία ή τμήμα ΦΠΑ."),{status:400});
   const [before]=await tx.$queryRaw`SELECT COALESCE(sp."salePrice",p."salePrice") AS "salePrice",
    COALESCE(sp."costPriceOverride",p."costPrice") AS "costPrice",COALESCE(sp."vatDepartmentIdOverride",p."vatDepartmentId") AS "vatDepartmentId",
    COALESCE(sp."categoryIdOverride",p."categoryId") AS "categoryId",
    CASE WHEN sp."categoryIdOverride" IS NULL THEN p."subcategoryId" ELSE sp."subcategoryIdOverride" END AS "subcategoryId"
    FROM "StoreProduct" sp JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=${st.companyId}
    WHERE sp."storeId"=${st.storeId} AND sp."productId"=${productId} AND sp."active" AND p."active" FOR UPDATE OF sp`;
   if(!before)throw Object.assign(new Error("Το είδος δεν είναι ενεργό σε αυτό το κατάστημα."),{status:404});
   await tx.$executeRaw`UPDATE "StoreProduct" SET "salePrice"=${values.salePrice},"costPriceOverride"=${values.costPrice},
    "vatDepartmentIdOverride"=${values.vatDepartmentId},"categoryIdOverride"=${values.categoryId},
    "subcategoryIdOverride"=${values.subcategoryId},"updatedAt"=NOW()
    WHERE "storeId"=${st.storeId} AND "productId"=${productId}`;
   await tx.$executeRaw`INSERT INTO "InventoryWarehouseEditAudit" ("id","storeId","productId","stocktakeId","grantId","before","after")
    VALUES (${id()},${st.storeId},${productId},${st.id},${grant.id},${JSON.stringify(before)}::jsonb,${JSON.stringify(values)}::jsonb)`;
  });
  res.json({ok:true});
 }catch(e){next(e)}
});
router.get("/stocktakes/:stocktakeId/warehouse",async(req,res,next)=>{
 try{
  const user=req.user;
  const st=await stocktakeAccess(req,req.params.stocktakeId);
  if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});
  if(st.status!=="DRAFT"||user.tokenType!=="INVENTORY_COUNTER"||user.zoneId||!user.permissions?.includes("INVENTORY_WAREHOUSE_VIEW")||!warehouseGrantEnabled(user.grantId)||user.storeId!==st.storeId||user.stocktakeId!==st.id)
    return res.status(403).json({error:"Ο σύνδεσμος δεν επιτρέπει προβολή αποθήκης."});
  const {q,page}=z.object({q:z.string().trim().max(120).default(""),page:z.coerce.number().int().min(1).max(10000).default(1)}).parse(req.query);
  const like="%"+q+"%";
  const rows=await prisma.$queryRaw`SELECT p."id",p."name",p."sku",sp."currentStock",COALESCE(sp."salePrice",p."salePrice") AS "salePrice",
   COALESCE(sp."costPriceOverride",p."costPrice") AS "costPrice",
   COALESCE(sp."vatDepartmentIdOverride",p."vatDepartmentId") AS "vatDepartmentId",
   COALESCE(sp."categoryIdOverride",p."categoryId") AS "categoryId",
   CASE WHEN sp."categoryIdOverride" IS NULL THEN p."subcategoryId" ELSE sp."subcategoryIdOverride" END AS "subcategoryId"
   FROM "InventoryAccessGrant" g JOIN "Stocktake" st ON st."id"=g."stocktakeId"
   JOIN "StoreProduct" sp ON sp."storeId"=st."storeId" JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=st."companyId"
   WHERE g."id"=${user.grantId} AND st."id"=${st.id} AND st."status"='DRAFT' AND st."storeId"=${st.storeId}
   AND g."zoneId" IS NULL AND g."revokedAt" IS NULL AND g."expiresAt">NOW()
   AND sp."active" AND p."active" AND (${q}='' OR p."name" ILIKE ${like} OR p."sku" ILIKE ${like}
     OR EXISTS(SELECT 1 FROM "ProductBarcode" b WHERE b."productId"=p."id" AND b."barcode" ILIKE ${like}))
   ORDER BY p."name",p."id" LIMIT 51 OFFSET ${(page-1)*50}`;
  const canEdit=rows.length>0&&warehouseEditGrantEnabled(user.grantId)&&user.permissions?.includes("INVENTORY_WAREHOUSE_EDIT");
  const [categories,subcategories,vats]=canEdit?await Promise.all([
   prisma.$queryRaw`SELECT "id","name" FROM "ProductCategory" WHERE "companyId"=${st.companyId} AND "active" ORDER BY "name"`,
   prisma.$queryRaw`SELECT "id","categoryId","name" FROM "ProductSubcategory" WHERE "companyId"=${st.companyId} AND "active" ORDER BY "name"`,
   prisma.$queryRaw`SELECT "id","description" AS "name" FROM "ManagementVatDepartment" WHERE "companyId"=${st.companyId} AND "active" ORDER BY "description"`
  ]):[];
  res.set("Cache-Control","no-store").json({rows:rows.slice(0,50).map(({id,name,sku,currentStock,salePrice,costPrice,vatDepartmentId,categoryId,subcategoryId})=>({
   id,name,sku,currentStock:n(currentStock),salePrice:salePrice==null?null:n(salePrice),
   ...(canEdit?{costPrice:costPrice==null?null:n(costPrice),vatDepartmentId,categoryId,subcategoryId}:{})
  })),hasMore:rows.length>50,...(canEdit?{editOptions:{categories,subcategories,vats}}:{})});
 }catch(e){next(e)}
});
router.get("/stocktakes/:stocktakeId",async(req,res,next)=>{try{const st=await stocktakeAccess(req,req.params.stocktakeId);if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});const zoneId=req.user.tokenType==="INVENTORY_COUNTER"?req.user.zoneId||null:String(req.query.zoneId||"")||null;const [lines,participants,events,adjustments]=await Promise.all([prisma.$queryRaw`SELECT sl."id",sl."productId",sl."zoneId",z."name" AS "zoneName",p."name",p."sku",pb."barcode",COALESCE((SELECT json_agg(allpb."barcode" ORDER BY allpb."createdAt") FROM "ProductBarcode" allpb WHERE allpb."productId"=p."id"),'[]') AS "barcodes",c."name" AS "categoryName",sp."currentStock" AS "currentStock",COALESCE(sp."salePrice",p."salePrice",0) AS "salePrice",sl."expectedQuantity",sl."countedQuantity",sl."unitCost",sl."countVersion",sl."recountRequired",sl."countedAt",COALESCE(u."fullName",'—') AS "countedBy" FROM "StocktakeLine" sl JOIN "Product" p ON p."id"=sl."productId" LEFT JOIN "StoreProduct" sp ON sp."storeId"=${st.storeId} AND sp."productId"=p."id" LEFT JOIN "ProductCategory" c ON c."id"=COALESCE(sp."categoryIdOverride",p."categoryId") LEFT JOIN "InventoryZone" z ON z."id"=sl."zoneId" LEFT JOIN "User" u ON u."id"=sl."countedByUserId" LEFT JOIN LATERAL (SELECT "barcode" FROM "ProductBarcode" WHERE "productId"=p."id" ORDER BY "createdAt" LIMIT 1) pb ON true WHERE sl."stocktakeId"=${st.id} AND (${zoneId}::text IS NULL OR sl."zoneId"=${zoneId}) ORDER BY z."name",p."name"`,prisma.$queryRaw`SELECT "id","zoneId","displayName","role","active","createdAt" FROM "InventoryParticipant" WHERE "stocktakeId"=${st.id} ORDER BY "createdAt"`,prisma.$queryRaw`SELECT "id","lineId","zoneId","eventType","previousQuantity","countedQuantity","expectedQuantity","actorName","deviceId","source","createdAt" FROM "InventoryCountEvent" WHERE "stocktakeId"=${st.id} ORDER BY "createdAt" DESC LIMIT 300`,prisma.$queryRaw`SELECT a."id",a."lineId",a."movementId",a."quantity",a."expectedBefore",a."expectedAfter",a."movementType",a."createdAt",p."name" AS "productName" FROM "StocktakeMovementAdjustment" a JOIN "StocktakeLine" sl ON sl."id"=a."lineId" JOIN "Product" p ON p."id"=sl."productId" WHERE a."stocktakeId"=${st.id} ORDER BY a."createdAt" DESC LIMIT 300`]);res.json({...st,canEditWarehouse:req.user.tokenType==="INVENTORY_COUNTER"&&warehouseEditGrantEnabled(req.user.grantId)&&req.user.permissions?.includes("INVENTORY_WAREHOUSE_EDIT")===true,canViewWarehouse:req.user.tokenType==="INVENTORY_COUNTER"&&req.user.permissions?.includes("INVENTORY_WAREHOUSE_VIEW")===true,canFinalize:req.user.tokenType==="INVENTORY_COUNTER"&&req.user.permissions?.includes("INVENTORY_FINALIZE")===true,lines:(st.scopeType==="FREE"&&st.status==="FINALIZED"?lines.filter(line=>line.countedQuantity!==null):lines).map(x=>({...x,currentStock:x.currentStock==null?null:n(x.currentStock),expectedQuantity:n(x.expectedQuantity),countedQuantity:x.countedQuantity===null?null:n(x.countedQuantity),unitCost:n(x.unitCost),salePrice:n(x.salePrice),countVersion:n(x.countVersion),recountRequired:Boolean(x.recountRequired)})),participants,events:events.map(x=>({...x,previousQuantity:x.previousQuantity===null?null:n(x.previousQuantity),countedQuantity:n(x.countedQuantity),expectedQuantity:n(x.expectedQuantity)})),movementAdjustments:adjustments.map(x=>({...x,quantity:n(x.quantity),expectedBefore:n(x.expectedBefore),expectedAfter:n(x.expectedAfter)}))})}catch(e){next(e)}});

router.get("/stocktakes/:stocktakeId/product-search",async(req,res,next)=>{try{const st=await stocktakeAccess(req,req.params.stocktakeId);if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});if(st.status!=="DRAFT")return res.status(409).json({error:"Η απογραφή δεν είναι ανοικτή."});const q=String(req.query.q||"").trim();if(q.length<2)return res.json([]);const like=`%${q}%`;const rows=await prisma.$queryRaw`SELECT p."id",p."name",p."sku",COALESCE(sp."salePrice",p."salePrice",0) AS "salePrice",COALESCE(sp."currentStock",0) AS "currentStock" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${st.storeId} WHERE p."companyId"=${st.companyId} AND p."active"=true AND sp."active"=true AND (p."name" ILIKE ${like} OR p."sku" ILIKE ${like} OR EXISTS(SELECT 1 FROM "ProductBarcode" pb WHERE pb."productId"=p."id" AND pb."barcode" ILIKE ${like})) ORDER BY p."name" LIMIT 30`;res.json(rows.map(row=>({...row,salePrice:n(row.salePrice),currentStock:n(row.currentStock)})))}catch(e){next(e)}});

router.post("/stocktakes/:stocktakeId/attach-barcode",async(req,res,next)=>{try{const st=await stocktakeAccess(req,req.params.stocktakeId);if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});if(st.status!=="DRAFT")return res.status(409).json({error:"Η απογραφή δεν είναι ανοικτή."});const b=z.object({productId:z.string().min(1),barcode:z.string().trim().min(3).max(80)}).parse(req.body||{});assertSingleBarcode(b.barcode);const product=await prisma.$queryRaw`SELECT p."id",COALESCE(sp."costPriceOverride",p."costPrice") AS "costPrice",COALESCE(sp."currentStock",0) AS "currentStock" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${st.storeId} WHERE p."id"=${b.productId} AND p."companyId"=${st.companyId} AND p."active"=true AND sp."active"=true LIMIT 1`;if(!product[0])return res.status(404).json({error:"Το προϊόν δεν είναι ενεργό σε αυτό το κατάστημα."});const owner=await prisma.$queryRaw`SELECT pb."productId",p."name" FROM "ProductBarcode" pb JOIN "Product" p ON p."id"=pb."productId" WHERE pb."barcode"=${b.barcode} ORDER BY (pb."productId"=${b.productId}) DESC, pb."productId" LIMIT 1`;if(owner[0]&&owner[0].productId!==b.productId)return res.status(409).json({error:`Το barcode ανήκει ήδη στο «${owner[0].name}».`});await prisma.$transaction(async tx=>{await lockDraftInventoryStocktake(tx,st);if(!owner[0])await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier","createdAt","updatedAt") VALUES (${id()},${b.productId},${b.barcode},1,NOW(),NOW())`;await tx.$executeRaw`INSERT INTO "StocktakeLine" ("id","stocktakeId","productId","expectedQuantity","unitCost","zoneId") VALUES (${id()},${st.id},${b.productId},${n(product[0].currentStock)},${n(product[0].costPrice)},${req.user.tokenType==="INVENTORY_COUNTER"?req.user.zoneId||null:null}) ON CONFLICT ("stocktakeId","productId") DO NOTHING`});res.status(201).json({ok:true,productId:b.productId})}catch(e){next(e)}});

router.post("/stocktakes/:stocktakeId/count",async(req,res,next)=>{try{const st=await stocktakeAccess(req,req.params.stocktakeId);if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});if(st.status!=="DRAFT")return res.status(409).json({error:"Η απογραφή δεν είναι ανοικτή."});const b=z.object({lineId:z.string(),quantity:z.coerce.number().min(0),expectedVersion:z.coerce.number().int().min(0),clientEventId:z.string().trim().min(1).max(100),deviceId:z.string().trim().max(120).optional().nullable(),source:z.enum(["BACKOFFICE","PWA","SCANNER","QR_PIN"]).default("BACKOFFICE")}).parse(req.body||{});const actor=req.user.fullName||req.user.displayName||"Καταμετρητής",actorId=req.user.id||req.user.grantId||null,zoneScope=req.user.tokenType==="INVENTORY_COUNTER"?req.user.zoneId||null:null;const result=await prisma.$transaction(async tx=>{if(req.user.staffAccess===true)await requireStaffGrant(tx,req.user,st.storeId,"inventory.count");await lockDraftInventoryStocktake(tx,st);const duplicate=await tx.$queryRaw`SELECT "id" FROM "InventoryCountEvent" WHERE "stocktakeId"=${st.id} AND "clientEventId"=${b.clientEventId} LIMIT 1`;if(duplicate[0])return {replayed:true};const rows=await tx.$queryRaw`SELECT "id","zoneId","expectedQuantity","countedQuantity","countVersion","recountRequired" FROM "StocktakeLine" WHERE "id"=${b.lineId} AND "stocktakeId"=${st.id} LIMIT 1 FOR UPDATE`;const line=rows[0];if(!line||zoneScope&&line.zoneId!==zoneScope)throw Object.assign(new Error("Η γραμμή δεν ανήκει στην επιτρεπόμενη ζώνη."),{status:403});if(n(line.countVersion)!==b.expectedVersion)throw Object.assign(new Error("Η γραμμή ενημερώθηκε από άλλο χρήστη. Ανανέωσε πριν ξαναγράψεις."),{status:409});const previous=line.countedQuantity===null?null:n(line.countedQuantity),expected=n(line.expectedQuantity),eventType=previous===null?"COUNT":"RECOUNT",recountRequired=st.recountPolicy==="ALL"?eventType==="COUNT":st.recountPolicy==="DIFFERENCES"?eventType==="COUNT"&&Math.abs(b.quantity-expected)>0.0001:false;await tx.$executeRaw`UPDATE "StocktakeLine" SET "countedQuantity"=${b.quantity},"countedByUserId"=${req.user.tokenType==="INVENTORY_COUNTER"?null:req.user.id||null},"countedAt"=NOW(),"countVersion"="countVersion"+1,"recountRequired"=${recountRequired},"countSource"=${b.source},"updatedAt"=NOW() WHERE "id"=${line.id}`;await tx.$executeRaw`INSERT INTO "InventoryCountEvent" ("id","companyId","storeId","stocktakeId","lineId","zoneId","eventType","previousQuantity","countedQuantity","expectedQuantity","actorId","actorName","deviceId","source","clientEventId") VALUES (${id()},${st.companyId},${st.storeId},${st.id},${line.id},${line.zoneId},${eventType},${previous},${b.quantity},${expected},${actorId},${actor},${b.deviceId||null},${b.source},${b.clientEventId})`;return {ok:true,countVersion:b.expectedVersion+1,recountRequired}});res.json(result)}catch(e){next(e)}});

router.post("/stocktakes/:stocktakeId/count/bulk-zero",owner,async(req,res,next)=>{try{const st=await stocktakeAccess(req,req.params.stocktakeId);if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});if(st.status!=="DRAFT")return res.status(409).json({error:"Η απογραφή δεν είναι ανοικτή."});const b=z.object({lines:z.array(z.object({lineId:z.string().min(1),expectedVersion:z.coerce.number().int().min(0)})).min(1).max(5000),clientBatchId:z.string().uuid()}).parse(req.body||{}),lineIds=b.lines.map(x=>x.lineId);if(new Set(lineIds).size!==lineIds.length)return res.status(400).json({error:"Η ίδια γραμμή επιλέχθηκε περισσότερες από μία φορές."});const versions=new Map(b.lines.map(x=>[x.lineId,x.expectedVersion])),actor=req.user.fullName||req.user.displayName||"Διαχειριστής",actorId=req.user.id||null;const result=await prisma.$transaction(async tx=>{await lockDraftInventoryStocktake(tx,st);const replayPattern=`${b.clientBatchId}:%`,replayed=await tx.$queryRaw`SELECT COUNT(*)::int AS "count" FROM "InventoryCountEvent" WHERE "stocktakeId"=${st.id} AND "clientEventId" LIKE ${replayPattern}`;if(n(replayed[0]?.count)===lineIds.length)return {replayed:true,updated:lineIds.length};if(n(replayed[0]?.count)>0)throw Object.assign(new Error("Η ομαδική καταμέτρηση έχει αποθηκευτεί μερικώς. Ανανέωσε πριν συνεχίσεις."),{status:409});const rows=await tx.$queryRaw`SELECT "id","zoneId","expectedQuantity","countedQuantity","countVersion" FROM "StocktakeLine" WHERE "stocktakeId"=${st.id} AND "id"=ANY(${lineIds}::text[]) ORDER BY "id" FOR UPDATE`;if(rows.length!==lineIds.length)throw Object.assign(new Error("Μία ή περισσότερες επιλεγμένες γραμμές δεν ανήκουν στην απογραφή."),{status:400});for(const line of rows){if(n(line.countVersion)!==versions.get(line.id))throw Object.assign(new Error("Μία επιλεγμένη γραμμή ενημερώθηκε από άλλο χρήστη. Ανανέωσε πριν ξαναδοκιμάσεις."),{status:409});const previous=line.countedQuantity===null?null:n(line.countedQuantity),expected=n(line.expectedQuantity),eventType=previous===null?"COUNT":"RECOUNT",recountRequired=st.recountPolicy==="ALL"?eventType==="COUNT":st.recountPolicy==="DIFFERENCES"?eventType==="COUNT"&&Math.abs(expected)>0.0001:false,clientEventId=`${b.clientBatchId}:${line.id}`;await tx.$executeRaw`UPDATE "StocktakeLine" SET "countedQuantity"=0,"countedByUserId"=${req.user.id||null},"countedAt"=NOW(),"countVersion"="countVersion"+1,"recountRequired"=${recountRequired},"countSource"='BACKOFFICE',"updatedAt"=NOW() WHERE "id"=${line.id}`;await tx.$executeRaw`INSERT INTO "InventoryCountEvent" ("id","companyId","storeId","stocktakeId","lineId","zoneId","eventType","previousQuantity","countedQuantity","expectedQuantity","actorId","actorName","source","clientEventId") VALUES (${id()},${st.companyId},${st.storeId},${st.id},${line.id},${line.zoneId},${eventType},${previous},0,${expected},${actorId},${actor},'BACKOFFICE',${clientEventId})`;}return {ok:true,updated:rows.length};});res.json(result)}catch(e){next(e)}});

router.post("/stocktakes/:stocktakeId/lines",(req,res,next)=>req.user?.staffAccess===true?next():owner(req,res,next),async(req,res,next)=>{
  try{
    const st=await stocktakeAccess(req,req.params.stocktakeId);
    if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});
    if(st.status!=="DRAFT")return res.status(409).json({error:"Η απογραφή δεν είναι ανοικτή."});
    const b=z.object({productId:z.string().min(1)}).parse(req.body||{});
    const result=await prisma.$transaction(async tx=>{
      // The personal handler needs BOTH grants, checked against live session,
      // company, store, license, module and lifecycle inside this transaction.
      if(req.user.staffAccess===true){
        await requireStaffGrant(tx,req.user,st.storeId,"inventory.count");
        await requireStaffGrant(tx,req.user,st.storeId,"products.create");
      }
      await lockDraftInventoryStocktake(tx,st);
      const rows=await tx.$queryRaw`SELECT p."id",COALESCE(sp."costPriceOverride",p."costPrice") AS "costPrice",COALESCE(sp."currentStock",0) AS "currentStock" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${st.storeId} WHERE p."id"=${b.productId} AND p."companyId"=${st.companyId} AND p."active"=true AND sp."active"=true LIMIT 1`;
      const product=rows[0];
      if(!product)throw Object.assign(new Error("Το είδος δεν είναι ενεργό στο επιλεγμένο κατάστημα."),{status:404});
      const lineId=id();
      const inserted=await tx.$queryRaw`INSERT INTO "StocktakeLine" ("id","stocktakeId","productId","expectedQuantity","unitCost") VALUES (${lineId},${st.id},${product.id},${n(product.currentStock)},${n(product.costPrice)}) ON CONFLICT ("stocktakeId","productId") DO NOTHING RETURNING "id"`;
      if(inserted[0])return {ok:true,lineId:inserted[0].id,existing:false};
      const existing=await tx.$queryRaw`SELECT "id" FROM "StocktakeLine" WHERE "stocktakeId"=${st.id} AND "productId"=${product.id} LIMIT 1`;
      if(!existing[0])throw Object.assign(new Error("Δεν επιβεβαιώθηκε η γραμμή απογραφής."),{status:409});
      return {ok:true,lineId:existing[0].id,existing:true};
    });
    res.status(result.existing?200:201).json(result);
  }catch(e){next(e)}
});

router.delete("/stocktakes/:stocktakeId/count/:lineId",owner,async(req,res,next)=>{try{const st=await stocktakeAccess(req,req.params.stocktakeId);if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});if(st.status!=="DRAFT")return res.status(409).json({error:"Η απογραφή δεν είναι ανοικτή."});const b=z.object({expectedVersion:z.coerce.number().int().min(0),clientEventId:z.string().trim().min(1).max(100)}).parse(req.body||{});await prisma.$transaction(async tx=>{await lockDraftInventoryStocktake(tx,st);const rows=await tx.$queryRaw`SELECT "id","zoneId","expectedQuantity","countedQuantity","countVersion" FROM "StocktakeLine" WHERE "id"=${req.params.lineId} AND "stocktakeId"=${st.id} LIMIT 1 FOR UPDATE`;const line=rows[0];if(!line)return; if(n(line.countVersion)!==b.expectedVersion)throw Object.assign(new Error("Η γραμμή ενημερώθηκε από άλλο χρήστη. Ανανέωσε και ξαναδοκίμασε."),{status:409});await tx.$executeRaw`UPDATE "StocktakeLine" SET "countedQuantity"=NULL,"countedByUserId"=NULL,"countedAt"=NULL,"countVersion"="countVersion"+1,"recountRequired"=false,"countSource"=NULL,"updatedAt"=NOW() WHERE "id"=${line.id}`;await tx.$executeRaw`INSERT INTO "InventoryCountEvent" ("id","companyId","storeId","stocktakeId","lineId","zoneId","eventType","previousQuantity","countedQuantity","expectedQuantity","actorId","actorName","source","clientEventId") VALUES (${id()},${st.companyId},${st.storeId},${st.id},${line.id},${line.zoneId},'CLEAR',${line.countedQuantity},0,${line.expectedQuantity},${req.user.id},${req.user.fullName||'Διαχειριστής'},'BACKOFFICE',${b.clientEventId})`});res.json({ok:true})}catch(e){next(e)}});

router.post("/stocktakes/:stocktakeId/access-grants",owner,async(req,res,next)=>{try{const st=await stocktakeAccess(req,req.params.stocktakeId);if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});const b=z.object({zoneId:z.string().optional().nullable(),displayName:z.string().trim().min(1).max(100),expiresMinutes:z.coerce.number().int().min(5).max(1440).default(240),maxUses:z.coerce.number().int().min(1).max(20).default(1),allowFinalize:z.boolean().default(false),allowWarehouse:z.boolean().default(false),allowWarehouseEdit:z.boolean().default(false)}).parse(req.body||{}),rawToken=crypto.randomBytes(24).toString("base64url"),pin=String(crypto.randomInt(0,1000000)).padStart(6,"0"),grantId=(b.allowFinalize?finalizeGrantPrefix:"")+(b.allowWarehouse?"warehouse:":"")+(b.allowWarehouseEdit?"edit:":"")+id(),expiresAt=new Date(Date.now()+b.expiresMinutes*60000);if(b.allowWarehouseEdit&&!b.allowWarehouse)return res.status(400).json({error:"Η επεξεργασία απαιτεί και άδεια προβολής αποθήκης."});if(b.allowWarehouse&&(b.zoneId||st.status!=="DRAFT"||req.user.staffAccess===true))return res.status(403).json({error:"Η προβολή αποθήκης απαιτεί σύνδεσμο ιδιοκτήτη για όλες τις ζώνες."});if(b.allowFinalize&&(b.zoneId||st.status!=="DRAFT"||req.user.staffAccess===true))return res.status(403).json({error:"Η οριστικοποίηση απαιτεί σύνδεσμο ιδιοκτήτη για όλες τις ζώνες ανοικτής απογραφής."});await prisma.$executeRaw`INSERT INTO "InventoryAccessGrant" ("id","stocktakeId","zoneId","tokenHash","pinHash","displayName","expiresAt","maxUses","createdByUserId") VALUES (${grantId},${st.id},${b.zoneId||null},${hash(rawToken)},${hash(pin)},${b.displayName},${expiresAt},${b.maxUses},${req.user.id})`;res.status(201).json({id:grantId,pin,expiresAt,accessUrl:`/inventory/${encodeURIComponent(st.id)}?grant=${encodeURIComponent(rawToken)}`})}catch(e){next(e)}});

router.post("/stocktakes/:stocktakeId/finalize",(req,res,next)=>req.user?.tokenType==="INVENTORY_COUNTER"?next():owner(req,res,next),async(req,res,next)=>{try{const st=await stocktakeAccess(req,req.params.stocktakeId);if(!st)return res.status(404).json({error:"Δεν βρέθηκε η απογραφή."});const b=z.object({reason:z.string().trim().min(3).max(300)}).parse(req.body||{});await prisma.$transaction(async tx=>{if(req.user.staffAccess===true)await requireStaffGrant(tx,req.user,st.storeId,'inventory.finalize');const user=req.user;if(user.tokenType==="INVENTORY_COUNTER"){if(user.stocktakeId!==st.id||user.storeId!==st.storeId||user.companyId!==st.companyId||user.zoneId||!user.permissions?.includes("INVENTORY_FINALIZE")||!user.grantId?.startsWith(finalizeGrantPrefix))throw Object.assign(new Error("Ο σύνδεσμος δεν έχει δικαίωμα οριστικοποίησης."),{status:403});const grants=await tx.$queryRaw`SELECT "id","displayName" FROM "InventoryAccessGrant" WHERE "id"=${user.grantId} AND "stocktakeId"=${st.id} AND "zoneId" IS NULL AND "revokedAt" IS NULL AND "expiresAt">NOW() FOR UPDATE`;if(!grants.length)throw Object.assign(new Error("Η πρόσβαση οριστικοποίησης δεν είναι ενεργή."),{status:403});await finalizeInventoryStocktake(tx,st,null,b.reason,{grantId:grants[0].id,displayName:grants[0].displayName});}else await finalizeInventoryStocktake(tx,st,user.id,b.reason)});res.json({ok:true,scopeType:st.scopeType})}catch(e){next(e)}});

publicRouter.post("/redeem",async(req,res,next)=>{try{const b=z.object({stocktakeId:z.string(),grantToken:z.string().min(20),pin:z.string().regex(/^\d{6}$/)}).parse(req.body||{}),tokenHash=hash(b.grantToken),pinHash=hash(b.pin);const rows=await prisma.$queryRaw`SELECT g."id",g."stocktakeId",g."zoneId",g."displayName",g."expiresAt",g."maxUses",g."usedCount",g."revokedAt",st."companyId",st."storeId",st."status" FROM "InventoryAccessGrant" g JOIN "Stocktake" st ON st."id"=g."stocktakeId" WHERE g."stocktakeId"=${b.stocktakeId} AND g."tokenHash"=${tokenHash} AND g."pinHash"=${pinHash} LIMIT 1`;const g=rows[0];assertCustomerDemoRuntimeClosed(g);if(!g||g.revokedAt||g.status!=="DRAFT"||new Date(g.expiresAt)<=new Date()||n(g.usedCount)>=n(g.maxUses))return res.status(403).json({error:"Η πρόσβαση QR/PIN δεν είναι ενεργή."});await prisma.$executeRaw`UPDATE "InventoryAccessGrant" SET "usedCount"="usedCount"+1 WHERE "id"=${g.id}`;const token=jwt.sign({tokenType:"INVENTORY_COUNTER",grantId:g.id,stocktakeId:g.stocktakeId,zoneId:g.zoneId,companyId:g.companyId,storeId:g.storeId,role:"EMPLOYEE",fullName:g.displayName,permissions:["INVENTORY_COUNT",...(g.id.startsWith(finalizeGrantPrefix)&&!g.zoneId?["INVENTORY_FINALIZE"]:[]),...(warehouseGrantEnabled(g.id)&&!g.zoneId?["INVENTORY_WAREHOUSE_VIEW"]:[]),...(warehouseEditGrantEnabled(g.id)&&!g.zoneId?["INVENTORY_WAREHOUSE_EDIT"]:[])]},process.env.JWT_SECRET,{expiresIn:"8h"});res.json({token,stocktakeId:g.stocktakeId,zoneId:g.zoneId,displayName:g.displayName,canFinalize:g.id.startsWith(finalizeGrantPrefix)&&!g.zoneId})}catch(e){next(e)}});

export {publicRouter as inventoryV2PublicRoutes};
export default router;
