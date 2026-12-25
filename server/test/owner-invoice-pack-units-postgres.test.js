import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('two invoices get their real pack size once, without any stock, cost card or payment change',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{fixInvoicePackUnits,LINES,STORE_ID,MARKER}=await import('../scripts/fix-diadoxou-invoice-pack-units.js');
  assert.equal(new Set(LINES.map(line=>line[0])).size,17);
  const schema='packunits_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of ['CREATE TABLE "Product" ("id" text PRIMARY KEY,"companyId" text,"name" text,"costPrice" numeric(14,6),"salePrice" numeric,"updatedAt" timestamptz)',
      'CREATE TABLE "StoreProduct" ("storeId" text,"productId" text,"currentStock" numeric(14,4),"salePrice" numeric,"costPriceOverride" numeric,"updatedAt" timestamptz)',
      'CREATE TABLE "PurchaseOrder" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"supplierId" text,"status" text,"invoiceNumber" text,"awaitingInvoice" boolean DEFAULT false,"reopenVersion" integer DEFAULT 0,"invoicedAt" timestamptz DEFAULT NOW(),"finalizedAt" timestamptz,"updatedAt" timestamptz)',
      'CREATE TABLE "PurchaseOrderLine" ("id" text PRIMARY KEY,"orderId" text,"productId" text,"supplierCode" text,"description" text,"quantity" numeric,"netAmount" numeric,"exciseTotal" numeric DEFAULT 0,"invoiceUnit" text DEFAULT \'PIECE\',"stockUnitsPerInvoiceUnit" numeric DEFAULT 1,"updatedAt" timestamptz)',
      'CREATE TABLE "PurchaseOrderPosting" ("orderId" text)',
      'CREATE TABLE "StockMovement" ("id" text PRIMARY KEY,"storeId" text,"productId" text,"movementType" text,"quantity" numeric,"unitCost" numeric,"sourceType" text,"sourceId" text,"note" text,"createdByUserId" text,"idempotencyKey" text UNIQUE,"createdAt" timestamptz DEFAULT NOW())',
      'CREATE TABLE "Stocktake" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"status" text,"finalizedAt" timestamptz)',
      'CREATE TABLE "StocktakeLine" ("stocktakeId" text,"productId" text,"countedQuantity" numeric,"countedAt" timestamptz)',
      'CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL)',
      'CREATE TABLE "SupplierProductMapping" ("companyId" text,"supplierId" text,"supplierItemCode" text,"productId" text,"unitsPerPackage" numeric,"updatedAt" timestamptz)'])await run(sql);
    for(const order of ['free','posted'])await run(`INSERT INTO "PurchaseOrder"("id","companyId","storeId","supplierId","status","invoiceNumber") VALUES('${order}','c','${STORE_ID}','sup','INVOICED','${order}')`);
    await run(`INSERT INTO "Stocktake" VALUES('st','c','${STORE_ID}','FINALIZED',NOW()+interval '1 day')`);
    for(const [index,[lineId,factor,value]] of LINES.entries()){
      const order=index<15?'free':'posted',product='p'+index;
      await run(`INSERT INTO "Product" VALUES('${product}','c','${product}',0.5,99,NOW())`);
      await run(`INSERT INTO "StoreProduct" VALUES('${STORE_ID}','${product}',7,NULL,NULL,NOW())`);
      await run(`INSERT INTO "PurchaseOrderLine"("id","orderId","productId","supplierCode","quantity","netAmount") VALUES('${lineId}','${order}','${product}','${index}',1,${value})`);
      await run(`INSERT INTO "SupplierProductMapping" VALUES('c','sup','${index}','${product}',${factor},NOW())`);
      if(order==='posted'){
        await run(`INSERT INTO "StockMovement"("id","storeId","productId","movementType","quantity","sourceId") VALUES('${product}','${STORE_ID}','${product}','PURCHASE',1,'posted')`);
        await run(`INSERT INTO "StocktakeLine" VALUES('st','${product}',7,NOW()+interval '1 day')`);
      }
    }
    const state=async()=>(await db.$queryRawUnsafe(`SELECT (SELECT string_agg("productId"||"currentStock",',' ORDER BY "productId") FROM "StoreProduct") s,(SELECT COUNT(*)::int FROM "StockMovement") m,(SELECT string_agg("id"||"costPrice",',' ORDER BY "id") FROM "Product") c,(SELECT string_agg("id"||"quantity"||"netAmount",',' ORDER BY "id") FROM "PurchaseOrderLine") l`))[0];
    const packs=async()=>Object.fromEntries((await db.$queryRawUnsafe('SELECT "id","stockUnitsPerInvoiceUnit"::float8 f FROM "PurchaseOrderLine"')).map(row=>[row.id,row.f]));
    const before=await state();
    // Without the recorded «no stock» decision nothing at all is changed.
    await assert.rejects(fixInvoicePackUnits(db),/NO_STOCK_POSTING.*nothing was corrected/);
    assert.ok(Object.values(await packs()).every(factor=>factor===1));
    await run(`INSERT INTO "StoreOperatorAudit" VALUES('x','c','${STORE_ID}',NULL,'a','INVOICE_STOCK_LINES_EXCLUDED','${JSON.stringify({orderId:'free',reopenVersion:0,excludedStockLineIds:LINES.slice(0,15).map(line=>line[0])})}')`);
    // A changed amount stops every line.
    await run(`UPDATE "PurchaseOrderLine" SET "netAmount"="netAmount"+1 WHERE "id"='${LINES[3][0]}'`);
    await assert.rejects(fixInvoicePackUnits(db),/nothing was corrected/);
    await run(`UPDATE "PurchaseOrderLine" SET "netAmount"="netAmount"-1 WHERE "id"='${LINES[3][0]}'`);
    assert.deepEqual(await fixInvoicePackUnits(db),{done:false,fixed:17});
    assert.deepEqual(await fixInvoicePackUnits(db),{done:true,fixed:0});
    assert.deepEqual(await packs(),Object.fromEntries(LINES.map(([lineId,factor])=>[lineId,factor])));
    assert.deepEqual(await state(),before,'stock, movements, card costs and invoice amounts stay the same');
    const [audit]=await db.$queryRawUnsafe(`SELECT COUNT(*)::int n FROM "StoreOperatorAudit" WHERE "eventType"='PURCHASE_PACK_REPAIR' AND "actorId"='${MARKER}'`);assert.equal(audit.n,17);
  }finally{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await db.$disconnect();await admin.$disconnect()}
});
