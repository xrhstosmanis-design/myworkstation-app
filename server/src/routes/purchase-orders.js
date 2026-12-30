import {assertSingleBarcode} from '../lib/product-barcode-codes.js';
import {readConfirmedInvoiceMappings} from "../mydata-original.js";
import {lockInvoiceStore} from "../lib/invoice-common-draft.js";
import {invoiceMarginWarnings,invoiceCostJumpWarnings,invoicePackHintWarnings} from "../../../shared/product-margin-warnings.mjs";
import {readSupplierCardChanges,acceptSupplierCardChanges} from "../services/supplier-card-changes.js";
import {readInvoiceCardVat,acceptInvoiceCardVat,readCardVatLines} from "../services/invoice-card-vat.js";
import {staffInvoiceCompanyProduct} from '../services/staff-invoice-company-product.js';
import {readMyDataPrintedEconomicsReview} from "../lib/mydata-printed-economics-review.js";
import {readMyDataDraftSourceLines} from "../lib/mydata-draft-source-lines.js";
import {invoiceTaxonomySchema,saveInvoiceStoreTaxonomy} from "../lib/invoice-line-taxonomy.js";
import {authorizeMonthlyInvoiceAuditInTransaction} from '../services/monthly-invoice-audit.js';
import {invoiceIssuerName} from "../mydata-xml.js";
import {requireStaffAction,requireStaffGrant,requireStaffOrderAction,staffError} from '../services/backoffice-staff-access.js';
import {renameCardFromInvoiceLine} from '../lib/invoice-line-card-name.js';
import {assertInvoiceMarkup,storableMarkup} from '../lib/invoice-markup-limit.js';
import {previewPurchaseSupplierCorrection,correctPurchaseSupplier,lockPurchaseSupplierMetadata} from "../services/purchase-supplier-correction.js";
import {previewPosInvoiceSupplier,commitPosInvoiceSupplier} from "../services/pos-invoice-supplier.js";
import {assertReopenedIdentity,lockEditablePurchaseOrder} from "../services/purchase-order-reopen.js";
import {greeceRangeDate,greeceMonthStart} from "../../../shared/greece-time.mjs";
import {executeHotTableBootstrap} from "../hot-table-schema.js";
import crypto from "crypto";
import {purchasePrintedRounding} from "../lib/purchase-printed-rounding.js";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {mappingConfirmationUserId} from "../lib/supplier-mapping-confirmation-actor.js";
import {learnCentralInvoiceCorrection} from "../lib/invoice-correction-learning.js";
import {measuredPurchaseLineInput,resolvePendingMeasuredLine} from "../lib/assistant-measured-purchase-line.js";
import {isExciseChargeLine,EXCISE_LINE_MESSAGE} from "../lib/excise-line.js";
import {assertPackFactor,pieceLinePackSize} from "../lib/pack-factor-guard.js";

const router=Router();
const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const id=()=>crypto.randomUUID();
const n=value=>Number(value||0);
const money2=value=>Math.round((n(value)+Number.EPSILON)*100)/100;
const strip=value=>String(value??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9α-ω]/g,"");

let schemaPromise;
export async function ensurePurchaseOrderSchema(){
  if(!schemaPromise){
    schemaPromise=(async()=>{
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PurchaseOrder" (
        "id" TEXT PRIMARY KEY,
        "companyId" TEXT NOT NULL,
        "storeId" TEXT NOT NULL,
        "supplierId" TEXT,
        "status" TEXT NOT NULL DEFAULT 'NEW',
        "invoiceNumber" TEXT,
        "description" TEXT,
        "createdByUserId" TEXT,
        "createdByName" TEXT,
        "updatedByName" TEXT,
        "sourceType" TEXT,
        "sourceDocumentId" TEXT,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "finalizedAt" TIMESTAMPTZ,
        "invoicedAt" TIMESTAMPTZ
      )`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrder" ADD COLUMN IF NOT EXISTS "reopenVersion" INTEGER NOT NULL DEFAULT 0`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrder" ADD COLUMN IF NOT EXISTS "awaitingInvoice" BOOLEAN NOT NULL DEFAULT FALSE`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrder" ADD COLUMN IF NOT EXISTS "sourceType" TEXT`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrder" ADD COLUMN IF NOT EXISTS "sourceDocumentId" TEXT`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PurchaseOrder_company_date_idx" ON "PurchaseOrder" ("companyId","createdAt" DESC)`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PurchaseOrder_store_idx" ON "PurchaseOrder" ("storeId","createdAt" DESC)`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PurchaseOrder_supplier_idx" ON "PurchaseOrder" ("supplierId","createdAt" DESC)`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PurchaseOrderLine" (
        "id" TEXT PRIMARY KEY,
        "orderId" TEXT NOT NULL,
        "productId" TEXT,
        "supplierCode" TEXT,
        "description" TEXT NOT NULL,
        "quantity" NUMERIC(14,4) NOT NULL DEFAULT 1,
        "unitCost" NUMERIC(14,6) NOT NULL DEFAULT 0,
        "discount1" NUMERIC(12,8) NOT NULL DEFAULT 0,
        "discount2" NUMERIC(12,8) NOT NULL DEFAULT 0,
        "discount3" NUMERIC(12,8) NOT NULL DEFAULT 0,
        "exciseTotal" NUMERIC(14,6) NOT NULL DEFAULT 0,
        "vatRate" NUMERIC(8,4) NOT NULL DEFAULT 24,
        "gift" BOOLEAN NOT NULL DEFAULT false,
        "initialUnitCost" NUMERIC(14,6) NOT NULL DEFAULT 0,
        "markupPercent" NUMERIC(12,6) NOT NULL DEFAULT 0,
        "proposedSalePrice" NUMERIC(14,4) NOT NULL DEFAULT 0,
        "netAmount" NUMERIC(14,4) NOT NULL DEFAULT 0,
        "vatAmount" NUMERIC(14,4) NOT NULL DEFAULT 0,
        "grossAmount" NUMERIC(14,4) NOT NULL DEFAULT 0,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ALTER COLUMN "discount1" TYPE NUMERIC(12,8), ALTER COLUMN "discount2" TYPE NUMERIC(12,8), ALTER COLUMN "discount3" TYPE NUMERIC(12,8)`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PurchaseOrderLine_order_idx" ON "PurchaseOrderLine" ("orderId")`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PurchaseOrderLine_product_idx" ON "PurchaseOrderLine" ("productId")`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "ocrSequence" INTEGER`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "ocrLineIndex" INTEGER`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "invoiceUnit" TEXT`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "stockUnitsPerInvoiceUnit" NUMERIC(14,4)`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "printedMeasureUnit" TEXT, ADD COLUMN IF NOT EXISTS "stockMeasureUnit" TEXT`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "ocrReviewReasons" TEXT`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "ProductBarcode" ADD COLUMN IF NOT EXISTS "salePrice" NUMERIC(14,4)`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "ProductBarcode" ADD COLUMN IF NOT EXISTS "name" TEXT`);
      await executeHotTableBootstrap(prisma,`ALTER TABLE "ProductBarcode" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    })().catch(error=>{schemaPromise=undefined;throw error});
  }
  return schemaPromise;
}
function requireAccess(req,res,next){
  if(req.user?.staffAccess===true&&req.staffGrant?.capability==="invoices.correct-supplier"){
    const correctionPath=req.method==="GET"?/^\/[^/]+\/supplier-correction-preview$/:/^\/[^/]+\/supplier-correction$/;
    if(["GET","POST"].includes(req.method)&&correctionPath.test(req.path))return next();
    return res.status(403).json({error:"Δεν έχεις δικαίωμα για αυτή την ενέργεια αγορών."});
  }
  // Admits only the draft-creation route; it rechecks the live grant inside its transaction.
  if(req.user?.staffAccess===true&&req.staffGrant?.capability==="invoices.create"){
    if(req.method==="POST"&&req.path==="/")return next();
    return res.status(403).json({error:"Δεν έχεις δικαίωμα για αυτή την ενέργεια αγορών."});
  }
  if(!(req.user?.staffAccess===true&&['invoices.read','invoices.edit','invoices.archive'].includes(req.staffGrant?.capability))&&!req.posPurchaseOrderAccess&&(req.user?.tokenType==="STORE_OPERATOR"||!roles.has(req.user?.role)))return res.status(403).json({error:"Οι Παραγγελίες & Αγορές είναι διαθέσιμες μόνο σε Super Admin, Ιδιοκτήτη, Admin ή Manager."});
  next();
}
router.use(requireAccess);
router.use(async(req,res,next)=>{try{
  if(Object.hasOwn(req.query,'inspection')){
    if(req.method!=="GET"||!/^\/[^/]+\/detail\/?$/.test(req.path)||req.query.inspection!=="true"||Object.keys(req.query).some(key=>!['inspection','storeId'].includes(key))||typeof req.query.storeId!=="string"||!req.query.storeId||req.query.storeId.length>160||req.query.storeId.trim()!==req.query.storeId||/[\u0000-\u001f\u007f]/.test(req.query.storeId))return res.status(400).json({error:"Μη έγκυρη προβολή αγοράς."});
    req.invoiceInspectionStoreId=req.query.storeId;return next();
  }
  await ensurePurchaseOrderSchema();next();
}catch(error){next(error)}});

async function store(companyId,storeId){return prisma.store.findFirst({where:{id:String(storeId),companyId,active:true},select:{id:true,name:true}})}
async function supplier(companyId,supplierId){if(!supplierId)return null;const rows=await prisma.$queryRaw`SELECT "id","name","taxId" FROM "Supplier" WHERE "id"=${String(supplierId)} AND "companyId"=${companyId} AND "active"=true LIMIT 1`;return rows[0]||null}
async function product(companyId,productId,db=prisma){if(!productId)return null;const rows=await db.$queryRaw`SELECT p."id",p."name",p."sku",p."salePrice",p."vatRate",p."categoryId",c."name" AS "categoryName" FROM "Product" p LEFT JOIN "ProductCategory" c ON c."id"=p."categoryId" WHERE p."id"=${String(productId)} AND p."companyId"=${companyId} LIMIT 1`;return rows[0]||null}
async function order(companyId,orderId){const rows=await prisma.$queryRaw`SELECT o.*,s."name" AS "supplierName",st."name" AS "storeName" FROM "PurchaseOrder" o JOIN "Store" st ON st."id"=o."storeId" AND st."companyId"=o."companyId" LEFT JOIN "Supplier" s ON s."id"=o."supplierId" WHERE o."id"=${orderId} AND o."companyId"=${companyId} LIMIT 1`;return rows[0]||null}
async function line(companyId,lineId){const rows=await prisma.$queryRaw`SELECT l.*,o."companyId",o."status",o."storeId",o."supplierId" FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id"=l."orderId" WHERE l."id"=${lineId} AND o."companyId"=${companyId} LIMIT 1`;return rows[0]||null}
function editable(found){if(found?.status==="ARCHIVED")throw Object.assign(new Error("Το αρχειοθετημένο τιμολόγιο είναι μόνο για προβολή."),{status:409});if(found?.status==="CANCELLED"){const error=new Error("Η ακυρωμένη παραγγελία δεν επιτρέπεται να αλλάξει.");error.status=409;throw error}if(found?.status==="INVOICED"||found?.awaitingInvoice){const error=new Error("Η τιμολογημένη παραγγελία είναι κλειδωμένη για αλλαγές.");error.status=409;throw error}}
async function repairPosOcrDisplayEconomics(found){
  if(found?.sourceType!=="POS_OCR_DRAFT"||found?.status!=="NEW"||Number(found.reopenVersion)>0)return 0;
  let repaired=0;
  await prisma.$transaction(async tx=>{
    const current=await tx.$queryRaw`SELECT "status","reopenVersion" FROM "PurchaseOrder" WHERE "id"=${found.id} AND "companyId"=${found.companyId} FOR UPDATE`;
    if(current[0]?.status!=="NEW"||n(current[0].reopenVersion)>0)return;
    const rows=await tx.$queryRaw`SELECT "id","quantity","unitCost","discount1","discount2","discount3","vatRate","netAmount","grossAmount","invoiceUnit","stockUnitsPerInvoiceUnit" FROM "PurchaseOrderLine" WHERE "orderId"=${found.id}`;
    for(const row of rows){
      const quantity=n(row.quantity),unitCost=n(row.unitCost),net=n(row.netAmount),gross=n(row.grossAmount),initial=quantity*unitCost;
      let d1=n(row.discount1),d2=n(row.discount2),d3=n(row.discount3),vat=n(row.vatRate),stock=Math.max(1,n(row.stockUnitsPerInvoiceUnit)||1);
      const plainPiece=/^(?:ΤΜΧ|TEM|TMX|PCS|PIECE)$/i.test(String(row.invoiceUnit||"").trim());
      if(plainPiece&&stock>1)stock=1;
      const factor=(1-d1/100)*(1-d2/100)*(1-d3/100),discountsMatch=initial>0&&net>0&&Math.abs(initial*factor-net)<=Math.max(.03,net*.005);
      if(!discountsMatch&&d1>=90&&initial>net&&net>0){const inferred=(1-net/initial)*100,rounded=Math.round(inferred);if(inferred>0&&inferred<60&&Math.abs(inferred-rounded)<=.35){d1=rounded;d2=0;d3=0;}}
      const vatMatches=net>0&&gross>=net&&Math.abs(net*(1+vat/100)-gross)<=Math.max(.03,gross*.003);
      if(!vatMatches&&net>0&&gross>=net){const inferred=(gross/net-1)*100,canonical=[0,6,13,24],nearest=canonical.reduce((best,value)=>Math.abs(value-inferred)<Math.abs(best-inferred)?value:best,0);if(Math.abs(nearest-inferred)<=.6)vat=nearest;}
      if(stock!==Math.max(1,n(row.stockUnitsPerInvoiceUnit)||1)||d1!==n(row.discount1)||d2!==n(row.discount2)||d3!==n(row.discount3)||vat!==n(row.vatRate)){
        await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "stockUnitsPerInvoiceUnit"=${stock},"discount1"=${d1},"discount2"=${d2},"discount3"=${d3},"vatRate"=${vat},"vatAmount"=${Math.max(0,gross-net)},"updatedAt"=NOW() WHERE "id"=${row.id}`;repaired++;
      }
    }
  });
  return repaired;
}
function calc(input,current={}){
  const quantity=Math.max(0.0001,n(input.quantity??current.quantity??1));
  const unitCost=Math.max(0,n(input.unitCost??current.unitCost??0));
  const d1=Math.min(100,Math.max(-100,n(input.discount1??current.discount1??0)));
  const d2=Math.min(100,Math.max(-100,n(input.discount2??current.discount2??0)));
  const d3=Math.min(100,Math.max(-100,n(input.discount3??current.discount3??0)));
  const exciseTotal=Math.max(0,n(input.exciseTotal??current.exciseTotal??0));
  const vatRate=Math.min(100,Math.max(0,n(input.vatRate??current.vatRate??24)));
  const factor=(1-d1/100)*(1-d2/100)*(1-d3/100);
  const finalUnitNet=unitCost*factor;
  const netAmount=finalUnitNet*quantity;
  const vatBase=netAmount+exciseTotal;
  const vatAmount=vatBase*vatRate/100;
  const grossAmount=vatBase+vatAmount;
  const stockUnitsPerInvoiceUnit=(input.invoiceUnit??current.invoiceUnit)==="PACKAGE"?Math.max(1,n(input.stockUnitsPerInvoiceUnit??current.stockUnitsPerInvoiceUnit??1)):1;
  const grossUnit=grossAmount/(quantity*stockUnitsPerInvoiceUnit);
  let markupPercent=n(input.markupPercent??current.markupPercent??0);
  let proposedSalePrice=n(input.proposedSalePrice??current.proposedSalePrice??grossUnit);
  if(input.calculateFrom==="MARKUP")proposedSalePrice=Math.max(0,grossUnit*(1+markupPercent/100));
  if(input.calculateFrom==="RETAIL")markupPercent=grossUnit>0?((proposedSalePrice/grossUnit)-1)*100:0;
  markupPercent=storableMarkup(Number.isFinite(markupPercent)?markupPercent:0);if(!Number.isFinite(proposedSalePrice))proposedSalePrice=0;
  return {quantity,unitCost,discount1:d1,discount2:d2,discount3:d3,exciseTotal,vatRate,finalUnitNet,netAmount,vatAmount,grossAmount,grossUnit,markupPercent,proposedSalePrice};
}
async function learnConfirmedLineCorrection(tx,{companyId,supplierId,line,actor}){
  const supplierCode=String(line.supplierCode||"").trim(),productId=String(line.productId||"").trim();
  if(!supplierId||!supplierCode||!productId)return false;
  if(isExciseChargeLine(line))return false;
  const quantity=Math.max(0.0001,n(line.quantity));
  // Free goods teach the item match, never a 100% discount or a token price.
  const terms=[line.discount1,line.discount2,line.discount3].some(value=>n(value)>=100)||n(line.markupPercent)>10000?null:line;
  const confirmedByUserId=await mappingConfirmationUserId(tx,{actor,companyId});
  await tx.$executeRaw`
    INSERT INTO "SupplierProductMapping" (
      "id","companyId","supplierId","supplierItemCode","productId","lastDescription","unitsPerPackage","lastUnitCost","lastDiscount1","lastDiscount2","lastDiscount3","lastExcisePerInvoiceUnit","lastMarkupPercent","usageCount","confirmedByUserId","confirmedAt","lastSeenAt","createdAt","updatedAt"
    ) VALUES (
      ${id()},${companyId},${supplierId},${supplierCode},${productId},${line.description||null},${Math.max(1,Number(line.stockUnitsPerInvoiceUnit||1))},${terms&&n(line.unitCost)},${terms&&n(line.discount1)},${terms&&n(line.discount2)},${terms&&n(line.discount3)},${terms&&n(line.exciseTotal)/quantity},${terms&&n(line.markupPercent)},1,${confirmedByUserId},NOW(),NOW(),NOW(),NOW()
    )
    ON CONFLICT ("companyId","supplierId","supplierItemCode") DO UPDATE SET
      "productId"=EXCLUDED."productId",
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
  return true;
}
const auditLineState=line=>({
  productId:line.productId||null,supplierCode:line.supplierCode||null,description:line.description||null,
  quantity:n(line.quantity),unitCost:n(line.unitCost),invoiceUnit:line.invoiceUnit||"PIECE",
  stockUnitsPerInvoiceUnit:Math.max(1,n(line.stockUnitsPerInvoiceUnit)||1),discount1:n(line.discount1),
  discount2:n(line.discount2),discount3:n(line.discount3),exciseTotal:n(line.exciseTotal),vatRate:n(line.vatRate),
  markupPercent:n(line.markupPercent),proposedSalePrice:n(line.proposedSalePrice),netAmount:n(line.netAmount),
  vatAmount:n(line.vatAmount),grossAmount:n(line.grossAmount),printedRoundingDifference:n(line.printedRoundingDifference)
});
async function writePurchaseAudit(tx,req,{storeId,eventType,details}){
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${id()},${req.user.companyId},${storeId},${req.user.operatorId||null},${req.user.id},${eventType},${JSON.stringify({...details,stockChanged:false})}::jsonb)`;
}
const lineSchema=z.object({packFactorConfirmed:z.boolean().optional(),productTaxonomy:invoiceTaxonomySchema.optional(),printedNetAmount:z.coerce.number().min(0).max(1000000000).optional(),productId:z.string().optional().nullable(),supplierCode:z.string().trim().max(100).optional().nullable(),description:z.string().trim().min(1).max(250),quantity:z.coerce.number().positive().max(1000000).optional(),unitCost:z.coerce.number().min(0).max(1000000).optional(),invoiceUnit:z.enum(["PIECE","PACKAGE"]).optional(),stockUnitsPerInvoiceUnit:z.coerce.number().min(1).max(100000).optional(),discount1:z.coerce.number().min(-100).max(100).optional(),discount2:z.coerce.number().min(-100).max(100).optional(),discount3:z.coerce.number().min(-100).max(100).optional(),exciseTotal:z.coerce.number().min(0).max(1000000).optional(),vatRate:z.coerce.number().min(0).max(100).optional(),gift:z.boolean().optional(),markupPercent:z.coerce.number().min(-100).max(999999).optional(),proposedSalePrice:z.coerce.number().min(0).max(1000000).optional(),calculateFrom:z.enum(["MARKUP","RETAIL","NONE"]).optional()});

router.get("/report",async(req,res,next)=>{try{
  res.set("Cache-Control","no-store");
  const q=z.object({from:z.string().optional(),to:z.string().optional(),supplierId:z.string().optional(),storeId:z.string().optional(),status:z.enum(["ALL","NEW","FINAL","INVOICED","ARCHIVED","CANCELLED"]).optional().default("ALL"),q:z.string().max(160).optional()}).parse(req.query||{});const companyId=req.user.companyId;
  if(req.user.staffAccess===true)q.storeId=req.user.storeId;
  const to=q.to?greeceRangeDate(q.to,true):new Date(),from=q.from?greeceRangeDate(q.from):greeceMonthStart(to);if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||from>to)return res.status(400).json({error:"Μη έγκυρο διάστημα ημερομηνιών."});
  const stores=await prisma.store.findMany({where:{companyId,active:true,...(req.user.staffAccess===true?{id:req.user.storeId}:req.posPurchaseOrderAccess?{id:req.posPurchaseOrderAccess.storeId}:{})},select:{id:true,name:true},orderBy:{name:"asc"}});const suppliers=await prisma.$queryRaw`SELECT "id","name","taxId" FROM "Supplier" WHERE "companyId"=${companyId} AND "active"=true ORDER BY "name"`;
  const text=q.q?`%${q.q}%`:null,storeId=q.storeId||null,supplierId=q.supplierId||null,status=q.status;
  const rows=await prisma.$queryRaw`SELECT o."id",o."storeId",o."status",o."awaitingInvoice",o."invoiceNumber",(SELECT d."documentDate"::date::text FROM "PurchaseDocument" d WHERE d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId" AND d."storeId"=o."storeId") AS "invoiceIssueDate",EXISTS (SELECT 1 FROM "PurchaseDocument" d WHERE d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId" AND d."storeId"=o."storeId" AND d."documentType"='CREDIT_NOTE') AS "isCreditNote",o."description",o."createdAt",o."updatedAt",o."createdByName",o."updatedByName",s."name" AS "supplierName",st."name" AS "storeName",COUNT(l."id")::int AS "lineCount",COALESCE(SUM(ROUND(l."netAmount"+l."exciseTotal",2)),0) AS "totalNet",COALESCE(SUM(l."vatAmount"),0) AS "totalVat",COALESCE(SUM(l."grossAmount"),0) AS "totalGross",
    CASE WHEN o."status"='NEW' AND o."sourceType"='POS_OCR_DRAFT' AND COUNT(l."id")=0 THEN (
      SELECT d."totalGross" FROM "PurchaseDocument" d
      WHERE d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId" AND d."storeId"=o."storeId"
        AND d."status"='DRAFT' AND d."totalGross">0
        AND EXISTS (
          SELECT 1 FROM "MyDataInboundDocument" m
          WHERE m."companyId"=d."companyId" AND m."storeId"=d."storeId"
            AND m."rawPayload"->>'mydataDraftDocumentId'=d."id"
        )
    ) END AS "documentGrossPendingLineReview",(SELECT jsonb_build_object('status',j."status",'stage',j."stage",'updatedAt',j."updatedAt",'error',LEFT(COALESCE(j."resultJson"->'posBackground'->>'error',''),700)) FROM "AiReaderJob" j WHERE j."companyId"=o."companyId" AND j."purchaseDocumentId"=o."sourceDocumentId" ORDER BY j."updatedAt" DESC LIMIT 1) AS "ocrJob" FROM "PurchaseOrder" o JOIN "Store" st ON st."id"=o."storeId" AND st."companyId"=o."companyId" LEFT JOIN "Supplier" s ON s."id"=o."supplierId" LEFT JOIN "PurchaseOrderLine" l ON l."orderId"=o."id" WHERE o."companyId"=${companyId} AND o."status"<>'MERGED' AND o."createdAt">=${from} AND o."createdAt"<=${to} AND (${storeId}::text IS NULL OR o."storeId"=${storeId}) AND (${supplierId}::text IS NULL OR o."supplierId"=${supplierId}) AND (${status}='ALL' OR o."status"=${status}) AND (${text}::text IS NULL OR COALESCE(o."invoiceNumber",'') ILIKE ${text} OR COALESCE(o."description",'') ILIKE ${text} OR COALESCE(s."name",'') ILIKE ${text}) GROUP BY o."id",o."companyId",o."sourceDocumentId",s."name",st."name" ORDER BY o."updatedAt" DESC LIMIT 800`;
  const orders=rows.map(r=>({...r,lineCount:n(r.lineCount),totalNet:n(r.totalNet),totalVat:n(r.totalVat),totalGross:n(r.totalGross)}));const summary=orders.reduce((a,r)=>{a.count++;a.net=money2(a.net+r.totalNet);a.gross=money2(a.gross+r.totalGross);a[r.status]=(a[r.status]||0)+1;return a},{count:0,net:0,gross:0,NEW:0,FINAL:0,INVOICED:0});if(req.user.staffAccess===true)await requireStaffGrant(prisma,req.user,req.user.storeId,'invoices.read',{additionalModules:['INVENTORY']});res.json({from,to,stores,suppliers,orders,summary});
}catch(error){next(error)}});

router.post("/",async(req,res,next)=>{try{
  const body=z.object({storeId:z.string(),supplierId:z.string().optional().nullable(),invoiceNumber:z.string().trim().max(100).optional().nullable(),description:z.string().trim().max(300).optional().nullable()}).parse(req.body||{});
  const {companyId}=req.user,delegated=req.user.staffAccess===true;
  if(!delegated){
    if(!await store(companyId,body.storeId))return res.status(404).json({error:"Δεν βρέθηκε το κατάστημα."});
    if(body.supplierId&&!await supplier(companyId,body.supplierId))return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});
  }
  const orderId=id(),actor=req.user.fullName||"Χρήστης";
  await prisma.$transaction(async tx=>{
    if(delegated){
      await requireStaffAction(tx,req,body.storeId,"invoices.create");
      if(body.supplierId){
        const [currentSupplier]=await tx.$queryRaw`SELECT "id" FROM "Supplier" WHERE "id"=${body.supplierId} AND "companyId"=${companyId} AND "active"=true FOR SHARE`;
        if(!currentSupplier)throw Object.assign(new Error("Δεν βρέθηκε ο προμηθευτής."),{status:404});
      }
    }
    await tx.$executeRaw`INSERT INTO "PurchaseOrder" ("id","companyId","storeId","supplierId","invoiceNumber","description","createdByUserId","createdByName","updatedByName") VALUES (${orderId},${companyId},${body.storeId},${body.supplierId||null},${body.invoiceNumber||null},${body.description||null},${req.user.id},${actor},${actor})`;
    await writePurchaseAudit(tx,req,{storeId:body.storeId,eventType:"PURCHASE_ORDER_DRAFT_CREATED",details:{orderId,invoiceNumber:body.invoiceNumber||null,supplierId:body.supplierId||null,sourceType:"MANUAL"}});
  });
  res.status(201).json({id:orderId,status:"NEW"});
}catch(error){next(error)}});

const supplierCorrectionOptions=req=>({official:req.user.tokenType==="STORE_OPERATOR"&&req.query.official==="1",verify:(tx,storeId)=>requireStaffAction(tx,req,storeId,"invoices.correct-supplier")});

router.get("/:orderId/issuer-supplier-preview",async(req,res,next)=>{try{
  res.set("Cache-Control","no-store");
  res.json(await previewPosInvoiceSupplier(prisma,req.user,req.params.orderId,req.query));
}catch(error){next(error)}});
router.post("/:orderId/issuer-supplier",async(req,res,next)=>{try{
  res.set("Cache-Control","no-store");
  res.json(await commitPosInvoiceSupplier(prisma,req.user,req.params.orderId,req.body));
}catch(error){next(error)}});

router.get("/:orderId/supplier-correction-preview",async(req,res,next)=>{try{
  res.set("Cache-Control","no-store");res.json(await previewPurchaseSupplierCorrection(prisma,req.user,req.params.orderId,{storeId:String(req.query.storeId||""),supplierId:String(req.query.supplierId||"")},supplierCorrectionOptions(req)));
}catch(error){next(error)}});
router.post("/:orderId/supplier-correction",async(req,res,next)=>{try{
  res.json(await correctPurchaseSupplier(prisma,req.user,req.params.orderId,req.body,supplierCorrectionOptions(req)));
}catch(error){next(error)}});

router.post("/:orderId/archive",async(req,res,next)=>{try{
  const {companyId,tokenType,role,staffAccess}=req.user;
  const orderId=req.params.orderId;
  const delegated=staffAccess===true&&req.staffGrant?.capability==='invoices.archive';
  if(staffAccess===true&&!delegated)return res.sendStatus(403);
  const posAccess=req.posPurchaseOrderAccess;
  if(tokenType==="STORE_OPERATOR"?posAccess?.canArchivePurchaseInvoiceDraft!==true:!delegated&&!roles.has(role))return res.sendStatus(403);
  const {storeId}=z.object({storeId:z.string().min(1)}).parse(req.body||{});
  if(tokenType==="STORE_OPERATOR"&&(posAccess.companyId!==companyId||posAccess.storeId!==storeId))return res.sendStatus(403);
  if(!await store(companyId,storeId))return res.sendStatus(404);
  const result=await prisma.$transaction(async tx=>{
    if(delegated)await requireStaffAction(tx,req,storeId,'invoices.archive');
    await lockInvoiceStore(tx,companyId,storeId);
    const [found]=await tx.$queryRaw`SELECT "status","sourceDocumentId","awaitingInvoice","reopenVersion" FROM "PurchaseOrder"
      WHERE "id"=${orderId} AND "companyId"=${companyId} AND "storeId"=${storeId} FOR UPDATE`;
    if(!found)return 404;
    if(found.status==="ARCHIVED")return 200;
    if(found.status!=="NEW"||found.awaitingInvoice||Number(found.reopenVersion)>0)return 409;
    const [document]=await tx.$queryRaw`SELECT d."id",m."inboxId" FROM "PurchaseDocument" d
      JOIN "MyDataInboundDocument" m ON m."companyId"=d."companyId" AND m."storeId"=d."storeId"
        AND m."rawPayload"->>'mydataDraftDocumentId'=d."id" AND m."rawPayload"->>'mydataDraftOrderId'=${orderId}
      WHERE d."id"=${found.sourceDocumentId} AND d."companyId"=${companyId} AND d."storeId"=${storeId}
        AND d."purchaseOrderId"=${orderId} AND d."status"='DRAFT' AND d."paymentTransactionId" IS NULL
        AND NOT EXISTS (SELECT 1 FROM "PurchaseOrderPosting" p WHERE p."orderId"=${orderId})
      LIMIT 1 FOR UPDATE OF d`;
    if(!document)return 409;
    const allocationsTable=await tx.$queryRaw`SELECT to_regclass('public."SupplierPaymentAllocation"')::text AS name`;
    if(allocationsTable[0]?.name){
      const allocations=await tx.$queryRaw`SELECT 1 FROM "SupplierPaymentAllocation"
        WHERE "companyId"=${companyId} AND "purchaseDocumentId"=${document.id} LIMIT 1`;
      if(allocations.length)return 409;
    }
    await tx.$executeRaw`UPDATE "PurchaseOrder" SET "status"='ARCHIVED',"updatedAt"=NOW(),"updatedByName"=${req.user.fullName||"Χρήστης"} WHERE "id"=${orderId}`;
    await tx.$executeRaw`UPDATE "PurchaseDocument" SET "status"='ARCHIVED',"updatedAt"=NOW() WHERE "id"=${document.id}`;
    if(document.inboxId)await tx.$executeRaw`UPDATE "DocumentInbox" SET "status"='ARCHIVED',"updatedAt"=NOW()
      WHERE "id"=${document.inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
    await writePurchaseAudit(tx,req,{storeId,eventType:"PURCHASE_INVOICE_DRAFT_ARCHIVED",details:{orderId,documentId:document.id}});
    return 200;
  });
  if(result===409)return res.status(409).json({error:"Αρχειοθετούνται μόνο πρόχειρα myDATA χωρίς καταχώριση ή συνδεδεμένη πληρωμή."});
  if(result===404)return res.sendStatus(404);
  res.json({ok:true,status:"ARCHIVED"});
}catch(error){next(error)}});

router.patch("/:orderId",async(req,res,next)=>{try{
  const companyId=req.user.companyId,found=await order(companyId,req.params.orderId);if(!found)return res.status(404).json({error:"Δεν βρέθηκε η παραγγελία."});editable(found);
  const body=z.object({supplierId:z.string().optional().nullable(),invoiceNumber:z.string().trim().max(100).optional().nullable(),description:z.string().trim().max(300).optional().nullable(),status:z.enum(["NEW","FINAL","INVOICED"]).optional()}).parse(req.body||{});if(body.supplierId&&!await supplier(companyId,body.supplierId))return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});
  if(req.posPurchaseOrderAccess&&found.sourceType==="POS_OCR_DRAFT"&&found.supplierId&&body.supplierId&&body.supplierId!==found.supplierId)
    return res.status(403).json({error:"Χρησιμοποίησε την ενέργεια προμηθευτή του προχείρου.",code:"POS_INVOICE_SUPPLIER_REVIEW_REQUIRED"});
  if(Number(found.reopenVersion)>0)assertReopenedIdentity(found,body);
  if(body.status==="NEW"&&found.status!=="NEW")return res.status(409).json({error:"Χρησιμοποίησε την ελεγχόμενη επαναφορά για διόρθωση."});
  if(body.status==="INVOICED"&&found.status!=="FINAL")return res.status(409).json({error:"Η παραγγελία πρέπει πρώτα να οριστικοποιηθεί."});const actor=req.user.fullName||"Χρήστης";
  const after={supplierId:body.supplierId??found.supplierId,invoiceNumber:body.invoiceNumber??found.invoiceNumber,description:body.description??found.description,status:body.status??found.status};
  await prisma.$transaction(async tx=>{if(req.user?.staffAccess===true)await requireStaffOrderAction(tx,req,found.id,'invoices.edit');if(found.sourceType==="POS_OCR_DRAFT")await lockPurchaseSupplierMetadata(tx,found);if(Number(found.reopenVersion)>0)await lockEditablePurchaseOrder(tx,found);
    if(found.sourceType==="POS_OCR_DRAFT"&&body.supplierId&&body.supplierId!==found.supplierId){
      const locked=await tx.$queryRaw`SELECT "status","supplierId" FROM "PurchaseOrder" WHERE "id"=${found.id} AND "companyId"=${companyId} FOR UPDATE`;
      if(locked[0]?.status!=="NEW"||locked[0]?.supplierId!==found.supplierId)throw Object.assign(new Error("Το πρόχειρο άλλαξε. Ανανέωσε πριν διορθώσεις τον προμηθευτή."),{status:409});
      const documents=await tx.$queryRaw`SELECT "id","status","paymentTransactionId" FROM "PurchaseDocument" WHERE "id"=${found.sourceDocumentId} AND "companyId"=${companyId} AND "storeId"=${found.storeId} AND "purchaseOrderId"=${found.id} FOR UPDATE`;
      if(documents.length!==1||documents[0].status!=="DRAFT")throw Object.assign(new Error("Δεν βρέθηκε το συνδεδεμένο ενεργό παραστατικό POS."),{status:409});
      if(documents[0].paymentTransactionId)throw Object.assign(new Error("Το παραστατικό έχει συνδεδεμένη πληρωμή. Η διόρθωση προμηθευτή χρειάζεται έλεγχο της υπάρχουσας πληρωμής, χωρίς νέα χρέωση."),{status:409});
      await tx.$executeRaw`UPDATE "PurchaseDocument" SET "supplierId"=${body.supplierId},"updatedAt"=NOW() WHERE "id"=${documents[0].id} AND "companyId"=${companyId}`;
    }
    await tx.$executeRaw`UPDATE "PurchaseOrder" SET "supplierId"=COALESCE(${body.supplierId??null},"supplierId"),"invoiceNumber"=COALESCE(${body.invoiceNumber??null},"invoiceNumber"),"description"=COALESCE(${body.description??null},"description"),"status"=COALESCE(${body.status??null},"status"),"updatedByName"=${actor},"finalizedAt"=CASE WHEN ${body.status||null}='FINAL' THEN NOW() ELSE "finalizedAt" END,"invoicedAt"=CASE WHEN ${body.status||null}='INVOICED' THEN NOW() ELSE "invoicedAt" END,"updatedAt"=NOW() WHERE "id"=${found.id} AND "companyId"=${companyId}`;
    await writePurchaseAudit(tx,req,{storeId:found.storeId,eventType:"PURCHASE_ORDER_DRAFT_UPDATED",details:{orderId:found.id,before:{supplierId:found.supplierId,invoiceNumber:found.invoiceNumber,description:found.description,status:found.status},after}});
  });res.json({ok:true});
}catch(error){next(error)}});

function invoiceDisplayMarkup(line,isMyDataDraft){
  const savedMarkup=n(line.markupPercent);
  const retail=n(line.currentSalePrice);
  if(!isMyDataDraft || !line.productId || line.gift || savedMarkup!==0 ||
    n(line.proposedSalePrice)!==0 || retail<=0 || n(line.quantity)<=0 ||
    (line.invoiceUnit==="PACKAGE" && n(line.stockUnitsPerInvoiceUnit)<=0))return savedMarkup;
  const {grossUnit}=calc(line);
  return grossUnit>0 ? (retail/grossUnit-1)*100 : savedMarkup;
}

// Products without retail get no margin check. For them, read the piece cost of
// the last approved purchase of the same product in the same store, so a
// carton posted as one piece is still flagged (PACK-REPAIR-01, 21/12/2026).
async function withPreviousPieceCost(db,found,rows,companyId){
  const ids=[...new Set(rows.filter(r=>r.productId&&!r.gift&&!(n(r.currentSalePrice)>0)&&!(n(r.proposedSalePrice)>0)).map(r=>r.productId))];
  if(!ids.length)return rows;
  const previous=await db.$queryRaw`SELECT DISTINCT ON (l."productId") l."productId",
      (l."netAmount"+COALESCE(l."exciseTotal",0))/NULLIF(l."quantity"*CASE WHEN l."invoiceUnit"='PACKAGE' THEN GREATEST(COALESCE(l."stockUnitsPerInvoiceUnit",1),1) ELSE 1 END,0) AS "pieceCost"
    FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id"=l."orderId"
    WHERE o."companyId"=${companyId} AND o."storeId"=${found.storeId} AND o."id"<>${found.id}
      AND o."status" IN ('FINAL','INVOICED','ARCHIVED') AND l."productId"=ANY(${ids}::text[])
      AND COALESCE(l."gift",false)=false AND l."quantity">0 AND l."netAmount">0
    ORDER BY l."productId",COALESCE(o."invoicedAt",o."finalizedAt",o."updatedAt") DESC`;
  const cost=new Map(previous.map(r=>[r.productId,n(r.pieceCost)]));
  return rows.map(r=>cost.get(r.productId)>0?{...r,previousPieceCost:cost.get(r.productId)}:r);
}

async function readOrderDetail(db,found,companyId,req){
  if(found.sourceDocumentId){
    const [document]=await db.$queryRaw`SELECT "documentDate"::date::text AS "invoiceIssueDate"
      FROM "PurchaseDocument" WHERE "id"=${found.sourceDocumentId}
        AND "companyId"=${companyId} AND "storeId"=${found.storeId}`;
    found.invoiceIssueDate=document?.invoiceIssueDate??null;
  }
  const rows=await db.$queryRaw`SELECT l.*,p."name" AS "productName",p."sku",COALESCE(sp."salePrice",p."salePrice") AS "currentSalePrice",p."vatRate" AS "productVatRate",CASE WHEN sp."vatDepartmentIdOverride" IS NULL THEN p."vatRate" ELSE margin_vd."vatRate" END AS "marginVatRate",margin_doc."documentType" AS "marginDocumentType",COALESCE(sp."categoryIdOverride",p."categoryId") AS "categoryId",CASE WHEN sp."categoryIdOverride" IS NULL THEN p."subcategoryId" ELSE sp."subcategoryIdOverride" END AS "subcategoryId",COALESCE(sp."vatDepartmentIdOverride",p."vatDepartmentId") AS "vatDepartmentId",c."name" AS "categoryName",sp."currentStock",(SELECT b."barcode" FROM "ProductBarcode" b WHERE b."productId"=p."id" ORDER BY b."createdAt" LIMIT 1) AS "primaryBarcode" FROM "PurchaseOrderLine" l LEFT JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=${companyId} LEFT JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${found.storeId} LEFT JOIN "ManagementVatDepartment" margin_vd ON margin_vd."id"=sp."vatDepartmentIdOverride" AND margin_vd."companyId"=${companyId} LEFT JOIN "PurchaseDocument" margin_doc ON margin_doc."id"=${found.sourceDocumentId||null} AND margin_doc."companyId"=${companyId} AND margin_doc."storeId"=${found.storeId} LEFT JOIN "ProductCategory" c ON c."id"=COALESCE(sp."categoryIdOverride",p."categoryId") WHERE l."orderId"=${found.id} ORDER BY COALESCE(l."ocrSequence",l."ocrLineIndex",2147483647),l."createdAt",l."id"`;
  const isMyDataDraft=found.status==="NEW" && /^myDATA\s*•\s*MARK\b/i.test(found.description||"");
  const lines=rows.map(r=>({...r,quantity:n(r.quantity),unitCost:n(r.unitCost),stockUnitsPerInvoiceUnit:r.invoiceUnit==="PACKAGE"&&r.stockUnitsPerInvoiceUnit!=null&&n(r.stockUnitsPerInvoiceUnit)===0?0:Math.max(1,n(r.stockUnitsPerInvoiceUnit)||1),discount1:n(r.discount1),discount2:n(r.discount2),discount3:n(r.discount3),exciseTotal:n(r.exciseTotal),vatRate:n(r.vatRate),initialUnitCost:n(r.initialUnitCost),markupPercent:invoiceDisplayMarkup(r,isMyDataDraft),proposedSalePrice:n(r.proposedSalePrice),netAmount:n(r.netAmount),vatAmount:n(r.vatAmount),grossAmount:n(r.grossAmount),currentSalePrice:n(r.currentSalePrice),currentStock:n(r.currentStock),gift:Boolean(r.gift)}));const totals=lines.reduce((a,r)=>{a.quantity+=r.quantity;a.net=money2(a.net+money2(r.netAmount+r.exciseTotal));a.vat+=r.vatAmount;a.gross+=r.grossAmount;return a},{quantity:0,net:0,vat:0,gross:0});if(req.user.staffAccess===true)await requireStaffGrant(db,req.user,found.storeId,'invoices.read',{additionalModules:['INVENTORY']});if(!found.supplierId&&/^myDATA\s*•\s*MARK\b/i.test(found.description||"")){
    const [source]=await db.$queryRaw`SELECT m."rawPayload"->>'xml' AS xml,m."issuerVat" FROM "MyDataInboundDocument" m WHERE m."companyId"=${companyId} AND m."storeId"=${found.storeId} AND m."rawPayload"->>'mydataDraftOrderId'=${found.id} LIMIT 1`;
    if(source){
      found.mydataIssuerName=source.xml?invoiceIssuerName(source.xml)?.slice(0,250)||null:null;
      found.mydataIssuerVat=/^\d{9}$/.test(source.issuerVat||"")?source.issuerVat:null;
    }
  }
  const mydataPrintedEconomics=found.status==="NEW"&&found.sourceType==="POS_OCR_DRAFT"
    ?await readMyDataPrintedEconomicsReview(db,{companyId,storeId:found.storeId,orderId:found.id}):null;
  const mydataSourceStoreAllowed=[req.user.storeId,req.user.supportContext?.storeId]
    .every(storeId=>!storeId||storeId===found.storeId);
  const mydataLinePreview=!rows.length&&isMyDataDraft&&found.sourceType==="POS_OCR_DRAFT"
    &&mydataSourceStoreAllowed&&req.user.tokenType!=="STORE_OPERATOR"
    ?await readMyDataDraftSourceLines(db,{companyId,storeId:found.storeId,orderId:found.id}):null;
  const comparedRows=await withPreviousPieceCost(db,found,rows,companyId);
  const costJumpWarnings=invoiceCostJumpWarnings({order:found,lines:comparedRows}),packHintWarnings=invoicePackHintWarnings({order:found,lines:comparedRows});
  // Only while the invoice can still change: a posted one is history.
  const cardChangeWarnings=found.status==="NEW"||found.status==="FINAL"&&found.awaitingInvoice
    ?await readSupplierCardChanges(db,{companyId,supplierId:found.supplierId,orderId:found.id,lines:rows}):[];
  const cardVatWarnings=found.status==="NEW"||found.status==="FINAL"&&found.awaitingInvoice
    ?await readInvoiceCardVat(db,{companyId,storeId:found.storeId,order:found,lines:rows}):[];
  return {order:found,lines,totals,marginWarnings:invoiceMarginWarnings({order:found,lines:rows}),costJumpWarnings,packHintWarnings,cardChangeWarnings,cardVatWarnings,...(mydataPrintedEconomics?{mydataPrintedEconomics}:{}),...(mydataLinePreview?{mydataLinePreview}:{})};
}

export async function readPurchaseOrderInspection(db,actor,storeId,orderId,{now=new Date()}={}){
  const companyId=actor?.companyId;
  if(typeof orderId!=="string"||!orderId||orderId.trim()!==orderId||orderId.length>160||/[\u0000-\u001f\u007f]/.test(orderId))throw Object.assign(new Error("Μη έγκυρη αγορά."),{status:400});
  return db.$transaction(async tx=>{
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '8000ms'");
    await authorizeMonthlyInvoiceAuditInTransaction(tx,actor,storeId,now);
    const records=await tx.$queryRaw`SELECT o.*,s."name" AS "supplierName",st."name" AS "storeName" FROM "PurchaseOrder" o JOIN "Store" st ON st."id"=o."storeId" AND st."companyId"=o."companyId" LEFT JOIN "Supplier" s ON s."id"=o."supplierId" AND s."companyId"=o."companyId" WHERE o."id"=${orderId} AND o."companyId"=${companyId} AND o."storeId"=${storeId} LIMIT 2`;
    if(records.length!==1)throw Object.assign(new Error("Δεν βρέθηκε αγορά στο επιλεγμένο κατάστημα."),{status:404});
    return {...await readOrderDetail(tx,records[0],companyId,{user:actor}),readOnly:true,navigationOnly:true};
  },{isolationLevel:'RepeatableRead',maxWait:2000,timeout:30000});
}

// Mounted before the legacy alias/posting routers, whose middleware bootstraps
// tables even for GET. The inspection must never enter that writer pipeline.
export function purchaseOrderInspectionAdmission(req,res,next){
  if(!Object.hasOwn(req.query,'inspection'))return next('route');
  if(req.query.inspection!=="true"||Object.keys(req.query).some(key=>!['inspection','storeId'].includes(key))||typeof req.query.storeId!=="string"||!req.query.storeId||req.query.storeId.trim()!==req.query.storeId||req.query.storeId.length>160||/[\u0000-\u001f\u007f]/.test(req.query.storeId))return res.status(400).json({error:"Μη έγκυρη προβολή αγοράς."});
  next();
}
export function createPurchaseOrderInspectionHandler(db){
  return async(req,res,next)=>{try{
    res.set('Cache-Control','no-store');
    res.json(await readPurchaseOrderInspection(db,req.user,req.query.storeId,req.params.orderId));
  }catch(error){next(error)}};
}

router.get("/:orderId/detail",async(req,res,next)=>{try{
  const companyId=req.user.companyId;
  if(req.invoiceInspectionStoreId){
    const result=await readPurchaseOrderInspection(prisma,req.user,req.invoiceInspectionStoreId,req.params.orderId);
    res.set('Cache-Control','no-store');return res.json(result);
  }
  if(Object.hasOwn(req.query,'marginCheck')){
    const query=z.object({marginCheck:z.literal('true'),storeId:z.string().min(1).max(160)}).strict().parse(req.query);
    if(req.user.storeId&&req.user.storeId!==query.storeId||req.posPurchaseOrderAccess&&req.posPurchaseOrderAccess.storeId!==query.storeId)return res.sendStatus(403);
    const result=await prisma.$transaction(async tx=>{
      // Delegated reads recheck the live grant with SELECT FOR SHARE in this snapshot.
      if(req.user.staffAccess!==true)await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout='5000ms'");
      const records=await tx.$queryRaw`SELECT o.*,s."name" AS "supplierName",st."name" AS "storeName" FROM "PurchaseOrder" o JOIN "Store" st ON st."id"=o."storeId" AND st."companyId"=o."companyId" LEFT JOIN "Supplier" s ON s."id"=o."supplierId" AND s."companyId"=o."companyId" WHERE o."id"=${req.params.orderId} AND o."companyId"=${companyId} AND o."storeId"=${query.storeId} LIMIT 1`;
      if(!records[0])throw Object.assign(Error('Δεν βρέθηκε στο επιλεγμένο κατάστημα.'),{status:404});return readOrderDetail(tx,records[0],companyId,req);
    },{isolationLevel:'RepeatableRead',maxWait:2000,timeout:8000});res.set('Cache-Control','private, no-store');return res.json(result);
  }
  const found=await order(companyId,req.params.orderId);if(!found)return res.status(404).json({error:"Δεν βρέθηκε η παραγγελία."});
  if(req.user.staffAccess===true){if(found.storeId!==req.user.storeId)return res.status(404).json({error:'Δεν βρέθηκε στο επιλεγμένο κατάστημα.'});}else await repairPosOcrDisplayEconomics(found);
  res.json(await readOrderDetail(prisma,found,companyId,req));
}catch(error){next(error)}});

// "Yes, this card is right": the same supplier code and card stop warning.
router.post("/:orderId/card-changes/accept",async(req,res,next)=>{try{
  const body=z.object({lineIds:z.array(z.string().min(1).max(180)).min(1).max(500)}).strict().parse(req.body||{});
  const found=await order(req.user.companyId,req.params.orderId);
  if(!found||(req.user.storeId&&req.user.storeId!==found.storeId)||(req.posPurchaseOrderAccess&&req.posPurchaseOrderAccess.storeId!==found.storeId))return res.status(404).json({error:"Δεν βρέθηκε η παραγγελία."});
  const accepted=await prisma.$transaction(async tx=>{
    const lines=await tx.$queryRaw`SELECT l."id",l."productId",l."supplierCode",l."description",p."name" AS "productName" FROM "PurchaseOrderLine" l LEFT JOIN "Product" p ON p."id"=l."productId" WHERE l."orderId"=${found.id}`;
    return acceptSupplierCardChanges(tx,{companyId:req.user.companyId,storeId:found.storeId,supplierId:found.supplierId,orderId:found.id,lines,lineIds:body.lineIds,user:req.user});
  });
  res.json({ok:true,accepted});
}catch(error){next(error)}});

// "Yes, the VAT of this card is right": the same item with the same two rates stops warning in this store.
router.post("/:orderId/card-vat/accept",async(req,res,next)=>{try{
  const body=z.object({lineIds:z.array(z.string().min(1).max(180)).min(1).max(500)}).strict().parse(req.body||{});
  const companyId=req.user.companyId,found=await order(companyId,req.params.orderId);
  if(!found||(req.user.storeId&&req.user.storeId!==found.storeId)||(req.posPurchaseOrderAccess&&req.posPurchaseOrderAccess.storeId!==found.storeId))return res.status(404).json({error:"Δεν βρέθηκε η παραγγελία."});
  const accepted=await prisma.$transaction(async tx=>acceptInvoiceCardVat(tx,{companyId,storeId:found.storeId,order:found,
    lines:await readCardVatLines(tx,{companyId,storeId:found.storeId,orderId:found.id}),lineIds:body.lineIds,user:req.user}));
  res.json({ok:true,accepted});
}catch(error){next(error)}});

router.post("/:orderId/saved-mappings",async(req,res,next)=>{try{
  const {storeId, confirmed}=z.object({storeId:z.string().min(1),confirmed:z.array(z.object({id:z.string(),productId:z.string(),invoiceUnit:z.enum(["PACKAGE","PIECE"]),stockUnitsPerInvoiceUnit:z.number().int().min(1).max(10000)})).min(1).max(1000).optional()}).strict().parse(req.body);
  const companyId=req.user.companyId,found=await order(companyId,req.params.orderId);
  if(!found||found.storeId!==storeId||req.user.storeId&&req.user.storeId!==storeId)return res.sendStatus(404);
  if(req.posPurchaseOrderAccess||req.user.tokenType==="STORE_OPERATOR")return res.sendStatus(403);
  const result=await prisma.$transaction(async tx=>{
    if(req.user.staffAccess===true)await requireStaffOrderAction(tx,req,found.id,'invoices.edit');
    if(found.status!=="NEW"||found.awaitingInvoice||!found.supplierId||Number(found.reopenVersion))throw purchaseBatchError(409,"Η αγορά δεν είναι επεξεργάσιμο πρόχειρο με προμηθευτή.");
    await lockPurchaseSupplierMetadata(tx,found);
    const lines=await tx.$queryRaw`SELECT "id","supplierCode","description","productId","invoiceUnit","stockUnitsPerInvoiceUnit","quantity","grossAmount" AS "grossValue" FROM "PurchaseOrderLine"
      WHERE "orderId"=${found.id} AND NULLIF("supplierCode",'') IS NOT NULL
      AND COALESCE("ocrLineType",'PRODUCT')='PRODUCT' AND "printedMeasureUnit" IS NULL AND "stockMeasureUnit" IS NULL
      ORDER BY "id" LIMIT 1001 FOR UPDATE`;
    if(lines.length>1000)throw purchaseBatchError(409,"Το πρόχειρο υπερβαίνει τις 1.000 εκκρεμείς γραμμές.");
    const supplierCodes=[...new Set(lines.map(line=>line.supplierCode))];
    const mappings=await readConfirmedInvoiceMappings(tx,{companyId,storeId,supplierId:found.supplierId,supplierCodes});
    const matches=lines.flatMap(line=>{
      const mapping=mappings.get(line.supplierCode);
      const pack=Number(mapping?.unitsPerPackage);
      // 23/12/2026: κιβώτιο που ο προμηθευτής δήλωσε «τεμάχιο» → κιβώτιο × N, όταν το δείχνει η λιανική.
      if(isExciseChargeLine(line))return [];
      const pieceBox=line.invoiceUnit!=="PACKAGE"&&Number(line.stockUnitsPerInvoiceUnit)===1&&(!line.productId||line.productId===mapping?.productId)
        ?pieceLinePackSize(line,mapping):null;
      const unit=line.invoiceUnit==="PACKAGE"||pieceBox?"PACKAGE":"PIECE";
      const units=pieceBox||(unit==="PACKAGE"&&Number.isInteger(pack)&&pack>0&&pack<=10000?pack:1);
      const needsProduct=!line.productId;
      const needsUnits=unit==="PACKAGE"&&units>1&&(Number(line.stockUnitsPerInvoiceUnit)!==units||line.invoiceUnit!=="PACKAGE");
      return mapping?.productId&&(!line.productId||line.productId===mapping.productId)&&(needsProduct||needsUnits)
        ?[{...line,grossValue:undefined,currentInvoiceUnit:line.invoiceUnit||"PIECE",productId:mapping.productId,invoiceUnit:unit,stockUnitsPerInvoiceUnit:units,stockQuantity:Number(line.quantity)*units}]:[];
    });
    if(!confirmed){
      if(!matches.length)return {matches};
      const productIds=[...new Set(matches.map(line=>line.productId))];
      const products=await tx.$queryRaw`SELECT "id","name" FROM "Product" WHERE "companyId"=${companyId} AND "id"=ANY(${productIds}::text[])`;
      const names=new Map(products.map(product=>[product.id,product.name]));
      return {matches:matches.map(line=>({...line,productName:names.get(line.productId)}))};
    }
    const byId=new Map(matches.map(line=>[line.id,line]));
    if(new Set(confirmed.map(line=>line.id)).size!==confirmed.length||confirmed.some(line=>{const current=byId.get(line.id);return !current||current.productId!==line.productId||current.invoiceUnit!==line.invoiceUnit||current.stockUnitsPerInvoiceUnit!==line.stockUnitsPerInvoiceUnit;}))
      throw purchaseBatchError(409,"Οι αντιστοιχίσεις άλλαξαν. Άνοιξε ξανά την προεπισκόπηση.");
    for(const line of confirmed)await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "productId"=${line.productId},
      "invoiceUnit"=${line.invoiceUnit},"stockUnitsPerInvoiceUnit"=${line.stockUnitsPerInvoiceUnit},
      "resolutionStatus"=CASE WHEN NULLIF("ocrReviewReasons",'') IS NULL THEN 'MATCHED' ELSE "resolutionStatus" END,
      "updatedAt"=NOW() WHERE "id"=${line.id} AND "orderId"=${found.id}
      AND ("productId" IS NULL OR "productId"=${line.productId}) AND COALESCE("invoiceUnit",'PIECE')=${byId.get(line.id).currentInvoiceUnit}`;
    await tx.$executeRaw`UPDATE "PurchaseOrder" SET "updatedAt"=NOW() WHERE "id"=${found.id}`;
    await writePurchaseAudit(tx,req,{storeId,eventType:"PURCHASE_SAVED_MAPPINGS_APPLIED",details:{orderId:found.id,supplierId:found.supplierId,lines:confirmed}});
    return {applied:confirmed.length};
  });
  res.json(result);
}catch(error){next(error)}});

router.post("/:orderId/reconcile-ocr-total",async(req,res,next)=>{try{
  if(req.user.staffAccess===true&&req.body?.confirmed!==true)return res.status(400).json({error:"Επιβεβαίωσε τον έλεγχο του συνόλου OCR."});
  const companyId=req.user.companyId,found=await order(companyId,req.params.orderId);if(!found)return res.status(404).json({error:"Δεν βρέθηκε η παραγγελία."});editable(found);
  if(found.sourceType!=="POS_OCR_DRAFT"||!found.sourceDocumentId)return res.json({ok:true,repaired:false,reason:"NOT_POS_OCR_DRAFT"});
  const result=await prisma.$transaction(async tx=>{if(req.user?.staffAccess===true)await requireStaffOrderAction(tx,req,found.id,'invoices.edit');if(Number(found.reopenVersion)>0||found.sourceType==="POS_OCR_DRAFT"&&found.status==="NEW")await lockEditablePurchaseOrder(tx,found);
    const documents=await tx.$queryRaw`SELECT "id","totalGross" FROM "PurchaseDocument" WHERE "id"=${found.sourceDocumentId} AND "companyId"=${companyId} AND "storeId"=${found.storeId} AND "status"='DRAFT' LIMIT 1 FOR UPDATE`;
    if(!documents[0])return {repaired:false,reason:"DOCUMENT_NOT_EDITABLE"};
    const totals=await tx.$queryRaw`SELECT COALESCE(SUM("netAmount"),0) AS "net",COALESCE(SUM("exciseTotal"),0) AS "excise",COALESCE(SUM("grossAmount"),0) AS "gross" FROM "PurchaseOrderLine" WHERE "orderId"=${found.id}`;
    if(n(totals[0]?.excise)>0)return {repaired:false,reason:"EXCISE_REQUIRES_REVIEW"};
    const headerTotal=n(documents[0].totalGross),netTotal=n(totals[0]?.net),grossTotal=n(totals[0]?.gross);
    if(headerTotal<=0||Math.abs(headerTotal-netTotal)>0.05||Math.abs(headerTotal-grossTotal)<=0.05)return {repaired:false,reason:"NO_SAFE_HEADER_MATCH",headerTotal,netTotal,grossTotal};
    const changed=await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "vatRate"=0,"vatAmount"=0,"grossAmount"="netAmount","updatedAt"=NOW() WHERE "orderId"=${found.id}`;
    const marker=`Αυτόματη συμφωνία OCR με σύνολο τιμολογίου ${headerTotal.toFixed(2)} €`;
    await tx.$executeRaw`UPDATE "PurchaseOrder" SET "description"=CASE WHEN COALESCE("description",'') LIKE ${`%${marker}%`} THEN "description" ELSE CONCAT_WS(' • ',NULLIF("description",''),${marker}) END,"updatedAt"=NOW() WHERE "id"=${found.id} AND "companyId"=${companyId}`;
    await tx.$executeRaw`UPDATE "PurchaseDocument" SET "totalNet"=${netTotal},"totalVat"=0,"updatedAt"=NOW() WHERE "id"=${found.sourceDocumentId} AND "companyId"=${companyId} AND "storeId"=${found.storeId}`;
    await writePurchaseAudit(tx,req,{storeId:found.storeId,eventType:"PURCHASE_OCR_TOTAL_RECONCILED",details:{orderId:found.id,documentId:found.sourceDocumentId,changed:Number(changed),headerTotal,grossTotalBefore:grossTotal,grossTotalAfter:netTotal}});
    return {repaired:true,changed:Number(changed),headerTotal,netTotal,grossTotalBefore:grossTotal,grossTotalAfter:netTotal};
  });
  res.json({ok:true,...result});
}catch(error){next(error)}});

function purchaseBatchError(status,message){
  return Object.assign(new Error(message),{status});
}
async function withPurchaseLineEdits(req,found,action){
  return prisma.$transaction(async tx=>{
    if(req.user?.staffAccess===true)await requireStaffOrderAction(tx,req,found.id,'invoices.edit');
    if(Number(found.reopenVersion)>0||found.sourceType==="POS_OCR_DRAFT"&&found.status==="NEW")await lockEditablePurchaseOrder(tx,found);
    return action(tx);
  });
}
async function addPurchaseLine(tx,req,found,body){
  if(body.productId&&isExciseChargeLine(body))throw purchaseBatchError(400,EXCISE_LINE_MESSAGE);
  body=measuredPurchaseLineInput(body);
  const companyId=found.companyId;const p=body.productId?await product(companyId,body.productId,tx):null;if(body.productId&&!p)throw purchaseBatchError(404,"Δεν βρέθηκε το προϊόν.");const rounded=purchasePrintedRounding(found,body,{},calc({...body,vatRate:body.vatRate??p?.vatRate??24,proposedSalePrice:body.proposedSalePrice??p?.salePrice??0,calculateFrom:body.calculateFrom||"NONE"})),c=rounded.calculated;assertInvoiceMarkup(c.markupPercent,c.grossUnit);const lineId=id();
  const created={...body,...c,id:lineId,description:body.description||p?.name||"Είδος",invoiceUnit:body.invoiceUnit||"PIECE",stockUnitsPerInvoiceUnit:body.invoiceUnit==="PACKAGE"?body.stockUnitsPerInvoiceUnit||1:1};
  assertPackFactor({description:created.description,quantity:c.quantity??body.quantity,factor:created.stockUnitsPerInvoiceUnit,invoiceUnit:created.invoiceUnit,confirmed:body.packFactorConfirmed,netAmount:c.netAmount,salePrice:c.proposedSalePrice||p?.salePrice});
  await tx.$executeRaw`INSERT INTO "PurchaseOrderLine" ("id","orderId","productId","supplierCode","description","quantity","unitCost","invoiceUnit","stockUnitsPerInvoiceUnit","discount1","discount2","discount3","exciseTotal","vatRate","gift","initialUnitCost","markupPercent","proposedSalePrice","netAmount","vatAmount","grossAmount") VALUES (${lineId},${found.id},${body.productId||null},${body.supplierCode||null},${created.description},${c.quantity},${c.unitCost},${created.invoiceUnit},${created.stockUnitsPerInvoiceUnit},${c.discount1},${c.discount2},${c.discount3},${c.exciseTotal},${c.vatRate},${body.gift||false},${c.unitCost},${c.markupPercent},${c.proposedSalePrice},${c.netAmount},${c.vatAmount},${c.grossAmount})`;if(rounded.rawText)await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "ocrRawText"=${rounded.rawText} WHERE "id"=${lineId}`;await writePurchaseAudit(tx,req,{storeId:found.storeId,eventType:"PURCHASE_ORDER_LINE_ADDED",details:{orderId:found.id,lineId,invoiceNumber:found.invoiceNumber,line:auditLineState(created)}})
  if(body.printedMeasureUnit)await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "printedMeasureUnit"=${body.printedMeasureUnit},"stockMeasureUnit"=${body.stockMeasureUnit} WHERE "id"=${lineId}`;
  return {id:lineId,...c};
}
async function patchPurchaseLine(tx,req,found,current,body,{allowDelegatedTaxonomy=false}={}){
  // 23/12/2026: γραμμή ΕΦΚ δεν αντιστοιχίζεται σε είδος (το ποσό της πάει στο «ΕΦΚ» των ειδών που αφορά).
  if(body.productId&&isExciseChargeLine({description:body.description??current.description,supplierCode:body.supplierCode??current.supplierCode}))throw purchaseBatchError(400,EXCISE_LINE_MESSAGE);
  if(body.productId&&current.printedMeasureUnit&&(!current.stockMeasureUnit||!current.productId)){
    const [card]=await tx.$queryRaw`SELECT p."unit" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${found.storeId} AND sp."active"=true
      WHERE p."id"=${body.productId} AND p."companyId"=${found.companyId} AND p."active"=true LIMIT 1`;
    if(!card)throw purchaseBatchError(404,"Δεν βρέθηκε ενεργό είδος στο κατάστημα.");
    body=resolvePendingMeasuredLine(body,current,card);
  }
  body=measuredPurchaseLineInput(body,current);
  if(body.productTaxonomy&&(req.user?.staffAccess===true&&!allowDelegatedTaxonomy||req.user?.tokenType==="STORE_OPERATOR"&&!req.posPurchaseOrderAccess?.canEditProductTaxonomy))throw purchaseBatchError(403,"Δεν έχεις δικαίωμα αλλαγής στοιχείων είδους.");
  const companyId=found.companyId;if(body.productId&&!await product(companyId,body.productId,tx))throw purchaseBatchError(404,"Δεν βρέθηκε το προϊόν.");const rounded=purchasePrintedRounding(found,body,current,calc(body,current)),c=rounded.calculated;
  if(body.markupPercent!==undefined||body.proposedSalePrice!==undefined)assertInvoiceMarkup(c.markupPercent,c.grossUnit);
  if(current.invoiceUnit==="PACKAGE"&&current.stockUnitsPerInvoiceUnit!=null&&n(current.stockUnitsPerInvoiceUnit)===0&&body.stockUnitsPerInvoiceUnit==null&&body.invoiceUnit!=="PIECE"){
    throw purchaseBatchError(409,"Επιβεβαίωσε τα τεμάχια ανά κιβώτιο πριν αποθηκεύσεις τη γραμμή.");
  }
  const invoiceUnit=body.invoiceUnit??current.invoiceUnit??"PIECE",stockUnitsPerInvoiceUnit=invoiceUnit==="PACKAGE"?Math.max(1,n(body.stockUnitsPerInvoiceUnit??current.stockUnitsPerInvoiceUnit??1)):1;
  const corrected={...current,...body,...c,invoiceUnit,stockUnitsPerInvoiceUnit,productId:body.productId??current.productId,supplierCode:body.supplierCode??current.supplierCode,description:body.description??current.description};
  // 22/12/2026: μόνο όταν αλλάζει συντελεστής/ποσότητα/μονάδα, ώστε παλιές γραμμές να διορθώνονται ελεύθερα σε άλλα πεδία.
  if(body.stockUnitsPerInvoiceUnit!==undefined||body.quantity!==undefined||body.invoiceUnit!==undefined)assertPackFactor({description:corrected.description,quantity:c.quantity??corrected.quantity,factor:stockUnitsPerInvoiceUnit,invoiceUnit,confirmed:body.packFactorConfirmed,netAmount:c.netAmount,salePrice:c.proposedSalePrice});
  let centralLearning={learned:false,scope:"COMPANY"};
  const storeMappingConfirmed=Boolean(!body.printedMeasureUnit&&req.user.staffAccess===true&&found.supplierId&&corrected.supplierCode&&corrected.productId
    &&(body.productId||body.supplierCode!==undefined||body.stockUnitsPerInvoiceUnit!==undefined));
  let taxonomyChange;if(body.productTaxonomy){await lockEditablePurchaseOrder(tx,found);taxonomyChange=await saveInvoiceStoreTaxonomy(tx,{companyId,storeId:found.storeId,productId:corrected.productId,values:body.productTaxonomy});}
  const productRenamed=body.renameProduct===true?await renameCardFromInvoiceLine(tx,req,{companyId,storeId:found.storeId,productId:corrected.productId,name:body.description}):null;
  await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "productId"=COALESCE(${body.productId??null},"productId"),"supplierCode"=COALESCE(${body.supplierCode??null},"supplierCode"),"description"=COALESCE(${body.description??null},"description"),"quantity"=${c.quantity},"unitCost"=${c.unitCost},"invoiceUnit"=${invoiceUnit},"stockUnitsPerInvoiceUnit"=${stockUnitsPerInvoiceUnit},"discount1"=${c.discount1},"discount2"=${c.discount2},"discount3"=${c.discount3},"exciseTotal"=${c.exciseTotal},"vatRate"=${c.vatRate},"gift"=COALESCE(${body.gift??null},"gift"),"markupPercent"=${c.markupPercent},"proposedSalePrice"=${c.proposedSalePrice},"netAmount"=${c.netAmount},"vatAmount"=${c.vatAmount},"grossAmount"=${c.grossAmount},"resolutionStatus"='MATCHED',"ocrReviewReasons"=NULL,"updatedAt"=NOW() WHERE "id"=${current.id}`;if((current.ocrRawText||null)!==rounded.rawText)await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "ocrRawText"=${rounded.rawText} WHERE "id"=${current.id}`;const learned=body.printedMeasureUnit||req.user.staffAccess===true?false:await learnConfirmedLineCorrection(tx,{companyId,supplierId:found.supplierId,line:corrected,actor:req.user});centralLearning=body.printedMeasureUnit?{learned:false,reason:'MEASURED_LINE'}:req.user.staffAccess===true?{learned:false,reason:'STAFF_STORE_ONLY'}:await learnCentralInvoiceCorrection(tx,{actor:req.user,companyId,supplierId:found.supplierId,line:corrected});await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${id()},${companyId},${found.storeId},${req.user.operatorId||null},${req.user.id},'INVOICE_LINE_CORRECTED',${JSON.stringify({orderId:found.id,lineId:current.id,invoiceNumber:found.invoiceNumber,supplierId:found.supplierId,before:auditLineState(current),after:auditLineState(corrected),taxonomyChange,...(productRenamed?{productRenamed}:{}),storeMappingConfirmed,supplierMappingLearned:learned,centralLearning,stockChanged:false})}::jsonb)`;
  if(body.printedMeasureUnit)await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "printedMeasureUnit"=${body.printedMeasureUnit},"stockMeasureUnit"=${body.stockMeasureUnit} WHERE "id"=${current.id}`;
  else if(body.clearMeasureUnits===true)await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "printedMeasureUnit"=NULL,"stockMeasureUnit"=NULL WHERE "id"=${current.id}`;
  return {ok:true,...c,invoiceUnit,stockUnitsPerInvoiceUnit,stockQuantity:c.quantity*stockUnitsPerInvoiceUnit,mappingLearned:learned,centralLearning,...(productRenamed?{productRenamed}:{})};
}
async function deletePurchaseLine(tx,req,found,current){
  // The draft document keeps a trigger-synced copy of each order line; remove it
  // too, or the draft document keeps orphan rows that block later refills.
  // purchaseOrderLineId is added by the startup bootstrap, so read it via jsonb.
  await tx.$executeRaw`DELETE FROM "PurchaseDocumentLine" dl USING "PurchaseOrder" o,"PurchaseDocument" d WHERE o."id"=${found.id} AND d."id"=to_jsonb(o)->>'sourceDocumentId' AND d."status"='DRAFT' AND dl."purchaseDocumentId"=d."id" AND to_jsonb(dl)->>'purchaseOrderLineId'=${current.id}`;
  await tx.$executeRaw`DELETE FROM "PurchaseOrderLine" WHERE "id"=${current.id}`;await writePurchaseAudit(tx,req,{storeId:found.storeId,eventType:"PURCHASE_ORDER_LINE_DELETED",details:{orderId:found.id,lineId:current.id,invoiceNumber:found.invoiceNumber,line:auditLineState(current)}})
}

router.post("/:orderId/lines",async(req,res,next)=>{try{
  const found=await order(req.user.companyId,req.params.orderId);
  if(!found)throw purchaseBatchError(404,"Δεν βρέθηκε η παραγγελία.");
  editable(found);
  const body=lineSchema.parse(req.body||{});
  res.status(201).json(await withPurchaseLineEdits(req,found,tx=>addPurchaseLine(tx,req,found,body)));
}catch(error){next(error)}});

router.patch("/:orderId/lines/:lineId",async(req,res,next)=>{try{
  const companyId=req.user.companyId,found=await order(companyId,req.params.orderId),current=await line(companyId,req.params.lineId);
  if(!found||!current||current.orderId!==found.id)throw purchaseBatchError(404,"Δεν βρέθηκε η γραμμή παραγγελίας.");
  editable(found);
  const body=lineSchema.partial().extend({renameProduct:z.boolean().optional()}).parse(req.body||{});
  res.json(await withPurchaseLineEdits(req,found,async tx=>{
    if(!body.productTaxonomy||req.user.staffAccess!==true)return patchPurchaseLine(tx,req,found,current,body);
    const [lockedLine]=await tx.$queryRaw`SELECT * FROM "PurchaseOrderLine"
      WHERE "orderId"=${found.id} AND "id"=${current.id} FOR UPDATE`;
    if(!lockedLine)throw purchaseBatchError(404,"Δεν βρέθηκε η γραμμή παραγγελίας.");
    if(lockedLine.productId!==current.productId)throw purchaseBatchError(409,"Το είδος της γραμμής άλλαξε. Άνοιξε ξανά τη γραμμή.");
    return patchPurchaseLine(tx,req,found,lockedLine,body,{allowDelegatedTaxonomy:true});
  }));
}catch(error){next(error)}});

router.delete("/:orderId/lines/:lineId",async(req,res,next)=>{try{
  const companyId=req.user.companyId,found=await order(companyId,req.params.orderId),current=await line(companyId,req.params.lineId);
  if(!found||!current||current.orderId!==found.id)throw purchaseBatchError(404,"Δεν βρέθηκε η γραμμή.");
  editable(found);
  await withPurchaseLineEdits(req,found,tx=>deletePurchaseLine(tx,req,found,current));
  res.json({ok:true});
}catch(error){next(error)}});

const assistantTransferLineSchema=lineSchema.extend({
  printedMeasureUnit:z.enum(["KG","GR","LITER","ML"]).optional(),
  stockMeasureUnit:z.enum(["KG","GR","LITER","ML"]).optional()
});
const assistantTransferSchema=z.object({
  storeId:z.string(),
  sourceDocumentId:z.string().nullable(),
  reopenVersion:z.number().int().nonnegative(),
  snapshot:z.array(z.object({id:z.string(),updatedAt:z.string().datetime()})).max(1000),
  updates:z.array(z.object({id:z.string(),patch:assistantTransferLineSchema.partial()})).max(1000),
  additions:z.array(assistantTransferLineSchema).max(1000),
  deletions:z.array(z.string()).max(1000)
});
router.post("/:orderId/assistant-line-transfer",async(req,res,next)=>{try{
  const body=assistantTransferSchema.parse(req.body);
  const found=await order(req.user.companyId,req.params.orderId);
  if(!found||[req.posPurchaseOrderAccess?.storeId,req.user.storeId,req.user.supportContext?.storeId].some(storeId=>storeId&&storeId!==found.storeId))throw purchaseBatchError(404,"Δεν βρέθηκε το πρόχειρο.");
  editable(found);
  const changed=await prisma.$transaction(async tx=>{
    if(req.user.staffAccess===true){
      await requireStaffOrderAction(tx,req,found.id,'invoices.edit');
      const productIds=[...new Set([...body.additions.map(line=>line.productId),...body.updates.map(update=>update.patch.productId)].filter(Boolean))];
      if(productIds.length){
        const products=await tx.$queryRaw`SELECT p."id" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id"
          WHERE p."companyId"=${found.companyId} AND sp."storeId"=${found.storeId}
            AND p."active"=true AND sp."active"=true AND p."id"=ANY(${productIds}::text[]) FOR SHARE OF p,sp`;
        if(new Set(products.map(product=>product.id)).size!==productIds.length)throw purchaseBatchError(404,"Κάποιο είδος δεν είναι διαθέσιμο στο επιλεγμένο κατάστημα.");
      }
    }
    await lockEditablePurchaseOrder(tx,found);
    const [current]=await tx.$queryRaw`SELECT "storeId","sourceType","sourceDocumentId","awaitingInvoice","reopenVersion"
      FROM "PurchaseOrder" WHERE "id"=${found.id}`;
    if(current.storeId!==body.storeId||current.sourceDocumentId!==body.sourceDocumentId||
      Number(current.reopenVersion)!==body.reopenVersion||current.awaitingInvoice||
      (current.sourceType!=="POS_OCR_DRAFT"&&(current.sourceType||current.sourceDocumentId))){
      throw purchaseBatchError(409,"Το πρόχειρο άλλαξε. Άνοιξε ξανά τον βοηθό.");
    }
    const rows=await tx.$queryRaw`SELECT * FROM "PurchaseOrderLine" WHERE "orderId"=${found.id} ORDER BY "id" FOR UPDATE`;
    const byId=new Map(rows.map(row=>[row.id,row]));
    const editedIds=[...body.updates.map(update=>update.id),...body.deletions];
    if(rows.length!==body.snapshot.length||new Set(body.snapshot.map(row=>row.id)).size!==rows.length||
      body.snapshot.some(row=>byId.get(row.id)?.updatedAt?.toISOString()!==row.updatedAt)||
      new Set(editedIds).size!==editedIds.length||editedIds.some(id=>!byId.has(id))){
      throw purchaseBatchError(409,"Οι γραμμές του προχείρου άλλαξαν. Άνοιξε ξανά τον βοηθό.");
    }
    for(const {id,patch} of body.updates){
      const before=byId.get(id);
      await patchPurchaseLine(tx,req,found,before,patch);
      // Μόνο ΕΦΚ: η γραμμή δεν ελέγχθηκε ούτε αντιστοιχίστηκε, άρα κρατά την κατάστασή της.
      if(Object.keys(patch).join()==="exciseTotal")await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "resolutionStatus"=${before.resolutionStatus??null},"ocrReviewReasons"=${before.ocrReviewReasons??null} WHERE "id"=${id}`;
    }
    const added=[];
    for(const line of body.additions){
      const created=await addPurchaseLine(tx,req,found,line);
      if(!line.productId)await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "resolutionStatus"='UNRESOLVED' WHERE "id"=${created.id}`;
      added.push(created);
    }
    for(const id of body.deletions)await deletePurchaseLine(tx,req,found,byId.get(id));
    return {count:editedIds.length+added.length,addedIds:added.map(line=>line.id)};
  },{timeout:30000});
  res.json(changed);
}catch(error){next(error)}});

export async function readStaffInvoiceProductReference(db,req,verify=requireStaffGrant){
  const {user,staffGrant}=req;
  if(user?.staffAccess!==true||staffGrant?.capability!=="invoices.read"||!user.storeId)throw staffError();
  const {companyId,storeId}=user,{orderId,lineId}=req.params;
  return db.$transaction(async tx=>{
    await verify(tx,user,storeId,"invoices.read",{additionalModules:["INVENTORY"]});
    await verify(tx,user,storeId,"products.read");
    const [product]=await tx.$queryRaw`SELECT p."id",p."name",p."sku",sp."salePrice",sp."currentStock"
      FROM "PurchaseOrder" o
      JOIN "PurchaseOrderLine" l ON l."orderId"=o."id"
      JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=o."companyId" AND p."active"=true
      JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=o."storeId" AND sp."active"=true
      WHERE o."id"=${orderId} AND l."id"=${lineId} AND o."companyId"=${companyId} AND o."storeId"=${storeId}
      LIMIT 1 FOR SHARE OF o,l,p,sp`;
    if(!product)throw staffError(404,"STAFF_OBJECT_NOT_FOUND","Η γραμμή δεν συνδέεται με ενεργό είδος του επιλεγμένου καταστήματος.");
    const barcodes=await tx.$queryRaw`SELECT b."barcode",b."name",b."unitMultiplier"
      FROM "ProductBarcode" b WHERE b."productId"=${product.id} ORDER BY b."createdAt",b."id" LIMIT 201`;
    if(barcodes.length>200)throw staffError(422,"STAFF_PRODUCT_BARCODE_LIMIT","Η καρτέλα έχει περισσότερους από 200 κωδικούς.");
    return {orderId,lineId,storeId,product:{...product,salePrice:product.salePrice==null?null:n(product.salePrice),currentStock:n(product.currentStock)},
      barcodes:barcodes.map(row=>({...row,unitMultiplier:n(row.unitMultiplier)}))};
  });
}

router.get("/:orderId/lines/:lineId/product-reference",async(req,res,next)=>{try{
  res.set("Cache-Control","private, no-store");
  res.json(await readStaffInvoiceProductReference(prisma,req));
}catch(error){next(error)}});

for(const kind of ["card","barcodes"]){
  const path=`/:orderId/lines/:lineId/product-company-${kind}`;
  const handler=async(req,res,next)=>{try{
    res.set("Cache-Control","private, no-store");
    res.json(await staffInvoiceCompanyProduct(prisma,req,kind));
  }catch(error){next(error)}};
  router.get(path,handler);
  router.patch(path,handler);
}

router.patch("/:orderId/lines/:lineId/product-card",async(req,res,next)=>{try{
  const companyId=req.user.companyId,found=await order(companyId,req.params.orderId),current=await line(companyId,req.params.lineId);if(!found||!current||current.orderId!==found.id)return res.status(404).json({error:"Δεν βρέθηκε η γραμμή."});editable(found);const body=z.object({supplierCode:z.string().trim().max(100).optional().nullable(),description:z.string().trim().min(1).max(250).optional(),productName:z.string().trim().min(1).max(180).optional(),salePrice:z.coerce.number().min(0).max(1000000).optional(),primaryBarcode:z.string().trim().min(3).max(80).optional()}).parse(req.body||{});
  assertSingleBarcode(body.primaryBarcode);
  if(body.primaryBarcode&&!current.productId)return res.status(409).json({error:"Αντιστοίχισε πρώτα τη γραμμή με είδος για να αποθηκευτεί το barcode."});
  let centralLearning={learned:false};
  await prisma.$transaction(async tx=>{if(req.user?.staffAccess===true)await requireStaffOrderAction(tx,req,found.id,'invoices.edit');if(Number(found.reopenVersion)>0||found.sourceType==="POS_OCR_DRAFT"&&found.status==="NEW")await lockEditablePurchaseOrder(tx,found);await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "supplierCode"=CASE WHEN ${body.supplierCode!==undefined} THEN ${body.supplierCode??null} ELSE "supplierCode" END,"description"=COALESCE(${body.description??null},"description"),"updatedAt"=NOW() WHERE "id"=${current.id}`;if(current.productId){await tx.$executeRaw`UPDATE "Product" SET "name"=COALESCE(${body.productName??body.description??null},"name"),"salePrice"=COALESCE(${body.salePrice??null},"salePrice"),"updatedAt"=NOW() WHERE "id"=${current.productId} AND "companyId"=${companyId}`;if(body.primaryBarcode){const conflict=await tx.$queryRaw`SELECT b."productId" FROM "ProductBarcode" b JOIN "Product" p ON p."id"=b."productId" WHERE b."barcode"=${body.primaryBarcode} AND p."companyId"=${companyId} AND b."productId"<>${current.productId} LIMIT 1`;if(conflict[0]){const error=new Error("Το barcode χρησιμοποιείται ήδη από άλλο προϊόν.");error.status=409;throw error}const existing=await tx.$queryRaw`SELECT "id" FROM "ProductBarcode" WHERE "productId"=${current.productId} ORDER BY "createdAt" LIMIT 1`;if(existing[0])await tx.$executeRaw`UPDATE "ProductBarcode" SET "barcode"=${body.primaryBarcode},"salePrice"=COALESCE(${body.salePrice??null},"salePrice"),"updatedAt"=NOW() WHERE "id"=${existing[0].id}`;else await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","salePrice","unitMultiplier") VALUES (${id()},${current.productId},${body.primaryBarcode},${body.salePrice??null},1)`;}};centralLearning=await learnCentralInvoiceCorrection(tx,{actor:req.user,companyId,supplierId:found.supplierId,line:{...current,...body,proposedSalePrice:body.salePrice??current.proposedSalePrice}})});res.json({ok:true,centralLearning});
}catch(error){next(error)}});

router.get("/products/:productId/barcodes",async(req,res,next)=>{try{const companyId=req.user.companyId,p=await product(companyId,req.params.productId);if(!p)return res.status(404).json({error:"Δεν βρέθηκε το προϊόν."});const rows=await prisma.$queryRaw`SELECT "id","barcode","unitMultiplier","salePrice","name","createdAt","updatedAt" FROM "ProductBarcode" WHERE "productId"=${p.id} ORDER BY "createdAt"`;res.json({product:p,barcodes:rows.map(r=>({...r,unitMultiplier:n(r.unitMultiplier),salePrice:r.salePrice==null?null:n(r.salePrice)}))})}catch(error){next(error)}});
router.post("/products/:productId/barcodes",async(req,res,next)=>{try{const companyId=req.user.companyId,p=await product(companyId,req.params.productId);if(!p)return res.status(404).json({error:"Δεν βρέθηκε το προϊόν."});const body=z.object({barcode:z.string().trim().min(3).max(80),unitMultiplier:z.coerce.number().positive().max(100000).optional(),salePrice:z.coerce.number().min(0).max(1000000).optional().nullable(),name:z.string().trim().max(120).optional().nullable()}).parse(req.body||{});assertSingleBarcode(body.barcode);const conflict=await prisma.$queryRaw`SELECT b."productId" FROM "ProductBarcode" b JOIN "Product" x ON x."id"=b."productId" WHERE b."barcode"=${body.barcode} AND x."companyId"=${companyId} LIMIT 1`;if(conflict[0])return res.status(409).json({error:"Το barcode υπάρχει ήδη."});const barcodeId=id();await prisma.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier","salePrice","name") VALUES (${barcodeId},${p.id},${body.barcode},${body.unitMultiplier||1},${body.salePrice??null},${body.name||null})`;res.status(201).json({id:barcodeId})}catch(error){next(error)}});
router.patch("/products/:productId/barcodes/:barcodeId",async(req,res,next)=>{try{const companyId=req.user.companyId,p=await product(companyId,req.params.productId);if(!p)return res.status(404).json({error:"Δεν βρέθηκε το προϊόν."});const body=z.object({barcode:z.string().trim().min(3).max(80).optional(),unitMultiplier:z.coerce.number().positive().max(100000).optional(),salePrice:z.coerce.number().min(0).max(1000000).optional().nullable(),name:z.string().trim().max(120).optional().nullable()}).parse(req.body||{});const owned=await prisma.$queryRaw`SELECT "id","barcode" FROM "ProductBarcode" WHERE "id"=${req.params.barcodeId} AND "productId"=${p.id} LIMIT 1`;if(!owned[0])return res.status(404).json({error:"Δεν βρέθηκε το barcode."});assertSingleBarcode(body.barcode,owned[0].barcode);if(body.barcode){const conflict=await prisma.$queryRaw`SELECT b."id" FROM "ProductBarcode" b JOIN "Product" x ON x."id"=b."productId" WHERE b."barcode"=${body.barcode} AND x."companyId"=${companyId} AND b."id"<>${req.params.barcodeId} LIMIT 1`;if(conflict[0])return res.status(409).json({error:"Το barcode χρησιμοποιείται ήδη."})}await prisma.$executeRaw`UPDATE "ProductBarcode" SET "barcode"=COALESCE(${body.barcode??null},"barcode"),"unitMultiplier"=COALESCE(${body.unitMultiplier??null},"unitMultiplier"),"salePrice"=COALESCE(${body.salePrice??null},"salePrice"),"name"=COALESCE(${body.name??null},"name"),"updatedAt"=NOW() WHERE "id"=${req.params.barcodeId}`;res.json({ok:true})}catch(error){next(error)}});
router.delete("/products/:productId/barcodes/:barcodeId",async(req,res,next)=>{try{const companyId=req.user.companyId,p=await product(companyId,req.params.productId);if(!p)return res.status(404).json({error:"Δεν βρέθηκε το προϊόν."});const result=await prisma.$executeRaw`DELETE FROM "ProductBarcode" WHERE "id"=${req.params.barcodeId} AND "productId"=${p.id}`;if(!result)return res.status(404).json({error:"Δεν βρέθηκε το barcode."});res.json({ok:true})}catch(error){next(error)}});

router.get("/stock-proposal",async(req,res,next)=>{try{const companyId=req.user.companyId,storeId=String(req.query.storeId||"");if(!await store(companyId,storeId))return res.status(404).json({error:"Δεν βρέθηκε το κατάστημα."});const rows=await prisma.$queryRaw`SELECT p."id" AS "productId",p."name",p."sku",sp."currentStock",sp."minStock",GREATEST(COALESCE(sp."minStock",0)-COALESCE(sp."currentStock",0),0) AS "suggestedQuantity",hist."supplierId",hist."supplierName",hist."lastCost" FROM "StoreProduct" sp JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=${companyId} LEFT JOIN LATERAL (SELECT d."supplierId",s."name" AS "supplierName",l."unitCost" AS "lastCost" FROM "PurchaseDocumentLine" l JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId" LEFT JOIN "Supplier" s ON s."id"=d."supplierId" WHERE d."companyId"=${companyId} AND d."storeId"=${storeId} AND l."productId"=p."id" ORDER BY d."documentDate" DESC LIMIT 1) hist ON true WHERE sp."storeId"=${storeId} AND COALESCE(sp."minStock",0)>0 AND COALESCE(sp."currentStock",0)<COALESCE(sp."minStock",0) ORDER BY (COALESCE(sp."minStock",0)-COALESCE(sp."currentStock",0)) DESC,p."name"`;res.json(rows.map(r=>({...r,currentStock:n(r.currentStock),minStock:n(r.minStock),suggestedQuantity:n(r.suggestedQuantity),lastCost:r.lastCost==null?null:n(r.lastCost)})))}catch(error){next(error)}});

export default router;

