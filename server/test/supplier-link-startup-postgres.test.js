import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {randomUUID} from 'node:crypto';import vm from 'node:vm';
const source=readFileSync(new URL('../src/supplier-item-learning-bootstrap.js',import.meta.url),'utf8');
const backfills=[...source.matchAll(/`INSERT INTO "SupplierProductLink"[\s\S]*?`/g)].map(m=>vm.runInNewContext(m[0]));
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
test('restart adds only missing supplier links and never undoes what the store changed',{skip:!isolated()},async()=>{
 assert.equal(backfills.length,2);
 const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema=`supplier_restart_${randomUUID().replaceAll('-','')}`,url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()});
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  for(const sql of [
   'CREATE TABLE "Product"(id text primary key,"companyId" text,sku text)','CREATE TABLE "Supplier"(id text primary key,"companyId" text)',
   'CREATE TABLE "SupplierProductMapping"(id text primary key,"companyId" text,"supplierId" text,"productId" text,"supplierItemCode" text,"createdAt" timestamp default now(),"updatedAt" timestamp default now(),"lastSeenAt" timestamp,"confirmedAt" timestamp)',
   'CREATE TABLE "SupplierProductLink"(id text primary key,"companyId" text,"supplierId" text,"productId" text,"supplierCode" text,active bool,source text,"createdAt" timestamptz,"updatedAt" timestamptz,UNIQUE("companyId","supplierId","productId"))',
   'CREATE TABLE "PurchaseDocument"(id text primary key,"companyId" text,"supplierId" text,status text,"documentDate" timestamp,"createdAt" timestamp)',
   'CREATE TABLE "PurchaseDocumentLine"("purchaseDocumentId" text,"productId" text,"supplierItemCode" text)',
   'CREATE TABLE "PurchaseOrder"(id text primary key,"companyId" text,"supplierId" text,status text,"awaitingInvoice" bool,"createdAt" timestamptz)',
   'CREATE TABLE "PurchaseOrderLine"("orderId" text,"productId" text,"supplierCode" text)',
   'CREATE TABLE "StoreOperatorAudit"("companyId" text,"eventType" text,details jsonb)',
   `INSERT INTO "Product" SELECT p,'c','SKU-'||p FROM unnest(ARRAY['removed','corrected','empty','transfer','archive','new-doc','new-map','by-sku','merged','emptyoff']) p`,
   `INSERT INTO "Supplier" VALUES('s','c'),('foreign','x')`,
   `INSERT INTO "SupplierProductLink" SELECT 'l-'||p,'c','s',p,code,active,source,'2026-01-01Z','2026-01-01Z' FROM (VALUES('removed','R1',false,'PURCHASE_HISTORY'),('corrected','MANUAL',true,'PRODUCT_CARD'),('empty',NULL,true,'PRODUCT_CARD'),('transfer',NULL,true,'TRANSFER'),('archive','A1',true,'ARCHIVE_IMPORT'),('emptyoff',NULL,false,'PRODUCT_CARD')) v(p,code,active,source)`,
   `INSERT INTO "PurchaseDocument" VALUES('d','c','s','APPROVED','2026-12-01','2026-12-01'),('draft','c','s','DRAFT','2026-12-02','2026-12-02'),('f','c','foreign','APPROVED','2026-12-01','2026-12-01')`,
   `INSERT INTO "PurchaseDocumentLine" SELECT 'd',p,'H-'||p FROM unnest(ARRAY['removed','corrected','empty','transfer','archive','new-doc','merged','emptyoff']) p`,
   `INSERT INTO "PurchaseDocumentLine" VALUES('draft','by-sku','DRAFT'),('f','new-doc','FOREIGN')`,
   `INSERT INTO "PurchaseOrder" VALUES('o','c','s','FINAL',false,'2026-12-03Z')`,
   `INSERT INTO "PurchaseOrderLine" VALUES('o',NULL,'sku-by-sku'),('o',NULL,'unknown'),('o',NULL,NULL),('o','new-doc','NEWEST')`,
   `INSERT INTO "SupplierProductMapping"(id,"companyId","supplierId","productId","supplierItemCode") VALUES('m1','c','s','new-map','M1'),('m2','c','s','removed','M2'),('m3','c','s','corrected','M3')`,
   `INSERT INTO "StoreOperatorAudit" VALUES('c','INVENTORY_PRODUCT_MERGE','{"sourceIds":["merged"]}')`
  ])await db.$executeRawUnsafe(sql);
  const links=()=>db.$queryRaw`SELECT "productId" AS p,"supplierId" AS s,"supplierCode" AS code,active,source,"updatedAt" AS at,xmin::text AS version FROM "SupplierProductLink" ORDER BY "productId"`;
  const before=await links();
  for(const sql of backfills)await db.$executeRawUnsafe(sql);
  const after=await links(),row=p=>after.find(x=>x.p===p),short=p=>{const r=row(p);return r&&[r.code,r.active,r.source]};
  for(const p of ['removed','corrected','transfer','archive','emptyoff'])assert.deepEqual(row(p),before.find(x=>x.p===p),p+' is not even rewritten');
  assert.deepEqual(short('empty'),['H-empty',true,'PRODUCT_CARD'],'an empty code is filled');
  assert.deepEqual(short('new-doc'),['NEWEST',true,'PURCHASE_HISTORY']);assert.deepEqual(short('new-map'),['M1',true,'INVOICE_LEARNING']);assert.deepEqual(short('by-sku'),['sku-by-sku',true,'PURCHASE_HISTORY']);
  assert.equal(row('merged'),undefined);assert.ok(after.every(x=>x.s==='s'));assert.equal(after.length,9);
  for(const sql of backfills)assert.equal(await db.$executeRawUnsafe(sql),0);assert.deepEqual(await links(),after,'a second restart writes nothing');
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
