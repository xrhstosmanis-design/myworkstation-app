import {assertSingleBarcode} from '../lib/product-barcode-codes.js';
import {requireStaffAction,requireStaffGrant,staffError} from "../services/backoffice-staff-access.js";
import {validateInvoiceTaxonomy} from "../lib/invoice-line-taxonomy.js";
import {defaultVatDepartment} from "../lib/default-vat-department.js";
import {lockEditablePurchaseOrder} from "../services/purchase-order-reopen.js";
import {customerCostMeter,revalidateCostRequest,customerSearchScope} from '../services/ai-customer-cost-runtime.js';
import {mappingConfirmationUserId} from "../lib/supplier-mapping-confirmation-actor.js";
import {registerInvoiceProductPreparation} from '../lib/invoice-product-preparation.js';
import {createInvoiceCatalogLookup} from "../lib/invoice-catalog-lookup.js";
import {executeHotTableBootstrap} from "../hot-table-schema.js";
import {isExciseChargeLine,EXCISE_LINE_MESSAGE} from "../lib/excise-line.js";
import {assertPackFactor} from "../lib/pack-factor-guard.js";
import crypto from "crypto";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {learnCentralInvoiceCorrection} from "../lib/invoice-correction-learning.js";
import {advancedOnlineSearchEntitlement,advancedProviderConfigured} from "../advanced-online-product-search.js";
import {isWholeMeasuredQuantity} from "../lib/assistant-measured-purchase-line.js";
import {assertInvoiceMarkup} from "../lib/invoice-markup-limit.js";

const router=Router();
const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const id=()=>crypto.randomUUID();
const ean13=data=>{const digits=String(data).replace(/\D/g,"").slice(0,12).padEnd(12,"0"),sum=[...digits].reduce((total,digit,index)=>total+Number(digit)*(index%2===0?1:3),0);return `${digits}${(10-sum%10)%10}`};
async function generateInternalBarcode(tx,companyId){
  for(let attempt=0;attempt<20;attempt++){
    const data=`29${crypto.randomInt(0,10_000_000_000).toString().padStart(10,"0")}`;
    const barcode=ean13(data);
    const used=await tx.$queryRaw`SELECT 1 FROM "ProductBarcode" pb JOIN "Product" p ON p."id"=pb."productId" WHERE p."companyId"=${companyId} AND pb."barcode"=${barcode} LIMIT 1`;
    if(!used[0])return barcode;
  }
  throw new Error("Δεν ήταν δυνατή η δημιουργία μοναδικού εσωτερικού barcode.");
}
const normCode=value=>String(value||"").trim().toLocaleUpperCase("el-GR").replace(/\s+/g,"");
const isPlatformSuper=req=>req.user?.isSuperAdmin===true||req.user?.platformRole==="SUPER_ADMIN"||req.user?.role==="SUPER_ADMIN";

function requireManager(req,res,next){
  const delegated=req.user?.staffAccess===true&&req.staffGrant?.capability==='invoices.edit';
  const delegatedCreate=delegated&&req.method==='POST'&&/^\/api\/commerce\/purchase-orders\/[^/]+\/ocr-lines\/[^/]+\/create-product$/.test(String(req.originalUrl||'').split('?')[0]);
  if(!(delegated&&req.method==='GET')&&!delegatedCreate&&!req.posPurchaseOrderAccess&&(req.user?.tokenType==="STORE_OPERATOR"||!roles.has(req.user?.role)))return res.status(403).json({error:"Η επίλυση γραμμών τιμολογίου γίνεται μόνο από Ιδιοκτήτη ή Διαχειριστή."});
  next();
}

async function ensureSchema(){
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "ocrRawText" TEXT`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "ocrConfidence" NUMERIC(6,3)`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "resolutionStatus" TEXT NOT NULL DEFAULT 'MATCHED'`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "detectedBarcode" TEXT`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "ocrSequence" INTEGER`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "ocrLineIndex" INTEGER`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "invoiceUnit" TEXT`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "stockUnitsPerInvoiceUnit" NUMERIC(14,4)`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "ocrReviewReasons" TEXT`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "subcategoryId" TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "SupplierProductMapping" ADD COLUMN IF NOT EXISTS "lastDiscount1" NUMERIC(8,4)`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "SupplierProductMapping" ADD COLUMN IF NOT EXISTS "lastDiscount2" NUMERIC(8,4)`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "SupplierProductMapping" ADD COLUMN IF NOT EXISTS "lastDiscount3" NUMERIC(8,4)`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "SupplierProductMapping" ADD COLUMN IF NOT EXISTS "lastExcisePerInvoiceUnit" NUMERIC(14,6)`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "SupplierProductMapping" ADD COLUMN IF NOT EXISTS "lastMarkupPercent" NUMERIC(12,6)`);
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "SupplierProductLink" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"supplierId" TEXT NOT NULL,"productId" TEXT NOT NULL,"supplierCode" TEXT,"active" BOOLEAN NOT NULL DEFAULT true,"source" TEXT NOT NULL DEFAULT 'MANUAL',"updatedBy" TEXT,"updatedByName" TEXT,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE("companyId","supplierId","productId"))`);
}
router.use(["/:orderId/ocr-lines","/:orderId/catalog-matches"],requireManager,async(req,res,next)=>{try{await ensureSchema();next()}catch(error){next(error)}});

async function ownedOrder(companyId,orderId){
  const rows=await prisma.$queryRaw`SELECT "id","storeId","supplierId","status","sourceType" FROM "PurchaseOrder" WHERE "id"=${orderId} AND "companyId"=${companyId} LIMIT 1`;
  return rows[0]||null;
}
async function ownedLine(companyId,orderId,lineId){
  const rows=await prisma.$queryRaw`
    SELECT l.*,o."storeId",o."supplierId",o."status",o."sourceType",o."reopenVersion"
    FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id"=l."orderId"
    WHERE l."id"=${lineId} AND l."orderId"=${orderId} AND o."companyId"=${companyId} LIMIT 1`;
  return rows[0]||null;
}

async function learnSupplierMapping(tx,{companyId,supplierId,supplierCode,productId,barcode,description,userId,actor,unitCost,unitsPerPackage,discount1,discount2,discount3,excisePerInvoiceUnit,markupPercent}){
  const code=String(supplierCode||"").trim();
  if(!supplierId||!productId)return;
  await tx.$executeRaw`INSERT INTO "SupplierProductLink" ("id","companyId","supplierId","productId","supplierCode","active","source","updatedBy") VALUES (${id()},${companyId},${supplierId},${productId},${code||null},true,'INVOICE',${userId||null}) ON CONFLICT ("companyId","supplierId","productId") DO UPDATE SET "supplierCode"=COALESCE(NULLIF(EXCLUDED."supplierCode",''),"SupplierProductLink"."supplierCode"),"active"=true,"source"='INVOICE',"updatedBy"=EXCLUDED."updatedBy","updatedAt"=NOW()`;
  if(!code)return;
  const confirmedByUserId=await mappingConfirmationUserId(tx,{actor,companyId});
  // Free goods teach the item match, never a 100% discount or a token price.
  const terms=[discount1,discount2,discount3].some(value=>Number(value||0)>=100)||Number(markupPercent||0)>10000?null:true;
  await tx.$executeRaw`
    INSERT INTO "SupplierProductMapping" (
      "id","companyId","supplierId","supplierItemCode","productId","supplierBarcode","lastDescription","unitsPerPackage","lastUnitCost","lastDiscount1","lastDiscount2","lastDiscount3","lastExcisePerInvoiceUnit","lastMarkupPercent","usageCount","confirmedByUserId","confirmedAt","lastSeenAt","createdAt","updatedAt"
    ) VALUES (
      ${id()},${companyId},${supplierId},${code},${productId},${barcode||null},${description||null},${Number(unitsPerPackage||0)>1?Number(unitsPerPackage):null},${terms&&Number(unitCost||0)},${terms&&Number(discount1||0)},${terms&&Number(discount2||0)},${terms&&Number(discount3||0)},${terms&&Number(excisePerInvoiceUnit||0)},${terms&&Number(markupPercent||0)},1,${confirmedByUserId},NOW(),NOW(),NOW(),NOW()
    )
    ON CONFLICT ("companyId","supplierId","supplierItemCode") DO UPDATE SET
      "productId"=EXCLUDED."productId",
      "supplierBarcode"=COALESCE(EXCLUDED."supplierBarcode","SupplierProductMapping"."supplierBarcode"),
      "lastDescription"=COALESCE(EXCLUDED."lastDescription","SupplierProductMapping"."lastDescription"),
      "unitsPerPackage"=COALESCE(EXCLUDED."unitsPerPackage","SupplierProductMapping"."unitsPerPackage"),
      "lastUnitCost"=COALESCE(EXCLUDED."lastUnitCost","SupplierProductMapping"."lastUnitCost"),
      "lastDiscount1"=COALESCE(EXCLUDED."lastDiscount1","SupplierProductMapping"."lastDiscount1"),
      "lastDiscount2"=COALESCE(EXCLUDED."lastDiscount2","SupplierProductMapping"."lastDiscount2"),
      "lastDiscount3"=COALESCE(EXCLUDED."lastDiscount3","SupplierProductMapping"."lastDiscount3"),
      "lastExcisePerInvoiceUnit"=COALESCE(EXCLUDED."lastExcisePerInvoiceUnit","SupplierProductMapping"."lastExcisePerInvoiceUnit"),
      "lastMarkupPercent"=COALESCE(EXCLUDED."lastMarkupPercent","SupplierProductMapping"."lastMarkupPercent"),
      "usageCount"="SupplierProductMapping"."usageCount"+1,
      "confirmedByUserId"=EXCLUDED."confirmedByUserId",
      "confirmedAt"=NOW(),"lastSeenAt"=NOW(),"updatedAt"=NOW()`;
}

registerInvoiceProductPreparation(router,prisma,learnSupplierMapping);

async function rejectLegacyMeasuredResolution(tx,orderId,lineId,quantity){
  const [line]=await tx.$queryRaw`SELECT to_jsonb(l)->>'printedMeasureUnit' AS printed,to_jsonb(l)->>'stockMeasureUnit' AS stock
    FROM "PurchaseOrderLine" l WHERE l."orderId"=${orderId} AND l."id"=${lineId} FOR UPDATE`;
  const measured=Boolean(line?.printed||line?.stock);
  // A new item is kept in pieces: a whole quantity in kilograms/litres can become an ordinary line.
  if(measured&&!isWholeMeasuredQuantity(quantity))throw Object.assign(new Error("Για γραμμή με μονάδα βάρους ή όγκου, χρησιμοποίησε τον Έλεγχο είδους του Βοηθού."),{status:409});
  return measured;
}
async function autoResolveExact(companyId,order,actor){
  const userId=actor?.id;
  if(!order||order.status!=="NEW")return 0;
  const unresolved=await prisma.$queryRaw`
    SELECT "id","supplierCode","detectedBarcode","description","unitCost","invoiceUnit","stockUnitsPerInvoiceUnit"
    FROM "PurchaseOrderLine"
    WHERE "orderId"=${order.id} AND "productId" IS NULL AND COALESCE("resolutionStatus",'MATCHED')='UNRESOLVED'
      AND to_jsonb("PurchaseOrderLine")->>'printedMeasureUnit' IS NULL AND to_jsonb("PurchaseOrderLine")->>'stockMeasureUnit' IS NULL
    ORDER BY "createdAt","id"`;
  let resolved=0;
  for(const line of unresolved){
    const code=normCode(line.supplierCode);
    const barcode=String(line.detectedBarcode||"").trim();
    let productId=null;
    let mappedPack=0;
    if(order.supplierId&&code){
      const mapped=await prisma.$queryRaw`
        SELECT DISTINCT m."productId",m."unitsPerPackage" FROM "SupplierProductMapping" m
        JOIN "Product" p ON p."id"=m."productId" AND p."companyId"=${companyId} AND p."active"=true
        WHERE m."companyId"=${companyId} AND m."supplierId"=${order.supplierId}
          AND m."confirmedAt" IS NOT NULL
          AND UPPER(REGEXP_REPLACE(TRIM(m."supplierItemCode"),'\\s+','','g'))=${code} LIMIT 2`;
      if(mapped.length>1)continue;
      productId=mapped[0]?.productId||null;
      mappedPack=Number(mapped[0]?.unitsPerPackage);
    }
    if(!productId&&code){
      const exactSku=await prisma.$queryRaw`SELECT p."id" FROM "Product" p WHERE p."companyId"=${companyId} AND p."active"=true AND UPPER(REGEXP_REPLACE(TRIM(p."sku"),'\\s+','','g'))=${code} LIMIT 2`;
      if(exactSku.length===1)productId=exactSku[0].id;
    }
    if(!productId&&barcode){
      const exactBarcode=await prisma.$queryRaw`SELECT DISTINCT p."id" FROM "ProductBarcode" b JOIN "Product" p ON p."id"=b."productId" WHERE p."companyId"=${companyId} AND p."active"=true AND b."barcode"=${barcode} LIMIT 2`;
      if(exactBarcode.length===1)productId=exactBarcode[0].id;
    }
    if(!productId)continue;
    const missingPackage=line.invoiceUnit==="PACKAGE"&&Number(line.stockUnitsPerInvoiceUnit)<1;
    const packageSize=missingPackage&&Number.isInteger(mappedPack)&&mappedPack>1&&mappedPack<=100000?mappedPack:null;
    if(missingPackage&&!packageSize)continue;
    const changed=await prisma.$transaction(async tx=>{
      const updated=await tx.$executeRaw`UPDATE "PurchaseOrderLine"
        SET "productId"=${productId},"resolutionStatus"='MATCHED',
          "stockUnitsPerInvoiceUnit"=COALESCE(${packageSize},"stockUnitsPerInvoiceUnit"),"updatedAt"=NOW()
        WHERE "id"=${line.id} AND "orderId"=${order.id} AND "productId" IS NULL
          AND "invoiceUnit" IS NOT DISTINCT FROM ${line.invoiceUnit}
          AND "stockUnitsPerInvoiceUnit" IS NOT DISTINCT FROM ${line.stockUnitsPerInvoiceUnit}
          AND to_jsonb("PurchaseOrderLine")->>'printedMeasureUnit' IS NULL AND to_jsonb("PurchaseOrderLine")->>'stockMeasureUnit' IS NULL`;
      if(!updated)return false;
      if(!mappedPack)await learnSupplierMapping(tx,{companyId,supplierId:order.supplierId,supplierCode:line.supplierCode,productId,barcode,description:line.description,userId,actor,unitCost:line.unitCost});
      return true;
    });
    if(changed)resolved++;
  }
  return resolved;
}

function validGtin(value){
  const s=String(value||"").replace(/\D/g,"");if(![8,12,13,14].includes(s.length))return false;
  let sum=0;for(let i=s.length-2,pos=0;i>=0;i--,pos++)sum+=Number(s[i])*(pos%2===0?3:1);
  return (10-(sum%10))%10===Number(s[s.length-1]);
}
function extractBarcodes(text){
  const seen=new Set(),out=[];for(const m of String(text||"").matchAll(/(?<!\d)(\d{8}|\d{12,14})(?!\d)/g)){const code=m[1];if(validGtin(code)&&!seen.has(code)){seen.add(code);out.push(code)}}return out.slice(0,8);
}
async function canAdvanced(req){return isPlatformSuper(req)||await advancedOnlineSearchEntitlement(req.user.companyId)}
async function googleDescriptionSearch(req,q,line){
  if(!await canAdvanced(req))return {enabled:false,reason:"MODULE_DISABLED",rows:[]};
  if(!advancedProviderConfigured())return {enabled:true,reason:"PROVIDER_NOT_CONFIGURED",rows:[]};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5500);try{
    const scope=await customerSearchScope(req,line.storeId);
    const cost=(provider,invoke)=>customerCostMeter.query(scope,provider,invoke,()=>revalidateCostRequest(req,async current=>{await customerSearchScope(current,line.storeId);const fresh=await ownedLine(current.user.companyId,req.params.orderId,req.params.lineId);if(!fresh||fresh.storeId!==line.storeId||!await canAdvanced(current))throw Object.assign(new Error('AI_WALLET_SCOPE_DENIED'),{code:'AI_WALLET_SCOPE_DENIED',status:403});}));
    const serperKey=String(process.env.SERPER_API_KEY||"").trim();let items=[],provider="";
    if(serperKey){const d=await cost("SERPER_GOOGLE",async()=>{const r=await fetch("https://google.serper.dev/search",{method:"POST",headers:{"X-API-KEY":serperKey,"Content-Type":"application/json"},body:JSON.stringify({q:`${q} barcode EAN`,gl:"gr",hl:"el",num:10}),signal:controller.signal});if(!r.ok)throw new Error(`SERPER_${r.status}`);return r.json();});items=d.organic||[];provider="SERPER_GOOGLE"}
    else{const key=String(process.env.GOOGLE_CSE_API_KEY||"").trim(),cx=String(process.env.GOOGLE_CSE_CX||"").trim();const url=new URL("https://www.googleapis.com/customsearch/v1");url.searchParams.set("key",key);url.searchParams.set("cx",cx);url.searchParams.set("q",`${q} barcode EAN`);url.searchParams.set("gl","gr");url.searchParams.set("hl","el");url.searchParams.set("num","10");const d=await cost("GOOGLE_CSE",async()=>{const r=await fetch(url,{signal:controller.signal});if(!r.ok)throw new Error(`GOOGLE_CSE_${r.status}`);return r.json();});items=d.items||[];provider="GOOGLE_CSE"}
    const rows=[];for(const item of items){const barcodes=extractBarcodes(`${item.title||""} ${item.snippet||""} ${item.link||""}`);if(!barcodes.length)continue;rows.push({name:String(item.title||q).replace(/\s+[|\-–—]\s+[^|\-–—]{2,60}$/u,"").trim().slice(0,240),barcodes,source:"GOOGLE_SEARCH",provider,sourceUrl:item.link||null,snippet:String(item.snippet||"").slice(0,500)});if(rows.length>=6)break}
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "AdvancedOnlineSearchUsage" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"actorId" TEXT,"query" TEXT NOT NULL,"provider" TEXT NOT NULL,"status" TEXT NOT NULL,"resultCount" INTEGER NOT NULL DEFAULT 0,"durationMs" INTEGER NOT NULL DEFAULT 0,"estimatedCostUsd" NUMERIC(12,6) NOT NULL DEFAULT 0,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`).catch(()=>{});
    await prisma.$executeRaw`INSERT INTO "AdvancedOnlineSearchUsage" ("id","companyId","storeId","actorId","query","provider","status","resultCount","details") VALUES (${id()},${req.user.companyId},${line.storeId},${req.user.id||null},${q},${provider},${rows.length?'FOUND':'NOT_FOUND'},${rows.length},${JSON.stringify({usageContext:'INVOICE_DESCRIPTION_TO_BARCODE',bypassEntitlement:isPlatformSuper(req)})}::jsonb)`.catch(()=>{});
    return {enabled:true,reason:rows.length?"FOUND":"NOT_FOUND",provider,rows};
  }catch(error){if(String(error?.code||'').startsWith('AI_WALLET_'))throw error;return {enabled:true,reason:error?.name==="AbortError"?"TIMEOUT":"PROVIDER_ERROR",rows:[]}}finally{clearTimeout(timer)}
}

router.get("/:orderId/ocr-lines",async(req,res,next)=>{
  try{
    const order=await ownedOrder(req.user.companyId,req.params.orderId);if(!order)return res.status(404).json({error:"Δεν βρέθηκε η παραγγελία."});
    await autoResolveExact(req.user.companyId,order,req.user);
    const rows=await prisma.$queryRaw`
      SELECT l."id",l."productId",l."supplierCode",l."description",l."quantity",l."unitCost",l."discount1",l."discount2",l."discount3",l."exciseTotal",l."vatRate",l."netAmount",l."vatAmount",l."grossAmount",l."invoiceUnit",l."stockUnitsPerInvoiceUnit",l."ocrRawText",l."ocrConfidence",l."resolutionStatus",l."ocrReviewReasons",l."detectedBarcode",l."ocrSequence",l."ocrLineIndex",p."name" AS "productName",p."sku",p."salePrice",p."costPrice",COALESCE((SELECT json_agg(pb."barcode" ORDER BY pb."barcode") FROM "ProductBarcode" pb WHERE pb."productId"=p."id"),'[]') AS "barcodes" FROM "PurchaseOrderLine" l LEFT JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=${req.user.companyId} WHERE l."orderId"=${order.id} ORDER BY COALESCE(l."ocrSequence",l."ocrLineIndex",2147483647),l."createdAt",l."id"`;
    const mapped=rows.map((r,index)=>{const quantity=Number(r.quantity||0),unitCost=Number(r.unitCost||0),grossAmount=Number(r.grossAmount||0);const economicProduct=Boolean(String(r.description||r.ocrRawText||"").trim())&&quantity>0&&(unitCost>0||grossAmount>0);return {...r,quantity,unitCost,discount1:Number(r.discount1||0),discount2:Number(r.discount2||0),discount3:Number(r.discount3||0),exciseTotal:Number(r.exciseTotal||0),vatRate:Number(r.vatRate||0),netAmount:Number(r.netAmount||0),vatAmount:Number(r.vatAmount||0),grossAmount,ocrConfidence:Number(r.ocrConfidence||0),ocrSequence:Number(r.ocrSequence||r.ocrLineIndex||index+1),ocrLineType:economicProduct?"PRODUCT":"INFO"}});
    res.json({order,rows:mapped,unresolved:mapped.filter(r=>r.ocrLineType==="PRODUCT"&&r.resolutionStatus==='UNRESOLVED').length});
  }catch(error){next(error)}
});

router.get("/:orderId/catalog-matches",(req,res,next)=>{
  if(req.user?.staffAccess!==true&&!req.posPurchaseOrderAccess)return res.sendStatus(404);
  return createInvoiceCatalogLookup(prisma)(req,res,next);
});
router.get("/:orderId/ocr-lines/:lineId/catalog-matches",createInvoiceCatalogLookup(prisma));

router.get("/:orderId/ocr-lines/:lineId/options",async(req,res,next)=>{try{
  const delegated=req.user.staffAccess===true;
  const line=await ownedLine(req.user.companyId,req.params.orderId,req.params.lineId);if(!line)return res.status(404).json({error:"Δεν βρέθηκε η γραμμή."});
  if(req.query.storeId&&req.query.storeId!==line.storeId||(delegated||req.user.tokenType==='STORE_OPERATOR')&&req.user.storeId!==line.storeId)return res.status(404).json({error:"Δεν βρέθηκε στο επιλεγμένο κατάστημα."});
  if(delegated)await requireStaffAction(prisma,req,line.storeId,"invoices.edit");
  const [categories,subcategories,vatDepartments]=await Promise.all([prisma.$queryRaw`SELECT "id","name" FROM "ProductCategory" WHERE "companyId"=${req.user.companyId} AND "active"=true ORDER BY "name"`,prisma.$queryRaw`SELECT "id","categoryId","name" FROM "ProductSubcategory" WHERE "companyId"=${req.user.companyId} AND "active"=true ORDER BY "name"`,prisma.$queryRaw`SELECT "id","description","vatRate" FROM "ManagementVatDepartment" WHERE "companyId"=${req.user.companyId} AND "active"=true ORDER BY "description"`]);
  const productId=String(req.query.productId||''),products=productId?await prisma.$queryRaw`SELECT COALESCE(sp."categoryIdOverride",p."categoryId") AS "categoryId",CASE WHEN sp."categoryIdOverride" IS NULL THEN p."subcategoryId" ELSE sp."subcategoryIdOverride" END AS "subcategoryId",COALESCE(sp."vatDepartmentIdOverride",p."vatDepartmentId") AS "vatDepartmentId" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${line.storeId} AND sp."active"=true WHERE p."id"=${productId} AND p."companyId"=${req.user.companyId} AND p."active"=true LIMIT 1`:[];
  if(productId&&!products[0])return res.status(404).json({error:"Το είδος δεν είναι ενεργό στο επιλεγμένο κατάστημα."});
  if(delegated)await requireStaffAction(prisma,req,line.storeId,"invoices.edit");
  res.set("Cache-Control","no-store");
  res.json({categories,subcategories,vatDepartments,product:products[0]||null});
}catch(error){next(error)}});

router.get("/:orderId/ocr-lines/:lineId/search",async(req,res,next)=>{
  try{
    const order=await ownedOrder(req.user.companyId,req.params.orderId);if(!order)return res.status(404).json({error:"Δεν βρέθηκε η παραγγελία."});
    const q=String(req.query.q||"").trim();if(q.length<2)return res.status(400).json({error:"Γράψε τουλάχιστον 2 χαρακτήρες ή barcode."});const like=`%${q}%`;
    const local=await prisma.$queryRaw`SELECT p."id",p."name",p."sku",p."vatRate",p."salePrice",p."costPrice",'LOCAL' AS "source",COALESCE((SELECT json_agg(pb."barcode" ORDER BY pb."barcode") FROM "ProductBarcode" pb WHERE pb."productId"=p."id"),'[]') AS "barcodes" FROM "Product" p WHERE p."companyId"=${req.user.companyId} AND p."active"=true AND (p."name" ILIKE ${like} OR p."sku" ILIKE ${like} OR EXISTS(SELECT 1 FROM "ProductBarcode" pb WHERE pb."productId"=p."id" AND pb."barcode" ILIKE ${like})) ORDER BY CASE WHEN p."sku"=${q} OR EXISTS(SELECT 1 FROM "ProductBarcode" pb WHERE pb."productId"=p."id" AND pb."barcode"=${q}) THEN 0 ELSE 1 END,p."name" LIMIT 30`;
    const master=await prisma.$queryRaw`SELECT mp."id",mp."name",mp."sourceCode" AS "sku",mp."vatRate",COALESCE(mp."defaultRetailPrice",0) AS "salePrice",COALESCE(mp."defaultCostPrice",0) AS "costPrice",mp."categoryName",mp."subcategoryName",'MASTER_CATALOG' AS "source",COALESCE((SELECT json_agg(mb."barcode" ORDER BY mb."barcode") FROM "MasterProductBarcode" mb WHERE mb."masterProductId"=mp."id"),'[]') AS "barcodes" FROM "MasterProduct" mp WHERE mp."active"=true AND (mp."name" ILIKE ${like} OR mp."sourceCode" ILIKE ${like} OR EXISTS(SELECT 1 FROM "MasterProductBarcode" mb WHERE mb."masterProductId"=mp."id" AND mb."barcode" ILIKE ${like})) ORDER BY mp."name" LIMIT 20`;
    res.json({query:q,rows:[...local,...master].map(r=>({...r,vatRate:Number(r.vatRate||0),salePrice:Number(r.salePrice||0),costPrice:Number(r.costPrice||0)}))});
  }catch(error){next(error)}
});

router.get("/:orderId/ocr-lines/:lineId/google-barcode-search",async(req,res,next)=>{try{
  const line=await ownedLine(req.user.companyId,req.params.orderId,req.params.lineId);if(!line)return res.status(404).json({error:"Δεν βρέθηκε η γραμμή."});const q=String(req.query.q||line.description||line.ocrRawText||"").trim();if(q.length<3)return res.status(400).json({error:"Χρειάζεται περιγραφή προϊόντος για Google αναζήτηση."});res.json(await googleDescriptionSearch(req,q,line));
}catch(error){next(error)}});

router.post("/:orderId/ocr-lines/:lineId/resolve-existing",async(req,res,next)=>{
  try{
    const body=z.object({productId:z.string().min(1),addBarcode:z.boolean().optional().default(false),barcode:z.string().trim().max(80).optional().nullable()}).parse(req.body||{});
    const line=await ownedLine(req.user.companyId,req.params.orderId,req.params.lineId);if(!line)return res.status(404).json({error:"Δεν βρέθηκε η γραμμή."});if(line.status!=="NEW")return res.status(409).json({error:"Αλλαγές αντιστοίχισης επιτρέπονται μόνο σε Νέα παραγγελία."});
    if(isExciseChargeLine(line))return res.status(400).json({error:EXCISE_LINE_MESSAGE,code:"EXCISE_LINE_NOT_PRODUCT"});
    const products=await prisma.$queryRaw`SELECT "id","name","vatRate","salePrice","costPrice" FROM "Product" WHERE "id"=${body.productId} AND "companyId"=${req.user.companyId} AND "active"=true LIMIT 1`;const product=products[0];if(!product)return res.status(404).json({error:"Δεν βρέθηκε το προϊόν."});const barcode=String(body.barcode||line.detectedBarcode||"").trim();if(body.addBarcode)assertSingleBarcode(barcode);
    await prisma.$transaction(async tx=>{await lockEditablePurchaseOrder(tx,{id:line.orderId,companyId:req.user.companyId,storeId:line.storeId,reopenVersion:line.reopenVersion});await rejectLegacyMeasuredResolution(tx,line.orderId,line.id);if(body.addBarcode&&barcode){const duplicate=await tx.$queryRaw`SELECT p."id",p."name" FROM "ProductBarcode" pb JOIN "Product" p ON p."id"=pb."productId" WHERE p."companyId"=${req.user.companyId} AND pb."barcode"=${barcode} LIMIT 1`;if(duplicate[0]&&duplicate[0].id!==product.id){const error=new Error(`Το barcode ${barcode} ανήκει ήδη στο προϊόν «${duplicate[0].name}».`);error.status=409;throw error}if(!duplicate[0])await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier") VALUES (${id()},${product.id},${barcode},1)`}await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "productId"=${product.id},"resolutionStatus"='MATCHED',"updatedAt"=NOW() WHERE "id"=${line.id}`;await learnSupplierMapping(tx,{companyId:req.user.companyId,supplierId:line.supplierId,supplierCode:line.supplierCode,productId:product.id,barcode,description:line.description,userId:req.user.id,actor:req.user,unitCost:line.unitCost});await learnCentralInvoiceCorrection(tx,{actor:req.user,companyId:req.user.companyId,supplierId:line.supplierId,line})});
    res.json({ok:true,product:{id:product.id,name:product.name},barcodeAdded:Boolean(body.addBarcode&&barcode),mappingLearned:Boolean(line.supplierId&&String(line.supplierCode||"").trim())});
  }catch(error){next(error)}
});

router.post("/:orderId/ocr-lines/:lineId/create-product",async(req,res,next)=>{
  try{
    const body=z.object({packFactorConfirmed:z.boolean().optional(),storeId:z.string().min(1).max(160).optional(),name:z.string().trim().min(2).max(250),supplierCode:z.string().trim().max(100).optional().nullable(),barcodeMode:z.enum(["PROVIDED","GENERATED","NONE"]).optional().default("NONE"),barcode:z.string().trim().max(80).optional().nullable(),quantity:z.coerce.number().positive().max(1000000).optional(),gift:z.boolean().optional(),unitCost:z.coerce.number().min(0).max(1000000).optional(),invoiceUnit:z.enum(["PIECE","PACKAGE"]).optional().default("PIECE"),unitsPerPackage:z.coerce.number().min(1).max(100000).optional().default(1),discount1:z.coerce.number().min(0).max(100).default(0),discount2:z.coerce.number().min(0).max(100).default(0),discount3:z.coerce.number().min(0).max(100).default(0),exciseTotal:z.coerce.number().min(0).max(1000000).default(0),vatRate:z.coerce.number().min(0).max(100).default(24),markupPercent:z.coerce.number().min(-100).max(999999).default(0),salePrice:z.coerce.number().min(0).default(0),categoryId:z.string().optional().nullable(),subcategoryId:z.string().optional().nullable(),vatDepartmentId:z.string().optional().nullable()}).parse(req.body||{});
    const delegated=req.user.staffAccess===true,{companyId}=req.user;
    if(delegated&&(!body.storeId||body.storeId!==req.user.storeId))throw staffError();
    if(delegated&&body.barcodeMode==="NONE")throw staffError(400,"INVOICE_PRODUCT_BARCODE_REQUIRED","Επίλεξε κανονικό barcode ή δημιουργία barcode MyWorkStation.");
    if(delegated&&body.barcodeMode==="GENERATED"&&body.barcode)throw staffError(400,"INVOICE_PRODUCT_BARCODE_GENERATED","Άφησε το MyWorkStation να δημιουργήσει το barcode κατά την καταχώριση.");
    if(delegated){
      await requireStaffAction(prisma,req,body.storeId,"invoices.edit");
      await requireStaffGrant(prisma,req.user,body.storeId,"products.create");
    }
    const line=await ownedLine(req.user.companyId,req.params.orderId,req.params.lineId);if(!line)return res.status(404).json({error:"Δεν βρέθηκε η γραμμή."});
    // 23/12/2026: γραμμή ΕΦΚ δεν γίνεται ποτέ καρτέλα είδους.
    if(isExciseChargeLine(line))return res.status(400).json({error:EXCISE_LINE_MESSAGE,code:"EXCISE_LINE_NOT_PRODUCT"});
    if((body.storeId&&body.storeId!==line.storeId)||(delegated&&req.user.storeId!==line.storeId))throw staffError(404,"STAFF_OBJECT_NOT_FOUND","Δεν βρέθηκε στο επιλεγμένο κατάστημα.");if(line.status!=="NEW")return res.status(409).json({error:"Νέο προϊόν από τιμολόγιο δημιουργείται μόνο πριν την Οριστικοποίηση."});const barcode=body.barcodeMode!=="NONE"?String(body.barcode||"").trim():"";
    if(body.barcodeMode==="PROVIDED"&&!/^\d{6,18}$/.test(String(body.barcode||"").trim()))return res.status(400).json({error:"Βάλε έγκυρο barcode 6–18 ψηφίων ή επίλεξε εσωτερικό/χωρίς barcode."});
    if(body.barcodeMode==="GENERATED"&&barcode&&(!/^29\d{11}$/.test(barcode)||ean13(barcode.slice(0,12))!==barcode))return res.status(400).json({error:"Το εσωτερικό barcode δεν είναι έγκυρο. Πάτησε ξανά Generate Barcode."});
    if(body.categoryId){const c=(await prisma.$queryRaw`SELECT "id" FROM "ProductCategory" WHERE "id"=${body.categoryId} AND "companyId"=${req.user.companyId} AND "active"=true LIMIT 1`)[0];if(!c)return res.status(400).json({error:"Η Κατηγορία δεν είναι έγκυρη."})}if(body.subcategoryId){const s=(await prisma.$queryRaw`SELECT "id" FROM "ProductSubcategory" WHERE "id"=${body.subcategoryId} AND "categoryId"=${body.categoryId||''} AND "companyId"=${req.user.companyId} AND "active"=true LIMIT 1`)[0];if(!s)return res.status(400).json({error:"Η Υποκατηγορία δεν ανήκει στην Κατηγορία."})}
    const supplierCode=body.supplierCode!==undefined?body.supplierCode:line.supplierCode,unitCost=Math.max(0,Number(body.unitCost??line.unitCost??0)),packSize=body.invoiceUnit==="PACKAGE"?Math.max(1,Number(body.unitsPerPackage||1)):1,quantity=Math.max(0.0001,Number(body.quantity??line.quantity??1)),factor=(1-body.discount1/100)*(1-body.discount2/100)*(1-body.discount3/100),excise=Math.max(0,Number(body.exciseTotal||0)),net=quantity*unitCost*factor,pieceCost=(net+excise)/(quantity*packSize),vat=(net+excise)*body.vatRate/100;
    assertInvoiceMarkup(body.markupPercent,(net+excise+vat)/(quantity*packSize));
    assertPackFactor({description:line.description||body.name,quantity,factor:packSize,invoiceUnit:body.invoiceUnit,confirmed:body.packFactorConfirmed,netAmount:net,salePrice:body.salePrice});
    const productId=id();
    const fingerprint=delegated?crypto.createHash("sha256").update(JSON.stringify(body)).digest("hex"):null;
    const result=await prisma.$transaction(async tx=>{
      if(delegated){
        await requireStaffAction(tx,req,line.storeId,"invoices.edit");
        await requireStaffGrant(tx,req.user,line.storeId,"products.create");
      }
      await lockEditablePurchaseOrder(tx,{id:line.orderId,companyId,storeId:line.storeId,reopenVersion:line.reopenVersion});
      const measured=await rejectLegacyMeasuredResolution(tx,line.orderId,line.id,quantity);
      const [current]=await tx.$queryRaw`SELECT "id","productId","updatedAt" FROM "PurchaseOrderLine" WHERE "id"=${line.id} AND "orderId"=${line.orderId} FOR UPDATE`;
      if(!current)throw staffError(404,"STAFF_OBJECT_NOT_FOUND","Δεν βρέθηκε η γραμμή.");
      if(delegated&&current.productId){
        const [prior]=await tx.$queryRaw`SELECT "details" FROM "StoreOperatorAudit"
          WHERE "companyId"=${companyId} AND "storeId"=${line.storeId} AND "actorId"=${req.user.id}
            AND "eventType"='INVOICE_LINE_PRODUCT_CREATED' AND "details"->>'orderId'=${line.orderId}
            AND "details"->>'lineId'=${line.id} AND "details"->>'productId'=${current.productId}
          ORDER BY "createdAt" DESC LIMIT 1`;
        if(prior?.details?.fingerprint===fingerprint)return {ok:true,productId:current.productId,barcode:prior.details.barcode,barcodeMode:body.barcodeMode,mappingLearned:false,replayed:true};
        throw staffError(409,"INVOICE_PRODUCT_ALREADY_LINKED","Η γραμμή έχει ήδη συνδεθεί με είδος. Άνοιξέ την ξανά.");
      }
      if(delegated&&String(current.updatedAt)!==String(line.updatedAt))throw staffError(409,"INVOICE_PRODUCT_LINE_CHANGED","Η γραμμή άλλαξε. Άνοιξέ την ξανά.");
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${companyId+":product-sku"}))`;
      await validateInvoiceTaxonomy(tx,req.user.companyId,{categoryId:body.categoryId||null,subcategoryId:body.subcategoryId||null,vatDepartmentId:body.vatDepartmentId||null});
      const vatDepartmentId=body.vatDepartmentId||await defaultVatDepartment(tx,companyId,body.vatRate);
      if(!vatDepartmentId)throw staffError(400,"INVOICE_PRODUCT_VAT_DEPARTMENT_REQUIRED","Επίλεξε Τμήμα ΦΠΑ στα στοιχεία είδους. Χωρίς αυτό το POS δεν μπορεί να πουλήσει το είδος.");
      const savedBarcode=body.barcodeMode==="GENERATED"?(barcode||await generateInternalBarcode(tx,req.user.companyId)):body.barcodeMode==="PROVIDED"?barcode:"";
      if(savedBarcode){
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${companyId+":barcode:"+savedBarcode}))`;
        const [duplicate]=await tx.$queryRaw`SELECT p."id",p."name" FROM "ProductBarcode" pb JOIN "Product" p ON p."id"=pb."productId"
          WHERE p."companyId"=${companyId} AND pb."barcode"=${savedBarcode} LIMIT 1`;
        if(duplicate){
          if(!delegated)return {error:`Το barcode υπάρχει ήδη στο «${duplicate.name}». Χρησιμοποίησε Συγχώνευση/Αντιστοίχιση.`};
          throw staffError(409,"INVOICE_PRODUCT_DUPLICATE_BARCODE",`Το barcode υπάρχει ήδη στο «${duplicate.name}». Χρησιμοποίησε αντιστοίχιση.`);
        }
      }
      const nextSkuRows=await tx.$queryRaw`SELECT COALESCE(MAX(CASE WHEN "sku" ~ '^[0-8]?[0-9]{1,6}$' THEN "sku"::bigint END),10000)+1 AS "next" FROM "Product" WHERE "companyId"=${req.user.companyId}`;
      const sku=String(nextSkuRows[0]?.next||10001);
      // Token-billed free goods (see purchase-order-unresolved-guard): cost unknown until paid.
      const tokenCost=pieceCost<0.03&&pieceCost<0.04*Number(body.salePrice||0);
      await tx.$executeRaw`INSERT INTO "Product" ("id","companyId","categoryId","subcategoryId","vatDepartmentId","sku","name","unit","vatRate","vatVerified","salePrice","costPrice","trackStock","active") VALUES (${productId},${req.user.companyId},${body.categoryId||null},${body.subcategoryId||null},${vatDepartmentId},${sku},${body.name},'PIECE',${body.vatRate},true,${body.salePrice},${tokenCost?0:pieceCost},true,true)`;
      if(savedBarcode)await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier") VALUES (${id()},${productId},${savedBarcode},1)`;
      await tx.$executeRaw`INSERT INTO "StoreProduct" ("id","storeId","productId","salePrice","currentStock","active") VALUES (${id()},${line.storeId},${productId},${body.salePrice},0,true) ON CONFLICT ("storeId","productId") DO NOTHING`;
      await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "productId"=${productId},"supplierCode"=${supplierCode||null},"description"=${body.name},"quantity"=${quantity},"gift"=${body.gift??line.gift??false},"unitCost"=${unitCost},"invoiceUnit"=${body.invoiceUnit},"stockUnitsPerInvoiceUnit"=${packSize},"discount1"=${body.discount1},"discount2"=${body.discount2},"discount3"=${body.discount3},"exciseTotal"=${excise},"vatRate"=${body.vatRate},"markupPercent"=${body.markupPercent},"netAmount"=${net},"vatAmount"=${vat},"grossAmount"=${net+excise+vat},"proposedSalePrice"=${body.salePrice},"resolutionStatus"='MATCHED',"updatedAt"=NOW() WHERE "id"=${line.id} AND "orderId"=${line.orderId}`;
      if(measured)await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "printedMeasureUnit"=NULL,"stockMeasureUnit"=NULL
        WHERE "id"=${line.id} AND "orderId"=${line.orderId}`;
      await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
        VALUES (${id()},${companyId},${line.storeId},${req.user.operatorId||null},${req.user.id},'INVOICE_LINE_PRODUCT_CREATED',
          ${JSON.stringify({orderId:line.orderId,lineId:line.id,productId,barcode:savedBarcode,barcodeMode:body.barcodeMode,fingerprint,stockChanged:false})}::jsonb)`;
      if(delegated)return {ok:true,productId,barcode:savedBarcode,barcodeMode:body.barcodeMode,mappingLearned:false};
      await learnSupplierMapping(tx,{companyId:req.user.companyId,supplierId:line.supplierId,supplierCode,productId,barcode:savedBarcode,description:body.name,userId:req.user.id,actor:req.user,unitCost:pieceCost,unitsPerPackage:packSize,discount1:body.discount1,discount2:body.discount2,discount3:body.discount3,excisePerInvoiceUnit:excise/quantity,markupPercent:body.markupPercent});
      await learnCentralInvoiceCorrection(tx,{actor:req.user,companyId:req.user.companyId,supplierId:line.supplierId,line:{...line,supplierCode,description:body.name,quantity,gift:body.gift??line.gift??false,unitCost,invoiceUnit:body.invoiceUnit,stockUnitsPerInvoiceUnit:packSize,discount1:body.discount1,discount2:body.discount2,discount3:body.discount3,exciseTotal:excise,netAmount:net,proposedSalePrice:body.salePrice,barcode:savedBarcode}});
      return {ok:true,productId,barcode:savedBarcode,barcodeMode:body.barcodeMode,mappingLearned:Boolean(line.supplierId&&String(supplierCode||"").trim())};
    });
    if(result.error)return res.status(409).json(result);
    res.status(result.replayed?200:201).json(result);
  }catch(error){next(error)}
});

export default router;
