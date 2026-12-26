import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('joined barcodes are split once; shared ones stay and labels do not reappear',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{splitJoinedBarcodes,MARKER}=await import('../scripts/split-joined-barcodes.js');
  const schema='splitcodes_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  const codes=async id=>(await db.$queryRaw`SELECT "barcode" FROM "ProductBarcode" WHERE "productId"=${id} ORDER BY "createdAt","barcode"`).map(row=>row.barcode);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of ['CREATE TABLE "Product" ("id" text PRIMARY KEY,"companyId" text,"name" text,"active" boolean)','CREATE TABLE "Store" ("id" text PRIMARY KEY,"companyId" text)',
      'CREATE TABLE "ProductBarcode" ("id" text PRIMARY KEY,"productId" text NOT NULL,"barcode" text NOT NULL,"unitMultiplier" numeric(14,4) NOT NULL DEFAULT 1,"salePrice" numeric(14,4),"name" text,"createdAt" timestamp(3) NOT NULL DEFAULT NOW(),"updatedAt" timestamp(3) NOT NULL DEFAULT NOW(),UNIQUE("productId","barcode"))',
      'CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL,"createdAt" timestamptz DEFAULT NOW())',
      `INSERT INTO "Product" SELECT id,'co',id,true FROM unnest(ARRAY['p1','p2','p3','p4','p5','p6','p7','p8']) id`,`INSERT INTO "Product" VALUES('z','co2','z',true)`,
      `INSERT INTO "Store" VALUES('s','co'),('s2','co2')`,
      `INSERT INTO "ProductBarcode"("id","productId","barcode","unitMultiplier","salePrice","name","createdAt") VALUES
        ('b1','p1','111111,222222, 333333',1,2.5,'κουτί','2026-01-01'),('b2','p2','444444,MAOAM',1,NULL,NULL,'2026-01-01'),
        ('b3','p3','555555,666666',1,NULL,NULL,'2026-01-01'),('b3b','p3','555555',1,NULL,NULL,'2026-01-02'),('b3c','p3','666666',1,NULL,NULL,'2026-01-03'),
        ('b4','p4','777777,888888',1,NULL,NULL,'2026-01-01'),('b5','p5','888888',1,NULL,NULL,'2026-01-01'),
        ('b6','p6','ΠΑΙΧΝΙΔΙΑ 0,70',1,NULL,NULL,'2026-01-01'),('b7','p7','999991,999992',1,NULL,NULL,'2026-01-01'),('b8','p8','999992,999993',1,NULL,NULL,'2026-01-01'),
        ('bz','z','111111,888888',1,NULL,NULL,'2026-01-01')`,
      `INSERT INTO "StoreOperatorAudit" VALUES('base','co','s',NULL,'x','SHELF_LABEL_BASELINE','{"count":2,"prices":{"111111,222222, 333333":250,"222222":240,"888888":100}}',NOW())`])await run(sql);
    assert.deepEqual(await db.$transaction(splitJoinedBarcodes),{done:false,split:4,added:4,kept:3});
    assert.deepEqual(await db.$transaction(splitJoinedBarcodes),{done:true,split:0,added:0,kept:0});
    assert.deepEqual(await codes('p1'),['111111','222222','333333']);
    assert.deepEqual(await codes('p2'),['MAOAM','444444']);
    assert.deepEqual(await codes('p3'),['555555','666666']);
    assert.deepEqual(await codes('p4'),['777777,888888']);assert.deepEqual(await codes('p6'),['ΠΑΙΧΝΙΔΙΑ 0,70']);
    assert.deepEqual([await codes('p7'),await codes('p8')],[['999991,999992'],['999992,999993']]);
    assert.deepEqual(await codes('z'),['111111','888888'],'another company proves nothing');
    const same=await db.$queryRaw`SELECT DISTINCT "salePrice"::float8 AS price,"name" FROM "ProductBarcode" WHERE "productId"='p1'`;
    assert.deepEqual(same,[{price:2.5,name:'κουτί'}]);
    const [base]=await db.$queryRaw`SELECT "details" FROM "StoreOperatorAudit" WHERE "id"='base'`;
    assert.equal(base.details.prices['111111'],250);assert.equal(base.details.prices['222222'],240,'an existing entry stays');assert.equal(base.details.count,2);
    const [audit]=await db.$queryRaw`SELECT "details" FROM "StoreOperatorAudit" WHERE "id"=${`${MARKER}:co`}`;
    assert.deepEqual(audit.details.kept.map(row=>row.productId).sort(),['p4','p7','p8']);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
