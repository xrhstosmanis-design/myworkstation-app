import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('remaining shared barcodes move to their card and the X card is created once, without stock',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{fixSharedBarcodes2,STORES,X_NAME,X_CODE}=await import('../scripts/fix-shared-barcodes-2-20261226.js');
  const schema='sharedtwo_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  const codes=async id=>(await db.$queryRaw`SELECT "barcode" FROM "ProductBarcode" WHERE "productId"=${id} ORDER BY "barcode"`).map(row=>row.barcode);
  const s=STORES[2],[pringles,wind,amaretti,fuze,soda]=s.drops,plain=s.strawberry;
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of ['CREATE TABLE "Product" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"sku" text,"name" text,"vatRate" numeric(6,3) DEFAULT 24,"salePrice" numeric(14,4),"active" boolean DEFAULT true,"masterProductId" text,"createdAt" timestamp(3) NOT NULL DEFAULT NOW(),"updatedAt" timestamp(3) NOT NULL DEFAULT NOW(),UNIQUE("companyId","sku"))',
      'CREATE TABLE "StoreProduct" ("id" text PRIMARY KEY,"storeId" text,"productId" text,"salePrice" numeric(14,4),"currentStock" numeric(14,4),"active" boolean DEFAULT true,"createdAt" timestamp(3) DEFAULT NOW(),"updatedAt" timestamp(3) DEFAULT NOW(),UNIQUE("storeId","productId"))',
      'CREATE TABLE "ProductBarcode" ("id" text PRIMARY KEY,"productId" text NOT NULL,"barcode" text NOT NULL,"unitMultiplier" numeric(14,4) NOT NULL DEFAULT 1,"salePrice" numeric(14,4),"name" text,"createdAt" timestamp(3) NOT NULL DEFAULT NOW(),"updatedAt" timestamp(3) NOT NULL DEFAULT NOW(),UNIQUE("productId","barcode"))',
      'CREATE TABLE "SupplierProductMapping" ("id" text PRIMARY KEY,"companyId" text,"productId" text,"supplierItemCode" text,"updatedAt" timestamptz)',
      'CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL,"createdAt" timestamptz DEFAULT NOW())'])await run(sql);
    let sku=100;for(const id of [...s.drops.flatMap(row=>[row[0],row[2]]),plain])await run(`INSERT INTO "Product"("id","companyId","sku","name","salePrice") VALUES('${id}','${s.companyId}','${sku++}','${id}',3.2)`);
    await run(`INSERT INTO "StoreProduct"("id","storeId","productId","salePrice","currentStock") VALUES('sp','${s.storeId}','${plain}',3.2,48)`);
    const rows=[[pringles[0],'5053990127665, 5053990155941'],[pringles[2],'5053990127665'],[wind[0],'5204555212566, 9999711581135'],[wind[2],'5204555211316, 5204555211316, 9999711581135'],
      [amaretti[0],'5201008005119, 649396413898, 5201008416502'],[amaretti[2],'5201008416502'],[soda[0],'5201277250241, 5201277250029'],[soda[2],'5201277250029, 5201277253396'],
      [fuze[0],'5449000270139, 5449000235770'],[plain,'5201222666752'],[plain,X_CODE]];
    for(const [index,[id,code]] of rows.entries())await run(`INSERT INTO "ProductBarcode"("id","productId","barcode") VALUES('${index}','${id}','${code}')`);
    await run(`INSERT INTO "SupplierProductMapping" VALUES('m1','${s.companyId}','${plain}','019279',NOW()),('m2','${s.companyId}','${plain}','019292',NOW()),('m3','${s.companyId}','${plain}','00320-00 019292',NOW())`);
    await run(`INSERT INTO "StoreOperatorAudit" VALUES('base','${s.companyId}','${s.storeId}',NULL,'x','SHELF_LABEL_BASELINE','{"prices":{"5201008416502":120}}',NOW())`);
    assert.deepEqual(await db.$transaction(fixSharedBarcodes2),{moved:4,created:1});
    assert.deepEqual(await db.$transaction(fixSharedBarcodes2),{moved:0,created:0});
    assert.deepEqual(await codes(pringles[0]),['5053990155941']);assert.deepEqual(await codes(wind[0]),['5204555212566']);
    assert.deepEqual(await codes(wind[2]),['5204555211316','9999711581135']);
    assert.deepEqual(await codes(amaretti[0]),['5201008005119']);assert.deepEqual(await codes(amaretti[2]),['5201008416502','649396413898']);
    assert.deepEqual(await codes(soda[0]),['5201277250241']);assert.deepEqual(await codes(soda[2]),['5201277250029','5201277253396']);
    assert.deepEqual(await codes(fuze[0]),['5449000270139, 5449000235770'],'no change while the owner card lacks the code');
    const [card]=await db.$queryRaw`SELECT p."id",p."sku",p."salePrice"::float8 AS price,s."currentStock"::float8 AS stock FROM "Product" p JOIN "StoreProduct" s ON s."productId"=p."id" WHERE p."name"=${X_NAME}`;
    assert.equal(card.price,3.2);assert.equal(card.stock,0);assert.equal(Number(card.sku),sku);
    assert.deepEqual(await codes(card.id),[X_CODE]);assert.deepEqual(await codes(plain),['5201222666752']);
    const maps=await db.$queryRaw`SELECT "id","productId" FROM "SupplierProductMapping" ORDER BY "id"`;
    assert.deepEqual(maps.map(row=>row.productId),[plain,card.id,card.id]);
    assert.equal((await db.$queryRaw`SELECT "currentStock"::float8 AS stock FROM "StoreProduct" WHERE "id"='sp'`)[0].stock,48);
    const {prices}=(await db.$queryRaw`SELECT "details" FROM "StoreOperatorAudit" WHERE "id"='base'`)[0].details;assert.equal(prices['649396413898'],120);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
