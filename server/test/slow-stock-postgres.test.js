import test from 'node:test';
import assert from 'node:assert/strict';
import {readSlowStockReport,slowStockFilters} from '../src/services/slow-stock-report.js';
test('high-stock calendar report real isolated SQL: boundaries, gross sales, returns, barcodes, tenant and unchanged snapshots',{skip:!process.env.DATABASE_URL,timeout:30000},async()=>{
 const url=new URL(process.env.DATABASE_URL);assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));assert.match(url.pathname,/_test$/);assert.equal(process.env.NODE_ENV,'test');
 const {PrismaClient}=await import('@prisma/client');const db=new PrismaClient();try{await db.$transaction(async tx=>{
  const tables={PurchaseDocument:'"id" TEXT PRIMARY KEY,"companyId" TEXT,"storeId" TEXT,"documentDate" TIMESTAMP,"status" TEXT,"documentType" TEXT',PurchaseDocumentLine:'"purchaseDocumentId" TEXT,"productId" TEXT,"quantity" NUMERIC',PurchaseOrder:'"id" TEXT PRIMARY KEY,"companyId" TEXT,"storeId" TEXT,"reopenVersion" INTEGER',StoreStockPackage:'"companyId" TEXT,"storeId" TEXT,"productId" TEXT,"baseProductId" TEXT,"unitsPerPackage" INTEGER',PosPackageStockPosting:'"id" TEXT PRIMARY KEY,"companyId" TEXT,"storeId" TEXT,"saleId" TEXT,"lineId" TEXT,"productId" TEXT,"baseProductId" TEXT,"quantity" NUMERIC',Product:'"id" TEXT PRIMARY KEY,"companyId" TEXT,"name" TEXT,"sku" TEXT,"unit" TEXT,"active" BOOLEAN,"trackStock" BOOLEAN',StoreProduct:'"id" TEXT PRIMARY KEY,"storeId" TEXT,"productId" TEXT,"currentStock" NUMERIC,"active" BOOLEAN',ProductBarcode:'"id" TEXT PRIMARY KEY,"productId" TEXT,"barcode" TEXT',Sale:'"id" TEXT PRIMARY KEY,"companyId" TEXT,"storeId" TEXT,"status" TEXT,"source" TEXT,"transactionMode" TEXT,"occurredAt" TIMESTAMP',SaleLine:'"id" TEXT PRIMARY KEY,"saleId" TEXT,"productId" TEXT,"quantity" NUMERIC'};
  for(const [name,columns]of Object.entries(tables))await tx.$executeRawUnsafe(`CREATE TEMP TABLE "${name}" (${columns}) ON COMMIT DROP`);
  await tx.$executeRawUnsafe(`INSERT INTO "Product" VALUES ('base','c','Base','B','PIECE',true,true),('pack','c','Pack','PACK','PIECE',true,true),('p','c','Pieces','P','PIECE',true,true),('zero','c','Zero','Z','PIECE',true,true),('five','c','Five','F','PIECE',true,true),('fast','c','Fast','Q','PIECE',true,true),('off','c','Off','O','PIECE',false,true),('unit','c','Unknown','U','BOX',true,true),('foreign','d','Foreign','X','PIECE',true,true)`);
  await tx.$executeRawUnsafe(`INSERT INTO "StoreProduct" VALUES ('base','s','base',60,true),('pack','s','pack',999,true),('p','s','p',24,true),('p2','sibling','p',99,true),('zero','s','zero',6,true),('five','s','five',5,true),('fast','s','fast',20,true),('off','s','off',99,true),('unit','s','unit',30,true),('foreign','s','foreign',90,true)`);
  await tx.$executeRawUnsafe(`INSERT INTO "ProductBarcode" VALUES ('barcode','p','520000')`);
  await tx.$executeRawUnsafe(`INSERT INTO "Sale" VALUES ('start','c','s','COMPLETED','POS','NORMAL','2026-10-31 22:00:00'),('return','c','s','COMPLETED','POS_REVERSAL','NORMAL','2026-11-05'),('fast','c','s','COMPLETED','POS','NORMAL','2026-11-06'),('end','c','s','COMPLETED','POS','NORMAL','2026-11-30 22:00:00'),('before','c','s','COMPLETED','POS','NORMAL','2026-10-31 21:59:59'),('other','c','sibling','COMPLETED','POS','NORMAL','2026-11-08'),('waste','c','s','COMPLETED','PRODUCT_DESTRUCTION','NORMAL','2026-11-08'),('draft','c','s','DRAFT','POS','NORMAL','2026-11-08'),('credit','c','s','COMPLETED','POS','CREDIT','2026-11-08')`);
  await tx.$executeRawUnsafe(`INSERT INTO "SaleLine" VALUES ('1','start','p',2),('2','return','p',9),('3','fast','fast',3),('4','return','fast',3),('5','end','p',99),('6','before','p',99),('7','other','p',99),('8','waste','p',99),('9','draft','p',99),('10','credit','p',99)`);
  await tx.$executeRawUnsafe(`INSERT INTO "StoreStockPackage" VALUES ('c','s','pack','base',6)`);
  await tx.$executeRawUnsafe(`INSERT INTO "SaleLine" VALUES ('packline','start','pack',1)`);
  await tx.$executeRawUnsafe(`INSERT INTO "PosPackageStockPosting" VALUES ('posting','c','s','start','packline','pack','base',-24)`);
  await tx.$executeRawUnsafe(`INSERT INTO "PurchaseDocument" VALUES
    ('old','c','s','2026-10-10','APPROVED','INVOICE'),
    ('latest','c','s','2026-12-01','APPROVED','INVOICE'),
    ('draft-buy','c','s','2026-12-02 01:00','DRAFT','INVOICE'),
    ('credit-buy','c','s','2026-12-02 02:00','APPROVED','CREDIT_NOTE'),
    ('foreign-buy','d','s','2026-12-02 03:00','APPROVED','INVOICE'),
    ('other-buy','c','sibling','2026-12-02 04:00','APPROVED','INVOICE'),
    ('reopened','c','s','2026-12-02 05:00','APPROVED','INVOICE'),
    ('negative','c','s','2026-12-02 05:30','APPROVED','INVOICE'),
    ('future','c','s','2026-12-03','APPROVED','INVOICE')`);
  await tx.$executeRawUnsafe(`INSERT INTO "PurchaseOrder" VALUES ('reopened','c','s',1)`);
  await tx.$executeRawUnsafe(`INSERT INTO "PurchaseDocumentLine"
    SELECT "id",'p',CASE WHEN "id"='negative' THEN -1 ELSE 1 END FROM "PurchaseDocument"`);
  const snapshot=async()=>Promise.all(Object.keys(tables).map(async name=>(await tx.$queryRawUnsafe(`SELECT md5(string_agg(row_to_json(t)::text,',' ORDER BY row_to_json(t)::text)) AS digest FROM "${name}" t`))[0].digest));const before=await snapshot();
  const args={companyId:'c',storeId:'s',now:new Date('2026-12-02T06:00:00Z'),filters:slowStockFilters({from:'2026-11-01',to:'2026-11-30'})};const report=await readSlowStockReport(tx,args);
  assert.deepEqual(report.rows.map(r=>r.productId),['p','zero']);assert.equal(report.rows[0].stock,24);assert.equal(report.rows[0].lastPurchaseDate,'2026-12-01');assert.equal(report.rows[1].lastPurchaseDate,null);assert.equal(report.rows[0].sold,2);assert.equal(report.rows[0].returned,9);assert.equal(report.rows[0].net,-7);assert.equal(report.excluded,1);
  const zero=await readSlowStockReport(tx,{...args,filters:slowStockFilters({from:'2026-11-01',to:'2026-11-30',maxSold:0})});assert.deepEqual(zero.rows.map(r=>r.productId),['zero']);
  const barcode=await readSlowStockReport(tx,{...args,filters:slowStockFilters({from:'2026-11-01',to:'2026-11-30',search:'520000'})});assert.deepEqual(barcode.rows.map(r=>r.productId),['p']);const packs=await readSlowStockReport(tx,{...args,filters:slowStockFilters({from:'2026-11-01',to:'2026-11-30',maxSold:24})});assert.equal(packs.rows.find(r=>r.productId==='base').sold,24);assert.ok(!packs.rows.some(r=>r.productId==='pack'));assert.deepEqual(await snapshot(),before);
 },{timeout:25000});}finally{await db.$disconnect()}
});
