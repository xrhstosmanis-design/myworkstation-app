import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {catalogReplaceAuditDDL,publicPlan} from '../src/services/store-catalog-replace.js';
import {buildCatalogEmptyPlan,commitCatalogEmpty} from '../src/services/store-catalog-empty.js';

const native=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

const DDL=`
CREATE TABLE "Company"("id" text PRIMARY KEY,"name" text NOT NULL);
CREATE TABLE "Store"("id" text PRIMARY KEY,"companyId" text NOT NULL REFERENCES "Company"("id"),"name" text NOT NULL,"active" boolean NOT NULL DEFAULT true);
CREATE TABLE "ProductCategory"("id" text PRIMARY KEY,"companyId" text NOT NULL,"name" text NOT NULL,"sortOrder" int NOT NULL DEFAULT 0,"active" boolean NOT NULL DEFAULT true,"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "ProductSubcategory"("id" text PRIMARY KEY,"companyId" text NOT NULL,"categoryId" text NOT NULL,"legacyCode" text,"name" text NOT NULL,"active" boolean NOT NULL DEFAULT true,"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "ManagementVatDepartment"("id" text PRIMARY KEY,"companyId" text NOT NULL,"legacyVatCode" text,"cashRegisterDepartment" int,"description" text NOT NULL,"vatRate" decimal(6,3) NOT NULL DEFAULT 0,"active" boolean NOT NULL DEFAULT true);
CREATE TABLE "Product"("id" text PRIMARY KEY,"companyId" text NOT NULL REFERENCES "Company"("id") ON DELETE CASCADE,"categoryId" text REFERENCES "ProductCategory"("id") ON DELETE SET NULL,"subcategoryId" text,"vatDepartmentId" text,"sku" text,"name" text NOT NULL,"description" text,"unit" text NOT NULL DEFAULT 'PIECE',"vatRate" decimal(6,3) NOT NULL DEFAULT 24,"salePrice" decimal(14,4) NOT NULL DEFAULT 0,"costPrice" decimal(16,6) NOT NULL DEFAULT 0,"trackStock" boolean NOT NULL DEFAULT true,"active" boolean NOT NULL DEFAULT true,"isService" boolean NOT NULL DEFAULT false,"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX "Product_companyId_sku_key" ON "Product"("companyId","sku") WHERE "sku" IS NOT NULL;
CREATE TABLE "ProductBarcode"("id" text PRIMARY KEY,"productId" text NOT NULL REFERENCES "Product"("id") ON DELETE CASCADE,"barcode" text NOT NULL,"unitMultiplier" decimal(14,4) NOT NULL DEFAULT 1,"salePrice" numeric(14,4),"name" text,"updatedAt" timestamptz NOT NULL DEFAULT NOW(),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE("productId","barcode"));
CREATE TABLE "StoreProduct"("id" text PRIMARY KEY,"storeId" text NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE,"productId" text NOT NULL REFERENCES "Product"("id") ON DELETE CASCADE,"salePrice" decimal(14,4),"currentStock" decimal(14,4) NOT NULL DEFAULT 0,"active" boolean NOT NULL DEFAULT true,"vatDepartmentIdOverride" text,"updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE("storeId","productId"));
CREATE TABLE "StockMovement"("id" text PRIMARY KEY,"storeId" text,"productId" text NOT NULL REFERENCES "Product"("id") ON DELETE CASCADE,"quantity" numeric);
CREATE TABLE "Sale"("id" text PRIMARY KEY,"storeId" text,"createdAt" timestamptz NOT NULL DEFAULT NOW());
CREATE TABLE "SaleLine"("id" text PRIMARY KEY,"saleId" text,"productId" text REFERENCES "Product"("id") ON DELETE SET NULL,"description" text,"unitPrice" numeric);
CREATE TABLE "OnlineOrderLine"("id" text PRIMARY KEY,"productId" text NOT NULL,CONSTRAINT "OnlineOrderLine_product_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT);
CREATE TABLE "StoreStockPackage"("companyId" text,"storeId" text,"productId" text,"baseProductId" text,PRIMARY KEY("storeId","productId"));
CREATE TABLE "PurchaseOrderLine"("id" text PRIMARY KEY,"orderId" text,"productId" text,"description" text,"resolutionStatus" text NOT NULL DEFAULT 'MATCHED');
CREATE TABLE "PurchaseDocumentLine"("id" text PRIMARY KEY,"purchaseDocumentId" text,"productId" text REFERENCES "Product"("id") ON DELETE SET NULL,"description" text)`;


async function withDb(run){
  const {PrismaClient}=await import('@prisma/client');
  const schema='catalog_empty_'+randomUUID().replaceAll('-','');
  const admin=new PrismaClient();let db;
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);db=new PrismaClient({datasourceUrl:url.toString()});
    const exec=async sql=>{for(const s of sql.split(';').map(v=>v.trim()).filter(Boolean))await db.$executeRawUnsafe(s)};
    await exec(DDL);await db.$executeRawUnsafe(catalogReplaceAuditDDL);
    await exec(`
      INSERT INTO "Company" VALUES ('cA','Άδειασμα ΟΕ'),('cB','Άλλη ΑΕ');
      INSERT INTO "Store" VALUES ('sA','cA','Κατάστημα Α',true),('sB','cB','Κατάστημα Β',true);
      INSERT INTO "ProductCategory"("id","companyId","name") VALUES ('catA','cA','ΑΝΑΨΥΚΤΙΚΑ');
      INSERT INTO "Product"("id","companyId","categoryId","sku","name","vatRate","salePrice") VALUES
        ('p1','cA','catA','A1','Cola',24,1.40),('p2','cA',NULL,'A2','Νερό',13,0.50),('p3','cA',NULL,'A3','Online είδος',24,3),('pB','cB',NULL,'A1','Cola Β',24,1.50);
      INSERT INTO "ProductBarcode"("id","productId","barcode") VALUES ('b1','p1','5200000000011'),('b3','p3','5200000000777'),('bB','pB','5200000000011');
      INSERT INTO "StoreProduct"("id","storeId","productId","currentStock") VALUES ('sp1','sA','p1',12),('sp2','sA','p2',-1),('sp3','sA','p3',4),('spB','sB','pB',9);
      INSERT INTO "StockMovement" VALUES ('m1','sA','p1',12),('mB','sB','pB',9);
      INSERT INTO "Sale" VALUES ('sale1','sA',NOW()-interval '30 days'),('saleB','sB',NOW());
      INSERT INTO "SaleLine" VALUES ('sl1','sale1','p2','Νερό',0.50),('slB','saleB','pB','Cola Β',1.50);
      INSERT INTO "StoreStockPackage" VALUES ('cA','sA','p1','p2'),('cB','sB','pB','pB');
      INSERT INTO "OnlineOrderLine" VALUES ('ol3','p3');
      INSERT INTO "PurchaseOrderLine" VALUES ('l1','o1','p1','Cola','MATCHED'),('l2','o1','p2','Φόρος','INFO'),('lB','oB','pB','Cola Β','MATCHED');
      INSERT INTO "PurchaseDocumentLine" VALUES ('d1','x','p1','Cola')`);
    await run(db,exec);
  }finally{
    await db?.$disconnect();
    await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(()=>{});await admin.$disconnect();
  }
}
const count=async(db,table,where='TRUE')=>(await db.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "${table}" WHERE ${where}`))[0].n;
const commit=(db,token)=>db.$transaction(tx=>commitCatalogEmpty(tx,{storeId:'sA',token,actorId:'admin'}));

test('empties one company: products, barcodes, stock and movements go; history, categories and other companies stay',{skip:!native()},()=>withDb(async db=>{
  const plan=await buildCatalogEmptyPlan(db,{storeId:'sA'});
  assert.equal(plan.ready,true,plan.blockers.join(' '));
  assert.deepEqual([plan.products,plan.barcodes,plan.stockUnits,plan.sales,plan.toDelete,plan.toArchive],[3,2,15,1,2,1]);
  assert.deepEqual(plan.archived.map(r=>r.name),['Online είδος']);
  assert.equal(publicPlan(plan).internal,undefined);
  await assert.rejects(commit(db,'0'.repeat(64)),/προεπισκόπηση/);
  await assert.rejects(commit(db,undefined),/προεπισκόπηση/);
  assert.equal(await count(db,'Product'),4);

  const result=await commit(db,plan.token);
  assert.deepEqual([result.deletedProducts,result.archivedProducts,result.deletedBarcodes],[2,1,2]);
  assert.deepEqual(await db.$queryRawUnsafe(`SELECT "id","active","sku" FROM "Product" ORDER BY 1`),[{id:'p3',active:false,sku:null},{id:'pB',active:true,sku:'A1'}]);
  assert.deepEqual(await db.$queryRawUnsafe(`SELECT "id" FROM "ProductBarcode"`),[{id:'bB'}]);
  assert.deepEqual(await db.$queryRawUnsafe(`SELECT "id" FROM "StockMovement"`),[{id:'mB'}]);
  assert.equal(await count(db,'StoreStockPackage',`"storeId"='sA'`),0);
  assert.equal(await count(db,'StoreProduct',`"storeId"='sA' AND ("active" OR "currentStock"<>0)`),0);
  assert.equal(await count(db,'StoreProduct',`"storeId"='sB' AND "currentStock"=9`),1);
  assert.equal(await count(db,'ProductCategory'),1);
  // The invoice and receipt lines stay, without a link to a product that no longer exists.
  assert.deepEqual(await db.$queryRawUnsafe(`SELECT "id","productId","resolutionStatus" AS s FROM "PurchaseOrderLine" ORDER BY 1`),
    [{id:'l1',productId:null,s:'UNRESOLVED'},{id:'l2',productId:null,s:'INFO'},{id:'lB',productId:'pB',s:'MATCHED'}]);
  assert.deepEqual(await db.$queryRawUnsafe(`SELECT "id","productId" FROM "SaleLine" ORDER BY 1`),[{id:'sl1',productId:null},{id:'slB',productId:'pB'}]);

  const [audit]=await db.$queryRawUnsafe(`SELECT "actorId","productIdsJson" AS j FROM "PlatformStoreCatalogTransferAudit"`);
  assert.equal(audit.actorId,'admin');assert.equal(audit.j.kind,'CATALOG_EMPTY');
  assert.equal(audit.j.deletedProducts.length,3);
  assert.equal(audit.j.deletedProducts.find(r=>r.id==='p1').barcodes[0].barcode,'5200000000011');
  assert.deepEqual(audit.j.lineLinks.PurchaseOrderLine.sort(),[['l1','p1'],['l2','p2']]);

  const again=await buildCatalogEmptyPlan(db,{storeId:'sA'});
  assert.equal(again.ready,false);assert.match(again.blockers[0],/ήδη άδειο/);
}));

test('refuses a working store, a shared company and data that changed after the preview',{skip:!native()},()=>withDb(async(db,exec)=>{
  const plan=await buildCatalogEmptyPlan(db,{storeId:'sA'});
  await exec(`UPDATE "StoreProduct" SET "currentStock"=11 WHERE "id"='sp1'`);
  await assert.rejects(commit(db,plan.token),/άλλαξαν/);
  await exec(`INSERT INTO "Sale" VALUES ('sale2','sA',NOW())`);
  const busy=await buildCatalogEmptyPlan(db,{storeId:'sA'});
  assert.match(busy.blockers.join(' '),/δεν λειτουργεί/);
  await assert.rejects(commit(db,busy.token),/δεν λειτουργεί/);
  await exec(`DELETE FROM "Sale" WHERE "id"='sale2';INSERT INTO "Store" VALUES ('sA2','cA','Δεύτερο',true)`);
  const shared=await buildCatalogEmptyPlan(db,{storeId:'sA'});
  assert.match(shared.blockers.join(' '),/Δεύτερο/);
  await assert.rejects(commit(db,shared.token),/Δεύτερο/);
  assert.equal(await count(db,'Product'),4);
  assert.equal(await count(db,'PlatformStoreCatalogTransferAudit'),0);
}));

test('the route is Super Admin only and needs the store name and the typed phrase',async()=>{
  const route=await readFile(new URL('../src/routes/platform-store-catalog-replace.js',import.meta.url),'utf8');
  const guard=route.search(/router\.use\(/);
  assert.ok(guard>0&&guard<route.indexOf('"/empty/preview"'),'guard before the endpoints');
  assert.match(route,/confirmation:z\.literal\(EMPTY_CONFIRMATION\)/);
  assert.match(route,/store\.name\.trim\(\)!==body\.storeName\.trim\(\)/);
});
