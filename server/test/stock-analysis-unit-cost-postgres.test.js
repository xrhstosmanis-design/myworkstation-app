import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import fs from "node:fs";

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==="test"&&["localhost","127.0.0.1","postgres"].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

export const fixture=[
 'CREATE TABLE "Store"("id" text primary key,"companyId" text,"name" text,"active" bool)',
 'CREATE TABLE "Product"("id" text primary key,"companyId" text,"sku" text,"name" text,"vatRate" numeric,"unit" text,"salePrice" numeric,"costPrice" numeric,"categoryId" text,"masterProductId" text,"active" bool)',
 'CREATE TABLE "StoreProduct"("storeId" text,"productId" text,"salePrice" numeric,"currentStock" numeric,"active" bool)',
 'CREATE TABLE "ProductCategory"("id" text primary key,"companyId" text,"name" text)',
 'CREATE TABLE "MasterProduct"("id" text primary key,"subcategoryName" text)',
 'CREATE TABLE "Sale"("id" text primary key,"companyId" text,"storeId" text,"status" text,"source" text,"occurredAt" timestamptz)',
 'CREATE TABLE "SaleLine"("saleId" text,"productId" text,"quantity" numeric)',
 'CREATE TABLE "Supplier"("id" text primary key,"companyId" text,"name" text)',
 'CREATE TABLE "PurchaseDocument"("id" text primary key,"companyId" text,"storeId" text,"supplierId" text,"status" text,"documentType" text,"sourceType" text,"documentDate" timestamptz,"createdAt" timestamptz)',
 'CREATE TABLE "PurchaseDocumentLine"("id" text primary key,"purchaseDocumentId" text,"productId" text,"quantity" numeric,"unit" text,"unitsPerPackage" numeric,"unitCost" numeric,"netAmount" numeric)',
 'CREATE TABLE "PurchaseOrder"("id" text primary key,"companyId" text,"storeId" text)',
 'CREATE TABLE "PurchaseOrderLine"("orderId" text,"productId" text,"quantity" numeric,"invoiceUnit" text,"stockUnitsPerInvoiceUnit" numeric,"netAmount" numeric,"exciseTotal" numeric)',
 'CREATE TABLE "StockMovement"("id" text,"sourceType" text,"sourceId" text,"storeId" text,"productId" text,"movementType" text,"unitCost" numeric,"createdAt" timestamptz)',
 'CREATE TABLE "StoreOperatorAudit"("id" text,"companyId" text,"storeId" text,"eventType" text,"details" jsonb,"createdAt" timestamptz)',
 `INSERT INTO "Store" VALUES('s','c','A',true),('s2','c','B',true),('f','x','F',true)`,
 `INSERT INTO "Product" VALUES('cup','c','1','CUP',24,'PIECE',0,.06,NULL,NULL,true),('coffee','c','2','COFFEE',13,'KG',0,23.8,NULL,NULL,true),('gift','c','3','GIFT',24,'PIECE',2.48,.5,NULL,NULL,true),('credit','c','4','CREDIT',24,'PIECE',2.48,9,NULL,NULL,true),('fixed','c','5','FIXED',24,'PIECE',2.48,9,NULL,NULL,true),('packed','c','6','PACKED',24,'PIECE',2.48,9,NULL,NULL,true),('none','c','7','NONE',24,'PIECE',2.48,.7,NULL,NULL,true)`,
 `INSERT INTO "StoreProduct" SELECT 's',"id",NULL,10,true FROM "Product"`,
 `INSERT INTO "StoreProduct" VALUES('s2','cup',NULL,100,true)`,
 `INSERT INTO "Supplier" VALUES('sup','c','SUP')`,
 `INSERT INTO "PurchaseDocument" VALUES('d1','c','s','sup','APPROVED','INVOICE','PURCHASE_ORDER','2026-12-01','2026-12-01'),('d2','c','s','sup','APPROVED','CREDIT_NOTE','PURCHASE_ORDER','2026-12-20','2026-12-20'),('d3','c','s2','sup','APPROVED','INVOICE','PURCHASE_ORDER','2026-11-30','2026-11-30')`,
 `INSERT INTO "PurchaseOrder" VALUES('d1','c','s'),('d3','c','s2')`,
 // The paired document line keeps the package price as a PIECE line: the case that inflated the report.
 `INSERT INTO "PurchaseDocumentLine" VALUES('l1','d1','cup',5,'PIECE',NULL,5.882,29.41),('l2','d1','coffee',27,'KG',NULL,23.801481,642.64),('l3','d1','gift',12,'PIECE',NULL,0,0),('l4','d1','credit',10,'PIECE',NULL,1,10),('l5','d2','credit',10,'PIECE',NULL,99,990),('l6','d1','fixed',1,'PIECE',NULL,24,24),('l7','d1','packed',2,'PACKAGE',24,24,48),('l8','d3','cup',1,'PIECE',NULL,7,7)`,
 `INSERT INTO "PurchaseOrderLine" VALUES('d1','cup',5,'PACKAGE',100,29.41,0),('d1','coffee',27,'PACKAGE',1,642.64,0),('d1','gift',12,'PIECE',1,0,0),('d1','credit',10,'PIECE',1,10,0),('d1','fixed',1,'PIECE',1,24,0),('d1','packed',2,'PACKAGE',24,48,0),('d3','cup',1,'PACKAGE',100,7,0)`,
 `INSERT INTO "StoreOperatorAudit" VALUES('a1','c','s','PURCHASE_HISTORICAL_COST_CORRECTED','{"purchaseDocumentId":"d1","corrections":[{"productId":"fixed","unitCost":2}]}','2026-12-02'),('a2','x','f','PURCHASE_HISTORICAL_COST_CORRECTED','{"purchaseDocumentId":"d1","corrections":[{"productId":"fixed","unitCost":777}]}','2026-12-03')`
];

// Minimal tables and rows for the waste, POS destruction and dated stock reports.
export const reportFixture=[
 'ALTER TABLE "Sale" ADD "operatorEmployeeId" text',
 'ALTER TABLE "SaleLine" ADD "id" text,ADD "unitPrice" numeric',
 'ALTER TABLE "StockMovement" ADD "quantity" numeric,ADD "note" text,ADD "createdByUserId" text',
 'CREATE TABLE "User"("id" text,"companyId" text,"fullName" text)',
 'CREATE TABLE "Employee"("id" text,"storeId" text,"fullName" text)',
 'CREATE TABLE "PosSaleActionAudit"("companyId" text,"storeId" text,"saleId" text,"actionType" text,"actorName" text,"reason" text,"createdAt" timestamptz)',
 `INSERT INTO "Sale" VALUES('x1','c','s','COMPLETED','PRODUCT_DESTRUCTION','2026-12-10',NULL)`,
 `INSERT INTO "SaleLine" VALUES('x1','cup',3,'xl1',0),('x1','credit',1,'xl2',2.48),('x1','gift',2,'xl3',2.48)`,
 `INSERT INTO "StockMovement"("id","sourceType","storeId","productId","movementType","unitCost","createdAt","quantity") VALUES('w1','WASTE','s','cup','WASTE',NULL,'2026-12-10',-3),('w2','WASTE','s','cup','WASTE',.5,'2026-12-10',-2),('q1','X','s','cup','PURCHASE',NULL,'2026-12-05',500)`
];
const money=value=>Number(Number(value).toFixed(4));
export async function assertReportCosts(db,{prisma,express,kioskReports,posActions,readInventory,readAudit}){
 const original=[prisma.$queryRaw,prisma.store.findFirst];
 prisma.$queryRaw=(strings,...values)=>db.$queryRaw(strings,...values);
 const app=express();app.use((req,res,next)=>{req.user={role:"OWNER",companyId:"c"};next()});app.use("/waste",kioskReports);app.use("/pos",posActions);app.use((error,req,res,next)=>res.status(500).json({error:error.message}));
 const server=app.listen(0,"127.0.0.1");await new Promise(resolve=>server.once("listening",resolve));
 const get=async path=>{const response=await fetch(`http://127.0.0.1:${server.address().port}${path}`),body=await response.json();assert.equal(response.status,200,body.error);return body};
 const range="from=2026-12-01&to=2026-12-31&storeId=s";
 try{
  const waste=await get(`/waste/destructions?${range}`);
  assert.deepEqual(waste.items.map(row=>[row.id,money(row.purchaseTotal)]).sort(),[["w1",.1765],["w2",1]]);
  const pos=await get(`/pos/destructions?${range}`);
  assert.deepEqual(pos.items.map(row=>[row.id,money(row.purchaseTotal)]).sort(),[["xl1",.1765],["xl2",1],["xl3",0]]);
  const cup=body=>body.items.find(row=>row.productId==="cup"&&row.storeName==="A");
  assert.equal(money(cup(await get("/waste/stock-snapshot?to=2026-12-31&storeId=s")).purchasePrice),.0588);
  assert.equal(money(cup(await get(`/waste/stock-stats?${range}`)).currentCostValue),.5882);
  const staffDb={$queryRaw:(strings,...values)=>db.$queryRaw(strings,...values),store:{findFirst:async()=>({id:"s"})}};
  for(const storeScope of [null,"s"]){
   const snapshot=await readInventory(staffDb,"c","reports-stock-snapshot.read","stock-snapshot",{to:"2026-12-31",storeId:"s"},{},{storeScope});
   assert.equal(money(snapshot.items.find(row=>row.productId==="cup").purchasePrice),.0588);
   const destroyed=await readAudit(staffDb,storeScope);
   assert.deepEqual(destroyed.items.map(row=>[row.id,money(row.purchaseTotal)]).sort(),[["xl1",.1765],["xl2",1],["xl3",0]]);
  }
 }finally{[prisma.$queryRaw,prisma.store.findFirst]=original;await new Promise(resolve=>server.close(resolve))}
}

export async function reportModules(){
 const [{prisma},{default:express},{default:kioskReports},{default:posActions},{readCompanyInventoryReport},{readCompanyAuditReport}]=await Promise.all([import("../src/prisma.js"),import("express"),import("../src/routes/kiosk-reports.js"),import("../src/routes/kiosk-reports-pos-sale-actions.js"),import("../src/services/backoffice-staff-company-inventory-reports.js"),import("../src/services/backoffice-staff-company-audit-reports.js")]);
 const filter={from:new Date("2026-12-01"),to:new Date("2026-12-31"),storeId:"s",text:null};
 return {prisma,express,kioskReports,posActions,readInventory:readCompanyInventoryReport,readAudit:(db,storeScope)=>readCompanyAuditReport(db,"c","reports-destructions.read",filter,storeScope)};
}

export async function assertUnitCosts(db,readReport){
 const args={companyId:"c",from:new Date("2026-12-01"),to:new Date("2026-12-31"),q:null};
 const report=await readReport({...args,storeId:"s"},{db});
 const cost=Object.fromEntries(report.items.map(row=>[row.productId,Number(row.purchasePrice.toFixed(6))]));
 assert.deepEqual(cost,{cup:.05882,coffee:23.801481,gift:.5,credit:1,fixed:2,packed:1,none:.7});
 const cup=report.items.find(row=>row.productId==="cup");
 assert.equal(Number(cup.purchaseValue.toFixed(4)),.5882);assert.equal(cup.supplierName,"SUP");
 const all=await readReport({...args,storeId:null},{db});
 assert.equal(all.count,8);
 assert.equal(Number(all.items.find(row=>row.storeId==="s2").purchaseValue.toFixed(4)),7);
}

test("stock analysis values stock at the canonical per-unit cost, never the package price",{skip:!isolated()},async()=>{
 const {PrismaClient}=await import("@prisma/client"),{readStockAnalysisReport}=await import("../src/routes/kiosk-reports-stock-v3.js");
 const admin=new PrismaClient(),schema="stock_cost_"+randomUUID().replaceAll("-","");
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set("schema",schema);const db=new PrismaClient({datasourceUrl:url.toString()});
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  for(const sql of fixture)await db.$executeRawUnsafe(sql);
  await assertUnitCosts(db,readStockAnalysisReport);
  for(const sql of reportFixture)await db.$executeRawUnsafe(sql);
  await assertReportCosts(db,await reportModules());
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});

test("stock analysis shares the Warehouse cost rule and reads the correction audit once",()=>{
 const route=fs.readFileSync(new URL("../src/routes/kiosk-reports-stock-v3.js",import.meta.url),"utf8");
 assert.match(route,/inventoryPurchaseUnitCostSql\(Prisma\.sql`stock_cost_audits`\)/);
 assert.match(route,/WITH stock_cost_audits AS MATERIALIZED/);
 assert.doesNotMatch(route,/l\."unitCost"/);
});

test("waste and dated stock reports share the same cost rule",()=>{
 for(const file of ["routes/kiosk-reports.js","routes/kiosk-reports-pos-sale-actions.js","services/backoffice-staff-company-inventory-reports.js","services/backoffice-staff-company-audit-reports.js"]){
  const source=fs.readFileSync(new URL(`../src/${file}`,import.meta.url),"utf8");
  assert.match(source,/latestPurchaseCostSql\(/,file);assert.match(source,/purchaseCostAuditsSql\(/,file);assert.doesNotMatch(source,/l\."unitCost"\/NULLIF/,file);
 }
});
