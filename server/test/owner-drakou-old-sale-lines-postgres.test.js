import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('old sale lines get only the proved card, once, with nothing else changed',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{linkOldSaleLines,SCOPE,PAIRS}=await import('../scripts/link-drakou-old-sale-lines.js');
  const schema='salelines_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  const {companyId:co,storeId:st}=SCOPE,veo=PAIRS.find(([name])=>name==='VEO VIOLET')[1];
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of ['CREATE TABLE "Product" ("id" text PRIMARY KEY,"companyId" text,"name" text,"active" boolean)',
      'CREATE TABLE "Sale" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"occurredAt" timestamp)',
      'CREATE TABLE "SaleLine" ("id" text PRIMARY KEY,"saleId" text,"productId" text,"description" text,"lineTotal" numeric)',
      'CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL,"createdAt" timestamptz DEFAULT NOW())',
      `INSERT INTO "Product" VALUES('water','${co}','ΝΕΡΟ 500ML',true),('off','${co}','OFF',false),('two-a','${co}','TWO',true),('two-b','${co}','TWO',true),('${veo}','${co}','VEO Violet Click',true),('foreign','x','ONLY X',true)`,
      `INSERT INTO "Sale" VALUES('old','${co}','${st}','2026-12-17'),('new','${co}','${st}','2026-12-20'),('other','x','y','2026-12-17')`,
      `INSERT INTO "SaleLine" VALUES('a','old',NULL,'ΝΕΡΟ 500ML',0.5),('b','old',NULL,'VEO   VIOLET',6),('c','old',NULL,'OFF',1),('d','old',NULL,'TWO',1),('e','old',NULL,'ONLY X',1),
        ('f','old','kept','ΝΕΡΟ 500ML',1),('g','new',NULL,'ΝΕΡΟ 500ML',1),('h','other',NULL,'ΝΕΡΟ 500ML',1)`])await run(sql);
    assert.deepEqual(await db.$transaction(linkOldSaleLines),{done:false,linked:2,left:3});
    assert.deepEqual(await db.$transaction(linkOldSaleLines),{done:true,linked:0,left:0});
    const rows=await db.$queryRaw`SELECT "id","productId","lineTotal"::float8 AS total FROM "SaleLine" ORDER BY "id"`;
    assert.deepEqual(rows.map(row=>row.productId),['water',veo,null,null,null,'kept',null,null]);
    assert.deepEqual(rows.map(row=>row.total),[0.5,6,1,1,1,1,1,1]);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
