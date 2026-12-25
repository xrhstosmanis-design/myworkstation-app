import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('eight carton costs become piece costs once; stock moves only where nothing was counted',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{fixPackCosts,ITEMS}=await import('../scripts/fix-diadoxou-drakou-pack-costs.js');
  const schema='packcost_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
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
      'CREATE TABLE "SupplierProductMapping" ("companyId" text,"supplierId" text,"supplierItemCode" text,"productId" text,"unitsPerPackage" numeric,"updatedAt" timestamptz)'])await run(sql);
    for(const item of ITEMS){
      await run(`INSERT INTO "Product" VALUES('${item.productId}','${item.companyId}',${item.before},NOW())`);
      await run(`INSERT INTO "StoreProduct" VALUES('${item.storeId}','${item.productId}',5,NOW())`);
      if(item.add)await run(`INSERT INTO "StockMovement" VALUES('${item.productId}','${item.storeId}','${item.productId}','PURCHASE',${item.posted},1,'PURCHASE_ORDER','o',NULL,NULL,'${item.productId}')`);
      if(item.pack)await run(`INSERT INTO "PurchaseOrderLine" VALUES('${item.pack.lineId}','o','${item.productId}',1,'PIECE',1,NOW())`);
      if(item.pack?.code)await run(`INSERT INTO "SupplierProductMapping" VALUES('${item.companyId}','${item.pack.supplierId}','${item.pack.code}','${item.productId}',1,NOW())`);
    }
    // A stocktake in the meantime stops everything, also the cards before it.
    const last=ITEMS.at(-1);
    await run(`INSERT INTO "Stocktake" VALUES('st','${last.storeId}','FINALIZED')`);
    await run(`INSERT INTO "StocktakeLine" VALUES('st','${last.productId}',5)`);
    await assert.rejects(db.$transaction(fixPackCosts),/nothing was corrected/);
    assert.equal(Number((await db.$queryRaw`SELECT "costPrice" c FROM "Product" WHERE "id"=${ITEMS[0].productId}`)[0].c),ITEMS[0].before);
    await run('DELETE FROM "StocktakeLine"');
    assert.deepEqual(await db.$transaction(fixPackCosts),{done:false,fixed:8});
    assert.deepEqual(await db.$transaction(fixPackCosts),{done:true,fixed:0});
    for(const item of ITEMS){
      const [row]=await db.$queryRaw`SELECT p."costPrice" c,sp."currentStock" s FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" WHERE p."id"=${item.productId}`;
      assert.deepEqual([Number(row.c),Number(row.s)],[item.cost,5+(item.add||0)]);
    }
    assert.deepEqual((await db.$queryRaw`SELECT "invoiceUnit" u,"stockUnitsPerInvoiceUnit" k FROM "PurchaseOrderLine" ORDER BY k`).map(row=>[row.u,Number(row.k)]),[['PACKAGE',4],['PACKAGE',12]]);
    assert.equal(Number((await db.$queryRaw`SELECT "unitsPerPackage" k FROM "SupplierProductMapping"`)[0].k),4);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
