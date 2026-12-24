import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('three carton lines become pieces: line, stock and cost once, all or nothing',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{fixPieceUnits,LINES,SCOPE}=await import('../scripts/fix-lykovrysi-piece-units.js');
  const schema='pieces_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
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
      `INSERT INTO "Store" VALUES('${SCOPE.storeId}','${SCOPE.companyId}')`,
      `INSERT INTO "PurchaseOrder" VALUES('${SCOPE.orderId}','${SCOPE.companyId}','${SCOPE.storeId}','INVOICED')`])await run(sql);
    for(const item of LINES){
      await run(`INSERT INTO "Product" VALUES('${item.productId}','${SCOPE.companyId}',0.02,NOW())`);
      await run(`INSERT INTO "StoreProduct" VALUES('${SCOPE.storeId}','${item.productId}',${item.quantity*item.factor},NOW())`);
      await run(`INSERT INTO "PurchaseOrderLine" VALUES('${item.lineId}','${SCOPE.orderId}','${item.productId}',${item.quantity},'PACKAGE',${item.factor},NOW())`);
      await run(`INSERT INTO "StockMovement" VALUES('${item.lineId}','${SCOPE.storeId}','${item.productId}','PURCHASE',${item.quantity*item.factor},0.02,'PURCHASE_ORDER','${SCOPE.orderId}',NULL,NULL,'${item.lineId}')`);
    }
    const last=LINES[2];
    await run(`UPDATE "PurchaseOrderLine" SET "stockUnitsPerInvoiceUnit"=20 WHERE "id"='${last.lineId}'`);
    await assert.rejects(db.$transaction(fixPieceUnits),/nothing was corrected/);
    assert.equal(Number((await db.$queryRaw`SELECT SUM("currentStock") s FROM "StoreProduct"`)[0].s),48+108+180);
    await run(`UPDATE "PurchaseOrderLine" SET "stockUnitsPerInvoiceUnit"=60 WHERE "id"='${last.lineId}'`);
    assert.deepEqual(await db.$transaction(fixPieceUnits),{done:false,fixed:3});
    assert.deepEqual(await db.$transaction(fixPieceUnits),{done:true,fixed:0});
    for(const item of LINES){
      const [row]=await db.$queryRaw`SELECT l."invoiceUnit" u,l."stockUnitsPerInvoiceUnit" f,sp."currentStock" s,p."costPrice" c,(SELECT SUM("quantity") FROM "StockMovement" m WHERE m."productId"=p."id") m
        FROM "PurchaseOrderLine" l JOIN "StoreProduct" sp ON sp."productId"=l."productId" JOIN "Product" p ON p."id"=l."productId" WHERE l."id"=${item.lineId}`;
      assert.deepEqual([row.u,...[row.f,row.s,row.c,row.m].map(Number)],['PIECE',1,item.quantity,item.cost,item.quantity]);
    }
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
