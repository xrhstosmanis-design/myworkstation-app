import test from 'node:test';
import assert from 'node:assert/strict';
import {readMonthlyNegativeMarginSupplement} from '../src/services/negative-margin-monthly.js';
import {readNegativeMarginWarnings} from '../src/services/negative-margin-warnings.js';
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
test('native SQL preserves exact latest package corrections/store VAT, hides POS costs, pages and does not mutate data',{skip:!isolated(),timeout:60000},async()=>{
 const {PrismaClient}=await import('@prisma/client'),db=new PrismaClient();
 try{await db.$transaction(async tx=>{
  const tables={Product:'"id" text,"companyId" text,"active" bool,"name" text,"sku" text,"salePrice" numeric,"vatRate" numeric,"unit" text DEFAULT \'PIECE\'',StoreProduct:'"productId" text,"storeId" text,"active" bool,"salePrice" numeric,"vatDepartmentIdOverride" text',ManagementVatDepartment:'"id" text,"companyId" text,"vatRate" numeric',PurchaseDocument:'"id" text,"companyId" text,"storeId" text,"status" text,"documentType" text,"documentDate" timestamp,"createdAt" timestamp,"sourceType" text,"documentNumber" text,"supplierId" text',Supplier:'"id" text,"companyId" text,"name" text',PurchaseDocumentLine:'"id" text,"purchaseDocumentId" text,"productId" text,"netAmount" numeric,"quantity" numeric,"unit" text,"unitsPerPackage" numeric',StockMovement:'"id" text,"sourceType" text,"sourceId" text,"storeId" text,"productId" text,"movementType" text,"unitCost" numeric,"createdAt" timestamp',PurchaseOrder:'"id" text,"companyId" text,"storeId" text,"status" text',PurchaseOrderLine:'"orderId" text,"productId" text,"netAmount" numeric,"exciseTotal" numeric,"quantity" numeric,"invoiceUnit" text,"stockUnitsPerInvoiceUnit" numeric'};
  for(const[name,cols]of Object.entries(tables))await tx.$executeRawUnsafe(`CREATE TEMP TABLE "${name}"(${cols}) ON COMMIT DROP`);
  await tx.$executeRawUnsafe(`CREATE INDEX ON "StockMovement"("storeId","productId")`);await tx.$executeRawUnsafe(`CREATE INDEX ON "StoreProduct"("storeId","productId")`);
  await tx.$executeRawUnsafe(`INSERT INTO "Product" VALUES('n','c',true,'Αρνητικό','N',1.24,24),('p','c',true,'Κιβώτιο','P',1.24,24),('v','c',true,'ΦΠΑ0','V',1.24,24),('u','c',true,'Άγνωστο','U',1.24,24),('l','c',true,'Νεότερο θετικό','L',1.24,24),('e','c',true,'ΕΦΚ','E',1.24,24),('f','x',true,'Ξένο','F',1.24,24),('i','c',false,'Ανενεργό','I',1.24,24)`);
  await tx.$executeRawUnsafe(`INSERT INTO "StoreProduct" SELECT "id",'s',true,NULL,CASE WHEN "id"='v' THEN 'vat0' END FROM "Product"`);
  await tx.$executeRawUnsafe(`INSERT INTO "ManagementVatDepartment" VALUES('vat0','c',0)`);
  await tx.$executeRawUnsafe(`INSERT INTO "PurchaseDocument" ("id","companyId","storeId","status","documentType","documentDate","createdAt","sourceType") VALUES('d','c','s','APPROVED','INVOICE','2026-11-20','2026-11-20','MANUAL'),('new','c','s','APPROVED','INVOICE','2026-11-21','2026-11-21','MANUAL'),('po','c','s','APPROVED','INVOICE','2026-11-20','2026-11-20','PURCHASE_ORDER'),('cr','c','s','APPROVED','CREDIT_NOTE','2026-11-22','2026-11-22','MANUAL'),('other','c','other','APPROVED','INVOICE','2026-11-24','2026-11-24','MANUAL')`);
  await tx.$executeRawUnsafe(`INSERT INTO "Supplier" VALUES('supplier','c','Supplier')`);
  await tx.$executeRawUnsafe(`UPDATE "PurchaseDocument" SET "supplierId"='supplier',"documentNumber"="id"`);
  await tx.$executeRawUnsafe(`INSERT INTO "PurchaseDocumentLine" VALUES('n','d','n',1.1,1,'PIECE',1),('p','d','p',48,1,'PACKAGE',24),('v','d','v',1.1,1,'PIECE',1),('u','d','u',20,1,'PACKAGE',NULL),('l','d','l',2,1,'PIECE',1),('l2','new','l',0.5,1,'PIECE',1),('e','po','e',24,1,'PACKAGE',24),('f','d','f',2,1,'PIECE',1),('i','d','i',2,1,'PIECE',1),('cr','cr','l',20,1,'PIECE',1),('o','other','n',0.1,1,'PIECE',1)`);
  await tx.$executeRawUnsafe(`INSERT INTO "StockMovement" VALUES('correction','PURCHASE_ORDER','d','s','p','PURCHASE_PACK_CORRECTION',0.5,'2026-11-21')`);await tx.$executeRawUnsafe(`INSERT INTO "PurchaseOrder" VALUES('po','c','s','INVOICED')`);await tx.$executeRawUnsafe(`INSERT INTO "PurchaseOrderLine" VALUES('po','e',24,2.4,4,'PACKAGE',6)`);
  await tx.$executeRaw`CREATE TEMP TABLE "StoreOperatorAudit" (
   "id" text,"companyId" text,"storeId" text,"eventType" text,"details" jsonb,"createdAt" timestamptz
  ) ON COMMIT DROP`;
  const snapshot=()=>tx.$queryRaw`SELECT (SELECT COUNT(*) FROM "PurchaseDocumentLine")::int AS lines,(SELECT SUM("netAmount") FROM "PurchaseDocumentLine") AS net,(SELECT COUNT(*) FROM "StockMovement")::int AS movements`;
  const before=await snapshot(),input={companyId:'c',storeId:'s'},pos=await readNegativeMarginWarnings(tx,input),full=await readNegativeMarginWarnings(tx,{...input,financial:true});
  assert.deepEqual(pos.items.map(r=>r.productId).sort(),['e','n']);assert.deepEqual(Object.keys(pos.items[0]).sort(),['name','productId','sku']);assert.equal(Number(full.items[0].netRetail),1);assert.ok(Number(full.items[0].margin)<0);
  assert.equal((await readNegativeMarginWarnings(tx,{...input,pageSize:1})).pages,2);const empty=await readNegativeMarginWarnings(tx,{...input,page:10});assert.equal(empty.total,2);assert.deepEqual(empty.items,[]);
  assert.equal((await readNegativeMarginWarnings(tx,{...input,search:'N'})).total,1);assert.equal((await readNegativeMarginWarnings(tx,{...input,search:'%'})).total,0);
  assert.equal((await readNegativeMarginWarnings(tx,{companyId:'x',storeId:'s'})).total,0);assert.equal((await readNegativeMarginWarnings(tx,{companyId:'c',storeId:'other'})).total,0);assert.deepEqual(await snapshot(),before);
  const unavailable=await readMonthlyNegativeMarginSupplement(tx,{companyId:'c',storeId:'s',fromDay:'2026-10-01',toDay:'2026-10-31'},async()=>tx.$queryRaw`SELECT * FROM "DeliberatelyMissingNegativeMarginFixture"`);assert.match(unavailable.text,/δεν ήταν διαθέσιμος/);assert.deepEqual(await snapshot(),before);
  await tx.$executeRawUnsafe(`INSERT INTO "Product" SELECT 'bulk'||g,'c',true,'Bulk '||g,'B'||g,1.24,24 FROM generate_series(1,3000)g`);await tx.$executeRawUnsafe(`INSERT INTO "StoreProduct" SELECT 'bulk'||g,'s',true,NULL,NULL FROM generate_series(1,3000)g`);await tx.$executeRawUnsafe(`INSERT INTO "PurchaseDocumentLine" SELECT 'bulkline'||g,'d','bulk'||g,0.5,1,'PIECE',1 FROM generate_series(1,3000)g`);await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='5000ms'`);assert.equal((await readNegativeMarginWarnings(tx,input)).total,2);
  const correction=JSON.stringify({purchaseDocumentId:'d',corrections:[{productId:'n',unitCost:0.55}]});
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" VALUES ('wrong','c','other','PURCHASE_HISTORICAL_COST_CORRECTED',${correction}::jsonb,NOW())`;
  assert.equal((await readNegativeMarginWarnings(tx,input)).total,2);
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" VALUES ('right','c','s','PURCHASE_HISTORICAL_COST_CORRECTED',${correction}::jsonb,NOW())`;
  assert.deepEqual((await readNegativeMarginWarnings(tx,input)).items.map(row=>row.productId),['e']);

 },{timeout:55000});}finally{await db.$disconnect()}
});
