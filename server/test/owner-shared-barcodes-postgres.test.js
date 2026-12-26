import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('shared barcodes stay on their own card; merged cards get one row per code',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{fixSharedBarcodes,STORES,VEEV_OLD,VEEV_X}=await import('../scripts/fix-shared-barcodes-20261226.js'),{splitCardBarcodes}=await import('../src/lib/product-barcode-codes.js');
  const schema='sharedcodes_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  const codes=async id=>(await db.$queryRaw`SELECT "barcode" FROM "ProductBarcode" WHERE "productId"=${id} ORDER BY "barcode"`).map(row=>row.barcode);
  const [s,other]=STORES,[veev,zagori,bread]=s.pairs,[halls,haribo]=s.merged;
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of ['CREATE TABLE "Product" ("id" text PRIMARY KEY,"companyId" text,"name" text,"active" boolean DEFAULT true,"updatedAt" timestamptz)',
      'CREATE TABLE "ProductBarcode" ("id" text PRIMARY KEY,"productId" text NOT NULL,"barcode" text NOT NULL,"unitMultiplier" numeric(14,4) NOT NULL DEFAULT 1,"salePrice" numeric(14,4),"name" text,"createdAt" timestamp(3) NOT NULL DEFAULT NOW(),"updatedAt" timestamp(3) NOT NULL DEFAULT NOW(),UNIQUE("productId","barcode"))',
      'CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL,"createdAt" timestamptz DEFAULT NOW())'])await run(sql);
    for(const id of [veev[0],zagori[0],zagori[3],bread[0],bread[3],halls,haribo])await run(`INSERT INTO "Product"("id","companyId","name") VALUES('${id}','${s.companyId}','x')`);
    await run(`INSERT INTO "Product"("id","companyId","name") VALUES('${s.veevX}','${s.companyId}','${VEEV_OLD}'),('${other.veevX}','${other.companyId}','${VEEV_OLD}')`);
    await run(`INSERT INTO "ProductBarcode"("id","productId","barcode") VALUES('1','${veev[0]}','5201222667827,5201222666813'),('2','${s.veevX}','5201222667827'),
      ('3','${zagori[0]}','5201627000335, 5201627261095'),('4','${zagori[3]}','5201627000335'),('5','${bread[0]}','5200345799750,5200111851415'),
      ('6','${halls}','57026404'),('7','${halls}','57026404,50985104,84198945'),('8','${haribo}','9002975328548'),('9','${haribo}','9002975328548,9002975399999')`);
    await run(`INSERT INTO "StoreOperatorAudit" VALUES('base','${s.companyId}','${s.storeId}',NULL,'x','SHELF_LABEL_BASELINE','{"prices":{"5201222667827,5201222666813":320,"57026404,50985104,84198945":120,"57026404":0}}',NOW())`);
    assert.deepEqual(await db.$transaction(fixSharedBarcodes),{moved:2,renamed:1,cleaned:2});
    assert.deepEqual(await db.$transaction(fixSharedBarcodes),{moved:0,renamed:0,cleaned:0});
    assert.deepEqual(await codes(veev[0]),['5201222666813']);assert.deepEqual(await codes(s.veevX),['5201222667827']);
    assert.deepEqual(await codes(zagori[0]),['5201627261095']);
    assert.deepEqual(await codes(bread[0]),['5200345799750,5200111851415'],'no change without a card that owns the code');
    assert.deepEqual(await codes(halls),['50985104','57026404','84198945']);assert.deepEqual(await codes(haribo),['9002975328548','9002975399999']);
    const names=await db.$queryRaw`SELECT "id","name" FROM "Product" WHERE "id"=ANY(${[s.veevX,other.veevX]}::text[])`;
    assert.equal(names.find(row=>row.id===s.veevX).name,VEEV_X);assert.equal(names.find(row=>row.id===other.veevX).name,VEEV_OLD);
    const {prices}=(await db.$queryRaw`SELECT "details" FROM "StoreOperatorAudit" WHERE "id"='base'`)[0].details;
    assert.equal(prices['5201222666813'],320);assert.equal(prices['84198945'],120);assert.equal(prices['57026404'],0,'a saved price stays');
    // Card save: a joined value is kept only while another card shares a code.
    const row={barcode:'5200345799750,5200111851415',unitMultiplier:1};
    assert.equal((await splitCardBarcodes(db,bread[0],[row])).length,2);
    await run(`INSERT INTO "ProductBarcode"("id","productId","barcode") VALUES('10','${bread[3]}','5200111851415')`);
    assert.deepEqual(await splitCardBarcodes(db,bread[0],[row]),[row]);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
