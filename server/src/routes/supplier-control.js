import {listAdjustmentSettlements,settleInvoicesWithAdjustment,settlementDocumentIds,supplierAdjustmentSettlementIndex,supplierAdjustmentSettlementTable,unlinkAdjustmentInvoice} from "../lib/supplier-adjustment-settlement.js";
import {readSupplierPaymentAllocations} from "../services/cash-expense-evidence.js";
import {createSupplierRelatedRecord,lockSupplierRelatedRecords,parseSupplierRelatedRecord,removeSupplierRelatedRecord} from '../services/supplier-related-records.js';
import {greeceRangeDate,greeceMonthStart} from "../../../shared/greece-time.mjs";
import crypto from "crypto";
import {Router} from "express";
import {z} from "zod";
import { postedSupplierPayment } from "../lib/supplier-payment-reporting.js";
import {prisma} from "../prisma.js";

const router=Router();
const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const id=()=>crypto.randomUUID();
const n=value=>Number(value||0);
let schemaPromise;

export async function ensureSupplierControlSchema(){
  if(!schemaPromise){
    schemaPromise=(async()=>{
      const alters=[
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "legacyCode" TEXT`,
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "erpCode" TEXT`,
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "profession" TEXT`,
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "mobile" TEXT`,
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "fax" TEXT`,
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "sellerName" TEXT`,
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "accountingCode" TEXT`,
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "myfEnabled" BOOLEAN NOT NULL DEFAULT true`,
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "supplierCategory" TEXT NOT NULL DEFAULT 'A'`,
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "scope" TEXT NOT NULL DEFAULT 'INTERNAL'`,
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "paymentPreference" TEXT NOT NULL DEFAULT 'CREDIT'`,
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "vatMode" TEXT NOT NULL DEFAULT 'NORMAL'`,
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "notes" TEXT`,
        `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "chargeAddress" TEXT`
      ];
      for(const sql of alters)await prisma.$executeRawUnsafe(sql);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "SupplierAddress" (
        "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"supplierId" TEXT NOT NULL,"label" TEXT,"address" TEXT NOT NULL,"city" TEXT,"postalCode" TEXT,"phone" TEXT,"isPrimary" BOOLEAN NOT NULL DEFAULT false,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SupplierAddress_supplier_idx" ON "SupplierAddress" ("supplierId")`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "SupplierBusinessUnit" (
        "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"supplierId" TEXT NOT NULL,"name" TEXT NOT NULL,"code" TEXT,"email" TEXT,"phone" TEXT,"active" BOOLEAN NOT NULL DEFAULT true,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SupplierBusinessUnit_supplier_idx" ON "SupplierBusinessUnit" ("supplierId")`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "SupplierBalanceAdjustment" (
        "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"supplierId" TEXT NOT NULL,"amount" NUMERIC(14,4) NOT NULL,"note" TEXT,"actorId" TEXT,"actorName" TEXT,"occurredAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SupplierBalanceAdjustment_supplier_idx" ON "SupplierBalanceAdjustment" ("supplierId","occurredAt" DESC)`);
      await prisma.$executeRawUnsafe(supplierAdjustmentSettlementTable);
      await prisma.$executeRawUnsafe(supplierAdjustmentSettlementIndex);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "SupplierPaymentSettlement" (
        "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"transactionId" TEXT NOT NULL UNIQUE,"supplierId" TEXT NOT NULL,"status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',"paymentMethod" TEXT NOT NULL,"paidAt" TIMESTAMPTZ NOT NULL,"note" TEXT,"createdBy" TEXT NOT NULL,"createdByName" TEXT NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"reviewedBy" TEXT,"reviewedAt" TIMESTAMPTZ,"reviewNote" TEXT)`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "SupplierPaymentAllocation" (
        "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"settlementId" TEXT NOT NULL REFERENCES "SupplierPaymentSettlement"("id") ON DELETE CASCADE,"purchaseDocumentId" TEXT NOT NULL REFERENCES "PurchaseDocument"("id") ON DELETE RESTRICT,"amount" NUMERIC(14,2) NOT NULL CHECK ("amount">0),"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE ("settlementId","purchaseDocumentId"))`);
    })().catch(error=>{schemaPromise=undefined;throw error});
  }
  return schemaPromise;
}
function requireAccess(req,res,next){if(req.user?.tokenType==="STORE_OPERATOR"||!roles.has(req.user?.role))return res.status(403).json({error:"Η πλήρης διαχείριση προμηθευτών είναι διαθέσιμη μόνο σε Super Admin, Ιδιοκτήτη, Admin ή Manager."});next()}
router.use(requireAccess);
router.use(async(req,res,next)=>{try{await ensureSupplierControlSchema();next()}catch(error){next(error)}});
async function owned(companyId,supplierId){const rows=await prisma.$queryRaw`SELECT * FROM "Supplier" WHERE "id"=${supplierId} AND "companyId"=${companyId} LIMIT 1`;return rows[0]||null}
function dates(query={}){const now=new Date(),to=query.to?greeceRangeDate(query.to,true):now,from=query.from?greeceRangeDate(query.from):greeceMonthStart(to);if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||from>to){const e=new Error("Μη έγκυρο διάστημα ημερομηνιών.");e.status=400;throw e}return{from,to}}

export async function readSupplierControlReport(scopeCompanyId,rawQuery={},partyId=null,{db=prisma}={}){const prisma=db;

  const companyId=scopeCompanyId,q=String(rawQuery.q||"").trim(),activeOnly=String(rawQuery.activeOnly||"true")!=="false",text=q?`%${q}%`:null;
  const rows=await prisma.$queryRaw`
    SELECT s.*,COALESCE(pur."allPurchases",0) AS "allPurchases",COALESCE(pay."payments",0) AS "payments",COALESCE(adj."adjustments",0) AS "adjustments",COALESCE(y."currentYear",0) AS "currentYear",COALESCE(y."previousYear",0) AS "previousYear"
    FROM "Supplier" s
    LEFT JOIN LATERAL (SELECT SUM(CASE WHEN d."documentType"='CREDIT_NOTE' THEN -d."totalGross" ELSE d."totalGross" END) AS "allPurchases" FROM "PurchaseDocument" d WHERE d."companyId"=${companyId} AND d."supplierId"=s."id" AND d."status"='APPROVED') pur ON true
    LEFT JOIN LATERAL (SELECT SUM(t."amount") AS "payments" FROM "StoreTransaction" t WHERE t."companyId"=${companyId} AND t."supplierId"=s."id" AND t."type"='SUPPLIER_PAYMENT' AND t."reversedAt" IS NULL AND ${postedSupplierPayment}) pay ON to_regclass('public."StoreTransaction"') IS NOT NULL
    LEFT JOIN LATERAL (SELECT SUM(a."amount") AS "adjustments" FROM "SupplierBalanceAdjustment" a WHERE a."companyId"=${companyId} AND a."supplierId"=s."id") adj ON true
    LEFT JOIN LATERAL (SELECT SUM(CASE WHEN d."documentType"='CREDIT_NOTE' THEN -d."totalGross" ELSE d."totalGross" END) FILTER (WHERE EXTRACT(YEAR FROM d."documentDate")=EXTRACT(YEAR FROM (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Athens'))) AS "currentYear",SUM(CASE WHEN d."documentType"='CREDIT_NOTE' THEN -d."totalGross" ELSE d."totalGross" END) FILTER (WHERE EXTRACT(YEAR FROM d."documentDate")=EXTRACT(YEAR FROM (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Athens'))-1) AS "previousYear" FROM "PurchaseDocument" d WHERE d."companyId"=${companyId} AND d."supplierId"=s."id" AND d."status"='APPROVED') y ON true
    WHERE s."companyId"=${companyId} AND (${activeOnly}=false OR s."active"=true) AND (${text}::text IS NULL OR s."name" ILIKE ${text} OR COALESCE(s."taxId",'') ILIKE ${text} OR COALESCE(s."legacyCode",'') ILIKE ${text})
    ORDER BY s."name" LIMIT 1500`;
  const suppliers=rows.map(r=>({...r,allPurchases:n(r.allPurchases),payments:n(r.payments),adjustments:n(r.adjustments),currentYear:n(r.currentYear),previousYear:n(r.previousYear),balance:n(r.allPurchases)+n(r.adjustments)-n(r.payments)}));
  const summary=suppliers.reduce((a,r)=>{a.count++;a.balance+=r.balance;a.currentYear+=r.currentYear;return a},{count:0,balance:0,currentYear:0});return ({suppliers,summary});

}

export async function readSupplierControlCard(scopeCompanyId,rawQuery={},partyId=null,{db=prisma,includeAdjustments=true}={}){const prisma=db;const owned=async(companyId,id)=>(await db.$queryRaw`SELECT * FROM "Supplier" WHERE "id"=${id} AND "companyId"=${companyId} LIMIT 1`)[0]||null;

  const companyId=scopeCompanyId,s=await owned(companyId,partyId);if(!s)throw Object.assign(new Error("Δεν βρέθηκε ο προμηθευτής."),{status:404});
  const [addresses,units,adjustments,stores]=await Promise.all([
    prisma.$queryRaw`SELECT * FROM "SupplierAddress" WHERE "companyId"=${companyId} AND "supplierId"=${s.id} ORDER BY "isPrimary" DESC,"createdAt"`,
    prisma.$queryRaw`SELECT * FROM "SupplierBusinessUnit" WHERE "companyId"=${companyId} AND "supplierId"=${s.id} ORDER BY "active" DESC,"name"`,
    includeAdjustments?prisma.$queryRaw`SELECT * FROM "SupplierBalanceAdjustment" WHERE "companyId"=${companyId} AND "supplierId"=${s.id} ORDER BY "occurredAt" DESC LIMIT 100`:[],
    prisma.store.findMany({where:{companyId,active:true},select:{id:true,name:true},orderBy:{name:"asc"}})
  ]);return ({supplier:s,addresses,units,adjustments:adjustments.map(a=>({...a,amount:n(a.amount)})),stores});

}

export async function readSupplierControlLedger(scopeCompanyId,rawQuery={},partyId=null,{db=prisma}={}){const prisma=db;const owned=async(companyId,id)=>(await db.$queryRaw`SELECT * FROM "Supplier" WHERE "id"=${id} AND "companyId"=${companyId} LIMIT 1`)[0]||null;
const companyId=scopeCompanyId,s=await owned(companyId,partyId);if(!s)throw Object.assign(new Error("Δεν βρέθηκε ο προμηθευτής."),{status:404});const{from,to}=dates(rawQuery);const [docs,pay,adj]=await Promise.all([prisma.$queryRaw`SELECT "id","documentDate" AS at,CASE WHEN "documentType"='CREDIT_NOTE' THEN 'CREDIT_NOTE' ELSE 'PURCHASE' END AS type,"documentNumber" AS ref,CASE WHEN "documentType"='CREDIT_NOTE' THEN -"totalGross" ELSE "totalGross" END AS amount FROM "PurchaseDocument" WHERE "companyId"=${companyId} AND "supplierId"=${s.id} AND "documentDate">=${from} AND "documentDate"<=${to} AND "status"='APPROVED'`,prisma.$queryRaw`SELECT t."id",t."occurredAt" AS at,'PAYMENT' AS type,t."description" AS ref,-t."amount" AS amount FROM "StoreTransaction" t WHERE t."companyId"=${companyId} AND t."supplierId"=${s.id} AND t."type"='SUPPLIER_PAYMENT' AND t."reversedAt" IS NULL AND t."occurredAt">=${from} AND t."occurredAt"<=${to} AND ${postedSupplierPayment}`,prisma.$queryRaw`SELECT "id","occurredAt" AS at,'ADJUSTMENT' AS type,"note" AS ref,"amount" FROM "SupplierBalanceAdjustment" WHERE "companyId"=${companyId} AND "supplierId"=${s.id} AND "occurredAt">=${from} AND "occurredAt"<=${to}`]);const allocations=await readSupplierPaymentAllocations(prisma,{companyId},pay.map(row=>row.id));const payments=pay.map(row=>{const linked=allocations.get(row.id);return linked?.length?{...row,ref:'Πληρωμή προμηθευτή',allocations:linked}:row});const rows=[...docs,...payments,...adj].map(r=>({...r,amount:n(r.amount)})).sort((a,b)=>new Date(a.at)-new Date(b.at));let balance=0;for(const r of rows){balance+=r.amount;r.balance=balance}return ({rows,balance})
}

router.get("/report",async(req,res,next)=>{try{res.json(await readSupplierControlReport(req.user.companyId,req.query,null))}catch(error){next(error)}});

router.get("/:supplierId/detail",async(req,res,next)=>{try{res.json(await readSupplierControlCard(req.user.companyId,req.query,req.params.supplierId))}catch(error){if(error.status===404)return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});next(error)}});

router.patch("/:supplierId",async(req,res,next)=>{try{
  const companyId=req.user.companyId,s=await owned(companyId,req.params.supplierId);if(!s)return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});
  const body=z.object({legacyCode:z.string().max(40).optional().nullable(),erpCode:z.string().max(80).optional().nullable(),name:z.string().trim().min(1).max(180).optional(),taxId:z.string().max(30).optional().nullable(),profession:z.string().max(180).optional().nullable(),phone:z.string().max(40).optional().nullable(),mobile:z.string().max(40).optional().nullable(),fax:z.string().max(40).optional().nullable(),email:z.string().email().optional().nullable(),sellerName:z.string().max(180).optional().nullable(),accountingCode:z.string().max(80).optional().nullable(),myfEnabled:z.boolean().optional(),active:z.boolean().optional(),supplierCategory:z.enum(["A","B","C"]).optional(),scope:z.enum(["INTERNAL","EXTERNAL"]).optional(),paymentPreference:z.enum(["CREDIT","CASH"]).optional(),vatMode:z.enum(["NORMAL","REDUCED","EXEMPT"]).optional(),notes:z.string().max(1000).optional().nullable(),address:z.string().max(250).optional().nullable(),city:z.string().max(120).optional().nullable(),chargeAddress:z.string().max(250).optional().nullable()}).parse(req.body||{});
  await prisma.$executeRaw`UPDATE "Supplier" SET "legacyCode"=COALESCE(${body.legacyCode??null},"legacyCode"),"erpCode"=COALESCE(${body.erpCode??null},"erpCode"),"name"=COALESCE(${body.name??null},"name"),"taxId"=COALESCE(${body.taxId??null},"taxId"),"profession"=COALESCE(${body.profession??null},"profession"),"phone"=COALESCE(${body.phone??null},"phone"),"mobile"=COALESCE(${body.mobile??null},"mobile"),"fax"=COALESCE(${body.fax??null},"fax"),"email"=COALESCE(${body.email??null},"email"),"sellerName"=COALESCE(${body.sellerName??null},"sellerName"),"accountingCode"=COALESCE(${body.accountingCode??null},"accountingCode"),"myfEnabled"=COALESCE(${body.myfEnabled??null},"myfEnabled"),"active"=COALESCE(${body.active??null},"active"),"supplierCategory"=COALESCE(${body.supplierCategory??null},"supplierCategory"),"scope"=COALESCE(${body.scope??null},"scope"),"paymentPreference"=COALESCE(${body.paymentPreference??null},"paymentPreference"),"vatMode"=COALESCE(${body.vatMode??null},"vatMode"),"notes"=COALESCE(${body.notes??null},"notes"),"address"=COALESCE(${body.address??null},"address"),"city"=COALESCE(${body.city??null},"city"),"chargeAddress"=COALESCE(${body.chargeAddress??null},"chargeAddress"),"updatedAt"=NOW() WHERE "id"=${s.id} AND "companyId"=${companyId}`;res.json({ok:true});
}catch(error){next(error)}});

for(const resource of ["addresses","units"]){
 router.post("/:supplierId/"+resource,async(req,res,next)=>{try{
  const {companyId}=req.user,{supplierId}=req.params;
  if(!await owned(companyId,supplierId))return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});
  const body=parseSupplierRelatedRecord(resource,req.body);
  const rowId=await prisma.$transaction(async tx=>{
   await lockSupplierRelatedRecords(tx,companyId,supplierId);
   return createSupplierRelatedRecord(tx,{companyId,supplierId,resource},body);
  });
  res.status(201).json({id:rowId});
 }catch(error){next(error)}});
 router.delete("/:supplierId/"+resource+"/:id",async(req,res,next)=>{try{
  await removeSupplierRelatedRecord(prisma,{companyId:req.user.companyId,supplierId:req.params.supplierId,itemId:req.params.id,resource});
  res.json({ok:true});
 }catch(error){next(error)}});
}
const balanceAdjustmentInput=z.object({amount:z.coerce.number().finite().min(-999999999).max(999999999),note:z.string().max(500).optional().nullable(),occurredAt:z.coerce.date().optional(),documentIds:settlementDocumentIds.optional()});
router.post("/:supplierId/balance-adjustments",async(req,res,next)=>{try{
  const companyId=req.user.companyId,s=await owned(companyId,req.params.supplierId);
  if(!s)return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});
  const b=balanceAdjustmentInput.parse(req.body||{}),rowId=id();
  const result=await prisma.$transaction(async tx=>{
    await tx.$executeRaw`INSERT INTO "SupplierBalanceAdjustment" ("id","companyId","supplierId","amount","note","actorId","actorName","occurredAt") VALUES (${rowId},${companyId},${s.id},${b.amount},${b.note||null},${req.user.id},${req.user.fullName||"Χρήστης"},${b.occurredAt||new Date()})`;
    return b.documentIds?settleInvoicesWithAdjustment(tx,{companyId,supplierId:s.id,adjustmentId:rowId,documentIds:b.documentIds,actorId:req.user.id}):{};
  });
  res.status(201).json({id:rowId,...result});
}catch(error){next(error)}});
router.get("/:supplierId/adjustment-settlements",async(req,res,next)=>{try{
  const companyId=req.user.companyId,s=await owned(companyId,req.params.supplierId);
  if(!s)return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});
  res.json({adjustments:await listAdjustmentSettlements(prisma,{companyId,supplierId:s.id})});
}catch(error){next(error)}});
router.post("/:supplierId/balance-adjustments/:adjustmentId/invoices",async(req,res,next)=>{try{
  const companyId=req.user.companyId,s=await owned(companyId,req.params.supplierId);
  if(!s)return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});
  const {documentIds}=z.object({documentIds:settlementDocumentIds}).strict().parse(req.body||{});
  res.status(201).json(await prisma.$transaction(tx=>settleInvoicesWithAdjustment(tx,{companyId,supplierId:s.id,adjustmentId:req.params.adjustmentId,documentIds,actorId:req.user.id})));
}catch(error){next(error)}});
router.delete("/:supplierId/balance-adjustments/:adjustmentId/invoices/:documentId",async(req,res,next)=>{try{
  await unlinkAdjustmentInvoice(prisma,{companyId:req.user.companyId,supplierId:req.params.supplierId,adjustmentId:req.params.adjustmentId,documentId:req.params.documentId});
  res.json({ok:true});
}catch(error){next(error)}});

router.get("/:supplierId/invoices",async(req,res,next)=>{try{const companyId=req.user.companyId,s=await owned(companyId,req.params.supplierId);if(!s)return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});const{from,to}=dates(req.query);const rows=await prisma.$queryRaw`SELECT d."id",d."documentType",d."documentNumber",d."documentDate",d."totalNet",d."totalVat",d."totalGross",d."status",d."sourceType",st."name" AS "storeName" FROM "PurchaseDocument" d JOIN "Store" st ON st."id"=d."storeId" WHERE d."companyId"=${companyId} AND d."supplierId"=${s.id} AND d."documentDate">=${from} AND d."documentDate"<=${to} ORDER BY d."documentDate" DESC`;res.json(rows.map(r=>({...r,totalNet:n(r.totalNet),totalVat:n(r.totalVat),totalGross:n(r.totalGross)})))}catch(error){next(error)}});
router.get("/:supplierId/payments",async(req,res,next)=>{try{const companyId=req.user.companyId,s=await owned(companyId,req.params.supplierId);if(!s)return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});const{from,to}=dates(req.query);const rows=await prisma.$queryRaw`SELECT t."id",t."occurredAt",t."amount",t."description",t."actorName",t."storeId",st."name" AS "storeName",t."reversedAt" FROM "StoreTransaction" t JOIN "Store" st ON st."id"=t."storeId" WHERE t."companyId"=${companyId} AND t."supplierId"=${s.id} AND t."type"='SUPPLIER_PAYMENT' AND t."occurredAt">=${from} AND t."occurredAt"<=${to} ORDER BY t."occurredAt" DESC`;res.json(rows.map(r=>({...r,amount:n(r.amount)})))}catch(error){next(error)}});
router.get("/:supplierId/purchases",async(req,res,next)=>{try{const companyId=req.user.companyId,s=await owned(companyId,req.params.supplierId);if(!s)return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});const{from,to}=dates(req.query);const rows=await prisma.$queryRaw`SELECT COALESCE(SUM(CASE WHEN d."documentType"='CREDIT_NOTE' THEN -d."totalNet" ELSE d."totalNet" END),0) AS net,COALESCE(SUM(CASE WHEN d."documentType"='CREDIT_NOTE' THEN -d."totalVat" ELSE d."totalVat" END),0) AS vat,COALESCE(SUM(CASE WHEN d."documentType"='CREDIT_NOTE' THEN -d."totalGross" ELSE d."totalGross" END),0) AS gross,COUNT(*)::int AS documents FROM "PurchaseDocument" d WHERE d."companyId"=${companyId} AND d."supplierId"=${s.id} AND d."documentDate">=${from} AND d."documentDate"<=${to} AND d."status"='APPROVED'`;res.json({summary:{net:n(rows[0]?.net),vat:n(rows[0]?.vat),gross:n(rows[0]?.gross),documents:n(rows[0]?.documents)}})}catch(error){next(error)}});
router.get("/:supplierId/sales",async(req,res,next)=>{try{const companyId=req.user.companyId,s=await owned(companyId,req.params.supplierId);if(!s)return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});const{from,to}=dates(req.query);const rows=await prisma.$queryRaw`
  WITH supplier_products AS (SELECT DISTINCT l."productId" FROM "PurchaseDocumentLine" l JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId" WHERE d."companyId"=${companyId} AND d."supplierId"=${s.id} AND l."productId" IS NOT NULL),costs AS (SELECT l."productId",SUM(l."netAmount")/NULLIF(SUM(l."quantity"*COALESCE(l."unitsPerPackage",1)),0) AS "avgCost",(array_agg(CASE WHEN l."unit"='PACKAGE' THEN l."unitCost"/NULLIF(l."unitsPerPackage",0) ELSE l."unitCost" END ORDER BY d."documentDate" DESC))[1] AS "lastCost" FROM "PurchaseDocumentLine" l JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId" WHERE d."companyId"=${companyId} AND d."supplierId"=${s.id} AND l."productId" IS NOT NULL GROUP BY l."productId") SELECT p."id",p."name",p."sku",SUM(sl."quantity") AS quantity,SUM(sl."lineTotal") AS sales,COALESCE(c."avgCost",0) AS "avgCost",COALESCE(c."lastCost",0) AS "lastCost",COALESCE(SUM(sp."currentStock")/NULLIF(COUNT(DISTINCT sp."storeId"),0),0) AS "currentStock" FROM supplier_products x JOIN "Product" p ON p."id"=x."productId" JOIN "SaleLine" sl ON sl."productId"=p."id" JOIN "Sale" sa ON sa."id"=sl."saleId" AND sa."companyId"=${companyId} LEFT JOIN costs c ON c."productId"=p."id" LEFT JOIN "StoreProduct" sp ON sp."productId"=p."id" WHERE sa."status"='COMPLETED' AND sa."occurredAt">=${from} AND sa."occurredAt"<=${to} GROUP BY p."id",p."name",p."sku",c."avgCost",c."lastCost" ORDER BY sales DESC`;
  const items=rows.map(r=>{const quantity=n(r.quantity),sales=n(r.sales),avgCost=n(r.avgCost),lastCost=n(r.lastCost),cost=quantity*avgCost,profit=sales-cost;return{...r,quantity,sales,avgCost,lastCost,currentStock:n(r.currentStock),cost,profit,margin:sales?profit/sales*100:0}});const summary=items.reduce((a,r)=>{a.sales+=r.sales;a.cost+=r.cost;a.profit+=r.profit;a.items++;return a},{sales:0,cost:0,profit:0,items:0});summary.margin=summary.sales?summary.profit/summary.sales*100:0;res.json({summary,items,sourceNote:"Η αντιστοίχιση ειδών στον προμηθευτή βασίζεται σε πραγματικές αγορές του είδους από τον συγκεκριμένο προμηθευτή."})}catch(error){next(error)}});
router.get("/:supplierId/ledger",async(req,res,next)=>{try{res.json(await readSupplierControlLedger(req.user.companyId,req.query,req.params.supplierId))}catch(error){if(error.status===404)return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});next(error)}});
router.post("/:supplierId/value-only-invoice",async(req,res,next)=>{try{const companyId=req.user.companyId,s=await owned(companyId,req.params.supplierId);if(!s)return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});const b=z.object({storeId:z.string(),documentNumber:z.string().max(80).optional().nullable(),documentDate:z.coerce.date().optional(),totalNet:z.coerce.number().min(0),totalVat:z.coerce.number().min(0),notes:z.string().max(300).optional().nullable()}).parse(req.body||{});const st=await prisma.store.findFirst({where:{id:b.storeId,companyId,active:true},select:{id:true}});if(!st)return res.status(404).json({error:"Δεν βρέθηκε το κατάστημα."});const docId=id(),gross=b.totalNet+b.totalVat;await prisma.$executeRaw`INSERT INTO "PurchaseDocument" ("id","companyId","storeId","supplierId","documentType","documentNumber","documentDate","totalNet","totalVat","totalGross","sourceType","status","createdByUserId") VALUES (${docId},${companyId},${st.id},${s.id},'INVOICE',${b.documentNumber||null},${b.documentDate||new Date()},${b.totalNet},${b.totalVat},${gross},'MANUAL','DRAFT',${req.user.id})`;res.status(201).json({id:docId,totalGross:gross})}catch(error){next(error)}});
router.delete("/:supplierId",async(req,res,next)=>{try{const s=await owned(req.user.companyId,req.params.supplierId);if(!s)return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});await prisma.$executeRaw`UPDATE "Supplier" SET "active"=false,"updatedAt"=NOW() WHERE "id"=${s.id} AND "companyId"=${req.user.companyId}`;res.json({ok:true,message:"Ο προμηθευτής απενεργοποιήθηκε. Δεν διαγράφηκε ιστορικό."})}catch(error){next(error)}});

export default router;
