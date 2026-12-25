import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('every extra is one more pack conversion of the same line',async()=>{
  const {LINES}=await import('../scripts/fix-rizareiou-double-pack-stock.js');
  assert.equal(LINES.length,34);
  assert.equal(new Set(LINES.map(line=>line[0]+line[1])).size,34);
  for(const [,,entered,wanted,cost] of LINES)assert.ok(entered>wanted&&entered<2*wanted&&cost>0);
});

test('extra pieces leave once; counted, changed and would-be-negative cards stay',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{fixDoublePacks,LINES,COSTS,RIZAREIOU,DIADOXOU}=await import('../scripts/fix-rizareiou-double-pack-stock.js');
  const schema='doublepack_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  const stock=async id=>Number((await db.$queryRaw`SELECT "currentStock" s FROM "StoreProduct" WHERE "productId"=${id}`)[0].s);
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
      'ALTER TABLE "StockMovement" ADD COLUMN "createdAt" timestamptz DEFAULT NOW()','ALTER TABLE "Stocktake" ADD COLUMN "finalizedAt" timestamptz'])await run(sql);
    for(const [orderId,productId,entered] of LINES){
      await run(`INSERT INTO "StoreProduct" VALUES('${RIZAREIOU.storeId}','${productId}',300,NOW())`);
      await run(`INSERT INTO "StockMovement"("id","storeId","productId","movementType","quantity","sourceType","sourceId") VALUES('${productId}','${RIZAREIOU.storeId}','${productId}','PURCHASE',${entered},'PURCHASE_ORDER','${orderId}')`);
    }
    for(const item of COSTS)await run(`INSERT INTO "Product" VALUES('${item.idPrefix}x','${DIADOXOU.companyId}',${item.before},NOW())`);
    const [negative,counted,changed,before,normal]=LINES.map(line=>line[1]);
    await run(`UPDATE "StoreProduct" SET "currentStock"=1 WHERE "productId"='${negative}'`);
    await run(`INSERT INTO "Stocktake" VALUES('after','${RIZAREIOU.storeId}','FINALIZED',NOW()+interval '1 day'),('before','${RIZAREIOU.storeId}','FINALIZED',NOW()-interval '1 day')`);
    await run(`INSERT INTO "StocktakeLine" VALUES('after','${counted}',5),('before','${before}',5)`);
    await run(`UPDATE "StockMovement" SET "quantity"="quantity"-1 WHERE "productId"='${changed}'`);
    assert.deepEqual(await db.$transaction(fixDoublePacks),{done:false,fixed:31,skipped:3,costs:3});
    assert.deepEqual(await db.$transaction(fixDoublePacks),{done:true,fixed:0,skipped:0,costs:0});
    assert.deepEqual([await stock(negative),await stock(counted),await stock(changed)],[1,300,300]);
    for(const id of [before,normal]){const line=LINES.find(item=>item[1]===id);assert.equal(await stock(id),300-(line[2]-line[3]))}
    assert.deepEqual((await db.$queryRaw`SELECT "costPrice" c FROM "Product" ORDER BY 1`).map(row=>Number(row.c)),[0.694167,0.694375,0.755]);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
