import {isShelfLabelBarcode} from "../../../shared/shelf-label-barcode.mjs";
import {inventoryPurchaseUnitCostSql} from "../lib/inventory-purchase-unit-cost.js";
import {Prisma} from "@prisma/client";
import {productCardVatOptions} from '../lib/product-card-vat.js';
import {getStoreLabelSettings} from "../services/store-label-settings.js";
import {requireStaffGrant} from '../services/backoffice-staff-access.js';
import {Router} from "express";
import {prisma} from "../prisma.js";
import {z} from "zod";
import crypto from "crypto";
import XLSX from "xlsx";

export function createInventoryArchiveRouter({db=prisma,scope=null}={}){
const prisma=db;
const router=Router();
const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const n=value=>Number(value||0);

function requireAccess(req,res,next){
  if(scope?.kind==='POS_INVENTORY')return next();
  if(req.user?.staffAccess===true){
    const capability=req.staffGrant?.capability;
    if(req.method==='GET'&&req.path==='/duplicates'&&capability==='inventory.duplicates.read')return next();
    if(capability==='products.read'&&((req.method==='GET'&&req.path!=='/duplicates')||(req.method==='POST'&&req.path==='/export-xlsx')))return next();
    return res.sendStatus(403);
  }
  if(req.user?.tokenType==="STORE_OPERATOR"||!roles.has(req.user?.role))return res.status(403).json({error:"Το Αρχείο ειδών είναι διαθέσιμο μόνο σε Super Admin, Ιδιοκτήτη, Admin ή Manager."});
  next();
}
router.use(requireAccess);

router.post("/stock-transfer",async(req,res,next)=>{
  try{
    const body=z.object({sourceStoreId:z.string().min(1),destinationStoreId:z.string().min(1),productId:z.string().min(1),quantity:z.coerce.number().positive().max(1000000),reason:z.string().trim().min(3).max(300),idempotencyKey:z.string().min(8).max(160)}).parse(req.body||{});
    if(body.sourceStoreId===body.destinationStoreId)return res.status(400).json({error:"Το κατάστημα προορισμού πρέπει να είναι διαφορετικό."});
    const stores=await prisma.store.findMany({where:{companyId:req.user.companyId,id:{in:[body.sourceStoreId,body.destinationStoreId]},active:true},select:{id:true,name:true}});
    if(stores.length!==2)return res.status(404).json({error:"Η μεταφορά επιτρέπεται μόνο μεταξύ ενεργών καταστημάτων της ίδιας εταιρείας."});
    const [product]=await prisma.$queryRaw`SELECT "id","name","costPrice","salePrice" FROM "Product" WHERE "id"=${body.productId} AND "companyId"=${req.user.companyId} AND "active"=true LIMIT 1`;
    if(!product)return res.status(404).json({error:"Δεν βρέθηκε ενεργό προϊόν της εταιρείας."});
    const transferId=`inventory-transfer:${body.idempotencyKey}`;
    const result=await prisma.$transaction(async tx=>{
      const duplicate=await tx.$queryRaw`SELECT "id" FROM "StockMovement" WHERE "sourceType"='INVENTORY_TRANSFER' AND "sourceId"=${transferId} LIMIT 1`;
      if(duplicate[0])return {duplicate:true};
      const sourceRows=await tx.$queryRaw`SELECT "currentStock" FROM "StoreProduct" WHERE "storeId"=${body.sourceStoreId} AND "productId"=${body.productId} FOR UPDATE`;
      const sourceStock=n(sourceRows[0]?.currentStock);
      if(!sourceRows[0]||sourceStock<body.quantity)throw Object.assign(new Error(`Μη επαρκές απόθεμα. Διαθέσιμο: ${sourceStock}.`),{statusCode:409});
      const updated=await tx.$queryRaw`UPDATE "StoreProduct" SET "currentStock"="currentStock"-${body.quantity},"updatedAt"=CURRENT_TIMESTAMP WHERE "storeId"=${body.sourceStoreId} AND "productId"=${body.productId} AND "currentStock">=${body.quantity} RETURNING "currentStock"`;
      if(!updated[0])throw Object.assign(new Error("Το απόθεμα άλλαξε. Κάνε ανανέωση και προσπάθησε ξανά."),{statusCode:409});
      await tx.$executeRaw`INSERT INTO "StoreProduct" ("id","storeId","productId","salePrice","currentStock","active") VALUES (${crypto.randomUUID()},${body.destinationStoreId},${body.productId},${product.salePrice??null},${body.quantity},true) ON CONFLICT ("storeId","productId") DO UPDATE SET "currentStock"="StoreProduct"."currentStock"+${body.quantity},"updatedAt"=CURRENT_TIMESTAMP`;
      await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId","idempotencyKey") VALUES (${crypto.randomUUID()},${body.sourceStoreId},${body.productId},'TRANSFER_OUT',${-body.quantity},${product.costPrice??null},'INVENTORY_TRANSFER',${transferId},${body.reason},${req.user.id},${`${transferId}:out`})`;
      await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId","idempotencyKey") VALUES (${crypto.randomUUID()},${body.destinationStoreId},${body.productId},'TRANSFER_IN',${body.quantity},${product.costPrice??null},'INVENTORY_TRANSFER',${transferId},${body.reason},${req.user.id},${`${transferId}:in`})`;
      return {duplicate:false,sourceStock:n(updated[0].currentStock)};
    });
    if(result.duplicate)return res.json({ok:true,duplicate:true,message:"Η μεταφορά είχε ήδη καταχωριστεί και δεν επαναλήφθηκε."});
    const destination=await prisma.$queryRaw`SELECT "currentStock" FROM "StoreProduct" WHERE "storeId"=${body.destinationStoreId} AND "productId"=${body.productId} LIMIT 1`;
    res.status(201).json({ok:true,transferId,sourceStock:result.sourceStock,destinationStock:n(destination[0]?.currentStock),message:"Η μεταφορά ολοκληρώθηκε και γράφτηκε μία φορά και στα δύο καταστήματα."});
  }catch(error){if(error?.statusCode)return res.status(error.statusCode).json({error:error.message});next(error)}
});

router.post("/export-xlsx",async(req,res,next)=>{
  try{
    const request=z.object({
      storeId:z.string().trim().min(1),
      productIds:z.array(z.string().min(1).max(100)).min(1).max(20000).optional()
    }).safeParse(req.body);
    if(!request.success)return res.status(400).json({error:"Μη έγκυρη επιλογή ειδών για εξαγωγή."});
    const {storeId,productIds}=request.data;
    const companyId=req.user.companyId;
    const store=await prisma.store.findFirst({where:{id:storeId,companyId,active:true},select:{id:true}});
    if(!store)return res.status(404).json({error:"Δεν βρέθηκε ενεργό κατάστημα."});
    if(req.user.staffAccess===true)await requireStaffGrant(prisma,req.user,storeId,'products.read');
    const ids=productIds?[...new Set(productIds)]:null;
    const rows=await prisma.$queryRaw`
      SELECT p."sku",p."name",c."name" AS category,
        COALESCE(sc."name",mp."subcategoryName") AS subcategory,vd."description" AS department,
        p."vatRate",COALESCE(sp."salePrice",p."salePrice",0) AS price,
        COALESCE(sp."currentStock",0) AS stock,p."active" AND sp."active" AS active,
        ARRAY(SELECT pb."barcode" FROM "ProductBarcode" pb WHERE pb."productId"=p."id"
          ORDER BY pb."createdAt",pb."barcode") AS barcodes
      FROM "StoreProduct" sp
      JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=${companyId}
      LEFT JOIN "ProductCategory" c ON c."id"=p."categoryId"
      LEFT JOIN "ProductSubcategory" sc ON sc."id"=p."subcategoryId"
      LEFT JOIN "MasterProduct" mp ON mp."id"=p."masterProductId"
      LEFT JOIN "ManagementVatDepartment" vd ON vd."id"=p."vatDepartmentId" AND vd."companyId"=${companyId}
      WHERE sp."storeId"=${storeId} AND (${ids}::text[] IS NULL OR p."id"=ANY(${ids}::text[]))
      ORDER BY p."name",p."id"
    `;
    if(ids&&rows.length!==ids.length)return res.status(409).json({error:"Η επιλογή περιέχει είδη που δεν ανήκουν πλέον στο κατάστημα. Ανανέωσε την επιλογή."});
    const workbook=XLSX.utils.book_new();
    const sheet=XLSX.utils.aoa_to_sheet([
      ["Εσωτερικός κωδικός","Barcodes","Περιγραφή","Κατηγορία","Υποκατηγορία","Τμήμα ΦΠΑ","ΦΠΑ %","Λιανική","Απόθεμα","Κατάσταση"],
      ...rows.map(row=>[String(row.sku??""),row.barcodes.join(", "),row.name,row.category,row.subcategory,
        row.department,row.vatRate==null?null:n(row.vatRate),n(row.price),n(row.stock),row.active?"Ενεργό":"Ανενεργό"])
    ]);
    XLSX.utils.book_append_sheet(workbook,sheet,"Αποθήκη");
    res.set("Cache-Control","no-store").json({xlsx:XLSX.write(workbook,{type:"base64",bookType:"xlsx",compression:true})});
  }catch(error){next(error)}
});


// Clear only the selected store's catalog. Shared company products remain
// available to other stores; orphaned products are kept inactive for audit,
// while their barcodes are released so a clean store import can recreate them.
router.post("/catalog-clear",async(req,res,next)=>{
  try{
    const body=z.object({storeId:z.string().trim().min(1),confirm:z.boolean().default(false),expectedCount:z.coerce.number().int().min(0).optional()}).parse(req.body||{});
    if(req.user?.staffAccess===true||!roles.has(req.user?.role))return res.status(403).json({error:"Ο καθαρισμός καταλόγου επιτρέπεται μόνο σε Super Admin, Ιδιοκτήτη, Admin ή Manager."});
    const companyId=req.user.companyId;
    const store=await prisma.store.findFirst({where:{id:body.storeId,companyId,active:true},select:{id:true,name:true}});
    if(!store)return res.status(404).json({error:"Δεν βρέθηκε ενεργό κατάστημα."});
    const [countRow]=await prisma.$queryRaw`SELECT COUNT(*)::int AS "count" FROM "StoreProduct" WHERE "storeId"=${store.id}`;
    const count=Number(countRow?.count||0);
    if(!body.confirm)return res.json({ok:true,preview:true,storeId:store.id,storeName:store.name,count});
    if(body.expectedCount!==undefined&&body.expectedCount!==count)return res.status(409).json({error:"Ο κατάλογος άλλαξε. Κάνε νέα προεπισκόπηση πριν τη διαγραφή.",count});
    const result=await prisma.$transaction(async tx=>{
      const locked=await tx.$queryRaw`SELECT "productId" FROM "StoreProduct" WHERE "storeId"=${store.id} FOR UPDATE`;
      const productIds=[...new Set(locked.map(row=>row.productId).filter(Boolean))];
      await tx.$executeRaw`DELETE FROM "StoreProduct" WHERE "storeId"=${store.id}`;
      const orphanRows=productIds.length?await tx.$queryRaw`SELECT p."id" FROM "Product" p WHERE p."companyId"=${companyId} AND p."id"=ANY(${productIds}::text[]) AND NOT EXISTS (SELECT 1 FROM "StoreProduct" sp WHERE sp."productId"=p."id")`:[];
      const orphanIds=orphanRows.map(row=>row.id);
      if(orphanIds.length){
        await tx.$executeRaw`DELETE FROM "ProductBarcode" WHERE "productId"=ANY(${orphanIds}::text[])`;
        await tx.$executeRaw`UPDATE "Product" SET "active"=false,"updatedAt"=CURRENT_TIMESTAMP WHERE "companyId"=${companyId} AND "id"=ANY(${orphanIds}::text[])`;
      }
      return {removedStoreProducts:productIds.length,orphanedProducts:orphanIds.length,releasedBarcodes:orphanIds.length};
    },{maxWait:10000,timeout:300000});
    res.json({ok:true,preview:false,storeId:store.id,storeName:store.name,...result});
  }catch(error){next(error)}
});

router.get("/duplicates", async (req, res, next) => {
  try {
    const companyId = req.user.companyId;
    const storeId = String(req.query.storeId || "").trim();
    if (!storeId) return res.status(400).json({error:"Δεν επιλέχθηκε κατάστημα."});
    if (scope && scope.storeId !== storeId) return res.sendStatus(403);
    if (req.user?.staffAccess === true) {
      if (req.user.storeId !== storeId) return res.sendStatus(403);
      await requireStaffGrant(prisma,req.user,storeId,'inventory.duplicates.read');
    }
    const store = await prisma.store.findFirst({
      where:{id:storeId,companyId,active:true}, select:{id:true}
    });
    if (!store) return res.status(404).json({error:"Δεν βρέθηκε ενεργό κατάστημα."});

    const groups = await prisma.$queryRaw`
      WITH items AS (
        SELECT p.id, p.name, p.sku, sp."currentStock"
        FROM "StoreProduct" sp JOIN "Product" p ON p.id = sp."productId"
        WHERE sp."storeId" = ${storeId} AND p."companyId" = ${companyId}
          AND p.active = true AND sp.active = true
      ), keys AS (
        SELECT DISTINCT i.id, 'BARCODE' AS kind, btrim(b.barcode) AS value
        FROM items i JOIN "ProductBarcode" b ON b."productId" = i.id
        UNION ALL
        SELECT id, 'SKU', upper(btrim(sku)) FROM items
        UNION ALL
        SELECT id, 'NAME', lower(regexp_replace(btrim(name), '[[:space:]]+', ' ', 'g')) FROM items
      )
      SELECT k.kind, k.value, jsonb_agg(jsonb_build_object(
        'id', i.id, 'name', i.name, 'sku', i.sku, 'stock', i."currentStock"
      ) ORDER BY i.name, i.id) AS items
      FROM keys k JOIN items i ON i.id = k.id
      WHERE k.value <> ''
      GROUP BY k.kind, k.value HAVING count(*) > 1
      ORDER BY k.kind, k.value
    `;
    res.json({groups});
  } catch (error) {
    next(error);
  }
});

router.get("/shelf-labels",async(req,res,next)=>{
  try{
    if(scope?.kind==="POS_INVENTORY")return res.sendStatus(403);
    const parsed=z.object({storeId:z.string().trim().min(1),barcode:z.string().refine(isShelfLabelBarcode).optional()}).safeParse(req.query);
    if(!parsed.success)return res.status(400).json({error:"Επίλεξε κατάστημα και σκάναρε έγκυρο barcode."});
    const {storeId,barcode}=parsed.data;
    const {companyId}=req.user;
    if(req.user.staffAccess===true&&(storeId!==req.user.storeId||!req.staffGrant?.capabilities?.includes("products.print")))return res.status(403).json({error:"Δεν επιτρέπεται εκτύπωση ετικετών για αυτό το κατάστημα."});
    const store=await prisma.store.findFirst({where:{id:storeId,companyId,active:true},select:{id:true}});
    if(!store)return res.status(404).json({error:"Δεν βρέθηκε ενεργό κατάστημα."});
    if(!barcode)return res.json({storeId,settings:await getStoreLabelSettings(companyId,storeId)});

    const matches=await prisma.$queryRaw`
      SELECT p."id" AS "productId",p."name" AS "productName",p."sku",
        COALESCE(pb."salePrice",sp."salePrice",p."salePrice",0) AS price
      FROM "ProductBarcode" pb
      JOIN "Product" p ON p."id"=pb."productId" AND p."companyId"=${companyId} AND p."active"=true
      JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} AND sp."active"=true
      WHERE pb."barcode"=${barcode}
      LIMIT 2
    `;
    if(matches.length!==1)return res.status(404).json({error:"Ο κωδικός δεν αντιστοιχεί σε ένα ενεργό είδος του καταστήματος."});
    res.json({storeId,label:{...matches[0],barcode,price:Number(matches[0].price)}});
  }catch(error){next(error)}
});

router.get("/",async(req,res,next)=>{
  try{
    const companyId=req.user.companyId;
    const storeId=String(req.query.storeId||"").trim();
    if(!storeId)return res.status(400).json({error:"Δεν επιλέχθηκε κατάστημα."});
    const store=await prisma.store.findFirst({where:{id:storeId,companyId,active:true},select:{id:true,name:true}});
    if(!store)return res.status(404).json({error:"Δεν βρέθηκε ενεργό κατάστημα."});

    const q=String(req.query.q||"").trim();
    const productId=String(req.query.productId||"").trim()||null;
    const text=q?`%${q}%`:null;
    const category=String(req.query.category||"").trim()||null;
    const subcategory=String(req.query.subcategory||"").trim()||null;
    const status=["ALL","ACTIVE","INACTIVE"].includes(String(req.query.status||"ALL"))?String(req.query.status||"ALL"):"ALL";
    const page=Math.max(1,Number.parseInt(String(req.query.page||"1"),10)||1);
    const pageSize=Math.min(200,Math.max(25,Number.parseInt(String(req.query.pageSize||"100"),10)||100));
    const offset=(page-1)*pageSize;

    const vatDepartment=z.string().trim().max(200).optional().parse(req.query.vatDepartment)||null;
    const marginBound=z.preprocess(value=>typeof value==="string"&&value.trim()===""?undefined:value,z.coerce.number().finite().optional());
    const bounds=z.object({marginMin:marginBound,marginMax:marginBound}).safeParse(req.query);
    if(!bounds.success || (bounds.data.marginMin??-Infinity)>(bounds.data.marginMax??Infinity))
      return res.status(400).json({error:"Συμπλήρωσε έγκυρο εύρος Margin."});
    const {marginMin,marginMax}=bounds.data;
    const filterMargin=marginMin!==undefined||marginMax!==undefined;
    const purchaseUnitCost=inventoryPurchaseUnitCostSql();
    const latestCostJoin=Prisma.sql`
      LEFT JOIN LATERAL (
        SELECT ${purchaseUnitCost} AS "unitCost",
               d."documentDate",d."documentNumber",sup."name" AS "supplierName"
        FROM "PurchaseDocumentLine" l
        JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
        LEFT JOIN "Supplier" sup ON sup."id"=d."supplierId"
        WHERE d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."status"='APPROVED' AND l."productId"=p."id"
        ORDER BY d."documentDate" DESC,d."createdAt" DESC,l."id" DESC LIMIT 1
      ) lp ON true
    `;
    const averageCostJoin=Prisma.sql`
      LEFT JOIN LATERAL (
        SELECT AVG(NULLIF(${purchaseUnitCost},0)) AS "averagePurchasePrice"
        FROM "PurchaseDocumentLine" l JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
        WHERE d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."status"='APPROVED' AND l."productId"=p."id"
          AND d."documentDate">=NOW()-INTERVAL '180 days'
      ) ap ON true
    `;
    const saleNet=Prisma.sql`COALESCE(sp."salePrice",p."salePrice",0)::numeric / NULLIF(1+COALESCE(p."vatRate",0)::numeric/100,0)`;
    const cost=Prisma.sql`COALESCE(NULLIF(lp."unitCost",0),NULLIF(ap."averagePurchasePrice",0),NULLIF(p."costPrice",0),0)::numeric`;
    const margin=Prisma.sql`ROUND(((${saleNet}-${cost}) / NULLIF(${saleNet},0))*100,2)`;
    const marginFilter=filterMargin?Prisma.sql`AND ${saleNet}>0 AND ${cost}>0
      AND (${marginMin??null}::numeric IS NULL OR ${margin}>=${marginMin??null})
      AND (${marginMax??null}::numeric IS NULL OR ${margin}<=${marginMax??null})`:Prisma.empty;

    const countRows=await prisma.$queryRaw`
      SELECT COUNT(*)::int AS count
      FROM "StoreProduct" sp
      JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=${companyId}
      LEFT JOIN "ProductCategory" c ON c."id"=p."categoryId"
      LEFT JOIN "ProductSubcategory" sc ON sc."id"=p."subcategoryId"
      LEFT JOIN "MasterProduct" mp ON mp."id"=p."masterProductId"
      ${filterMargin?latestCostJoin:Prisma.empty}
      ${filterMargin?averageCostJoin:Prisma.empty}
      WHERE sp."storeId"=${storeId}
        AND (${productId}::text IS NULL OR p."id"=${productId})
        AND (${text}::text IS NULL OR p."name" ILIKE ${text} OR COALESCE(p."sku",'') ILIKE ${text}
          OR EXISTS (SELECT 1 FROM "ProductBarcode" pbx WHERE pbx."productId"=p."id" AND pbx."barcode" ILIKE ${text}))
        AND (${category}::text IS NULL OR COALESCE(c."name",'ΧΩΡΙΣ ΚΑΤΗΓΟΡΙΑ')=${category})
        AND (${subcategory}::text IS NULL OR COALESCE(sc."name",mp."subcategoryName",'ΧΩΡΙΣ ΥΠΟΚΑΤΗΓΟΡΙΑ')=${subcategory})
        AND (${vatDepartment}::text IS NULL OR (${vatDepartment}='__NONE__' AND p."vatDepartmentId" IS NULL) OR p."vatDepartmentId"=${vatDepartment})
        ${marginFilter}
        AND (${status}='ALL' OR (${status}='ACTIVE' AND p."active"=TRUE AND sp."active"=TRUE) OR (${status}='INACTIVE' AND (p."active"=FALSE OR sp."active"=FALSE)))
    `;
    const total=Number(countRows[0]?.count||0);

    const rows=await prisma.$queryRaw`
      SELECT p."id" AS "productId",p."sku",p."name",p."description",p."unit",p."vatRate",p."vatDepartmentId",vd."description" AS "vatDepartmentName",p."costPrice",p."active" AS "productActive",
        p."createdAt",p."updatedAt",p."eDeliveryEnabled",p."efoodEnabled",p."woltEnabled",p."publishStock",p."publishPrices",p."efoodPrice",p."woltPrice",
        c."name" AS "categoryName",COALESCE(sc."name",mp."subcategoryName") AS "subcategoryName",COALESCE(pc."name",mp."brandName") AS "brandName",
        sp."active" AS "storeActive",COALESCE(sp."salePrice",p."salePrice",0) AS "salePrice",COALESCE(sp."currentStock",0) AS "currentStock",sp."minStock",(SELECT bs."bakedQuantity" FROM "StoreBakedBalance" bs WHERE bs."companyId"=p."companyId" AND bs."storeId"=sp."storeId" AND bs."productId"=p."id" AND bs."enabled"=TRUE) AS "bakedStock",
        pb."barcode",lp."unitCost" AS "lastPurchasePrice",lp."documentDate" AS "lastPurchaseAt",COALESCE(lp."supplierName",linkedSupplier."name") AS "supplierName",lp."documentNumber" AS "lastPurchaseDocument",
        ap."averagePurchasePrice",COALESCE(sa."sales15Qty",0) AS "sales15Qty",sa."lastSaleAt"
      FROM "StoreProduct" sp
      JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=${companyId}
      LEFT JOIN "ProductCategory" c ON c."id"=p."categoryId"
      LEFT JOIN "ProductSubcategory" sc ON sc."id"=p."subcategoryId"
      LEFT JOIN "MasterProduct" mp ON mp."id"=p."masterProductId"
      LEFT JOIN "ManagementVatDepartment" vd ON vd."id"=p."vatDepartmentId" AND vd."companyId"=${companyId}
      LEFT JOIN "ManagementProductCompany" pc ON pc."id"=p."productCompanyId" AND pc."companyId"=${companyId}
      LEFT JOIN LATERAL (
        SELECT pb0."barcode" FROM "ProductBarcode" pb0 WHERE pb0."productId"=p."id" ORDER BY pb0."createdAt",pb0."barcode" LIMIT 1
      ) pb ON true
      ${latestCostJoin}
      LEFT JOIN LATERAL (
        SELECT sup0."name" FROM "SupplierProductLink" spl
        JOIN "Supplier" sup0 ON sup0."id"=spl."supplierId" AND sup0."companyId"=${companyId}
        WHERE spl."companyId"=${companyId} AND spl."productId"=p."id" AND spl."active"=true
        ORDER BY spl."createdAt",spl."id" LIMIT 1
      ) linkedSupplier ON true
      ${averageCostJoin}
      LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(sl."quantity"),0) AS "sales15Qty",MAX(s."occurredAt") AS "lastSaleAt"
        FROM "SaleLine" sl JOIN "Sale" s ON s."id"=sl."saleId"
        WHERE sl."productId"=p."id" AND s."companyId"=${companyId} AND s."storeId"=${storeId} AND s."status"='COMPLETED'
          AND s."occurredAt">=NOW()-INTERVAL '15 days'
      ) sa ON true
      WHERE sp."storeId"=${storeId}
        AND (${productId}::text IS NULL OR p."id"=${productId})
        AND (${text}::text IS NULL OR p."name" ILIKE ${text} OR COALESCE(p."sku",'') ILIKE ${text}
          OR EXISTS (SELECT 1 FROM "ProductBarcode" pbx WHERE pbx."productId"=p."id" AND pbx."barcode" ILIKE ${text}))
        AND (${category}::text IS NULL OR COALESCE(c."name",'ΧΩΡΙΣ ΚΑΤΗΓΟΡΙΑ')=${category})
        AND (${subcategory}::text IS NULL OR COALESCE(sc."name",mp."subcategoryName",'ΧΩΡΙΣ ΥΠΟΚΑΤΗΓΟΡΙΑ')=${subcategory})
        AND (${vatDepartment}::text IS NULL OR (${vatDepartment}='__NONE__' AND p."vatDepartmentId" IS NULL) OR p."vatDepartmentId"=${vatDepartment})
        ${marginFilter}
        AND (${status}='ALL' OR (${status}='ACTIVE' AND p."active"=TRUE AND sp."active"=TRUE) OR (${status}='INACTIVE' AND (p."active"=FALSE OR sp."active"=FALSE)))
      ORDER BY p."name",p."sku" NULLS LAST
      LIMIT ${pageSize} OFFSET ${offset}
    `;

    const items=rows.map(row=>{
      const salePrice=n(row.salePrice),vatRate=n(row.vatRate),currentStock=n(row.currentStock),latest=n(row.lastPurchasePrice||0),average=n(row.averagePurchasePrice||0),stored=n(row.costPrice||0),cost=latest||average||stored||0;
      const saleNet=salePrice/(1+vatRate/100);
      return {...row,
        salePrice,currentStock,bakedStock:row.bakedStock==null?null:n(row.bakedStock),unbakedStock:row.bakedStock==null?null:currentStock-n(row.bakedStock),minStock:row.minStock===null?null:n(row.minStock),vatRate,costPrice:n(row.costPrice),
        lastPurchasePrice:row.lastPurchasePrice===null?null:n(row.lastPurchasePrice),
        averagePurchasePrice:row.averagePurchasePrice===null?null:n(row.averagePurchasePrice),
        efoodPrice:row.efoodPrice===null?null:n(row.efoodPrice),woltPrice:row.woltPrice===null?null:n(row.woltPrice),sales15Qty:n(row.sales15Qty),
        margin:saleNet>0&&cost>0?((saleNet-cost)/saleNet)*100:null,
        markup:cost>0?((saleNet-cost)/cost)*100:null,
        retailStockValue:currentStock*salePrice,
        costStockValue:currentStock*cost,
        effectiveCost:cost||null,
        active:Boolean(row.productActive&&row.storeActive)
      };
    });

    const [categories,subcategories,taxonomyCategories,taxonomySubcategories]=await Promise.all([
      prisma.$queryRaw`
        SELECT DISTINCT COALESCE(c."name",'ΧΩΡΙΣ ΚΑΤΗΓΟΡΙΑ') AS name
        FROM "StoreProduct" sp JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=${companyId}
        LEFT JOIN "ProductCategory" c ON c."id"=p."categoryId"
        WHERE sp."storeId"=${storeId} ORDER BY name`,
      prisma.$queryRaw`
        SELECT DISTINCT COALESCE(sc."name",mp."subcategoryName",'ΧΩΡΙΣ ΥΠΟΚΑΤΗΓΟΡΙΑ') AS name
        FROM "StoreProduct" sp JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=${companyId}
        LEFT JOIN "ProductSubcategory" sc ON sc."id"=p."subcategoryId"
        LEFT JOIN "MasterProduct" mp ON mp."id"=p."masterProductId"
        WHERE sp."storeId"=${storeId} ORDER BY name`,
      prisma.$queryRaw`SELECT "id","name" FROM "ProductCategory" WHERE "companyId"=${companyId} AND "active"=true ORDER BY "name"`,
      prisma.$queryRaw`SELECT "id","categoryId","name" FROM "ProductSubcategory" WHERE "companyId"=${companyId} AND "active"=true ORDER BY "name"`
    ]);

    const vatDepartments=await productCardVatOptions(prisma,companyId);
    if(req.user?.staffAccess===true)await requireStaffGrant(prisma,req.user,storeId,'products.read');
    res.json({store,page,pageSize,total,pages:Math.max(1,Math.ceil(total/pageSize)),items,
      categories:categories.map(r=>r.name),subcategories:subcategories.map(r=>r.name),
      vatDepartments,
      taxonomy:{categories:taxonomyCategories,subcategories:taxonomySubcategories},
      totals:{retailStockValue:items.reduce((a,r)=>a+r.retailStockValue,0),costStockValue:items.reduce((a,r)=>a+r.costStockValue,0),stock:items.reduce((a,r)=>a+r.currentStock,0)}});
  }catch(error){next(error)}
});

return router;
}
const router=createInventoryArchiveRouter();
export default router;
