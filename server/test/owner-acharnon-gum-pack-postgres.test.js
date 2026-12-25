import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('one gum set becomes 500 pieces once: line, stock and cost, all or nothing',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{fixGumPack,SCOPE}=await import('../scripts/fix-acharnon-loose-gum-pack.js');
  const schema='gumpack_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of ['CREATE TABLE "Store" ("id" text PRIMARY KEY,"companyId" text,"active" boolean DEFAULT true)',
      'CREATE TABLE "Product" ("id" text PRIMARY KEY,"companyId" text,"costPrice" numeric(14,6),"updatedAt" timestamptz)',
      'CREATE TABLE "StoreProduct" ("storeId" text,"productId" text,"currentStock" numeric(14,4),"updatedAt" timestamptz)',
      'CREATE TABLE "PurchaseOrder" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"status" text)',
      'CREATE TABLE "PurchaseOrderLine" ("id" text PRIMARY KEY,"orderId" text,"productId" text,"quantity" numeric,"invoiceUnit" text,"stockUnitsPerInvoiceUnit" numeric,"updatedAt" timestamptz)',
      'CREATE TABLE "StockMovement" ("id" text PRIMARY KEY,"storeId" text,"productId" text,"movementType" text,"quantity" numeric,"unitCost" numeric,"sourceType" text,"sourceId" text,"note" text,"createdByUserId" text,"idempotencyKey" text UNIQUE)',
      'CREATE TABLE "Stocktake" ("id" text PRIMARY KEY,"storeId" text,"status" text)',
      'CREATE TABLE "StocktakeLine" ("stocktakeId" text,"productId" text,"countedQuantity" numeric)',
      'CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL)',
      'ALTER TABLE "PurchaseOrderLine" ADD COLUMN "netAmount" numeric',
      `INSERT INTO "Store" VALUES('${SCOPE.storeId}','${SCOPE.companyId}')`,
      `INSERT INTO "PurchaseOrder" VALUES('${SCOPE.orderId}','${SCOPE.companyId}','${SCOPE.storeId}','INVOICED')`,
      `INSERT INTO "Product" VALUES('${SCOPE.productId}','${SCOPE.companyId}',11.4,NOW())`,
      `INSERT INTO "StoreProduct" VALUES('${SCOPE.storeId}','${SCOPE.productId}',2,NOW())`,
      `INSERT INTO "PurchaseOrderLine" VALUES('${SCOPE.lineId}','${SCOPE.orderId}','${SCOPE.productId}',1,'PIECE',1,NOW(),22.79)`,
      `INSERT INTO "StockMovement" VALUES('m','${SCOPE.storeId}','${SCOPE.productId}','PURCHASE',3,11.4,'PURCHASE_ORDER','${SCOPE.orderId}',NULL,NULL,'m')`])await run(sql);
    await assert.rejects(db.$transaction(fixGumPack),/nothing was corrected/);
    await run(`UPDATE "StockMovement" SET "quantity"=2`);
    // Three gums sold in the meantime stay sold.
    await run(`UPDATE "StoreProduct" SET "currentStock"=-1`);
    assert.deepEqual(await db.$transaction(fixGumPack),{done:false,fixed:1});
    assert.deepEqual(await db.$transaction(fixGumPack),{done:true,fixed:0});
    const [row]=await db.$queryRaw`SELECT l."invoiceUnit" u,l."stockUnitsPerInvoiceUnit" f,sp."currentStock" s,p."costPrice" c,(SELECT SUM("quantity") FROM "StockMovement") m FROM "PurchaseOrderLine" l,"StoreProduct" sp,"Product" p`;
    assert.deepEqual([row.u,...[row.f,row.s,row.c,row.m].map(Number)],['PACKAGE',500,497,0.04558,500]);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
