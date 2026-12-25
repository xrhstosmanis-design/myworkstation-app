import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('old merges: POS buttons follow the last card that stayed, once',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{fixMergedButtons}=await import('../scripts/fix-merged-pos-buttons.js');
  const schema='posbuttons_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  const codes=async id=>{const [row]=await db.$queryRaw`SELECT "layoutJson","version" FROM "StorePosLayout" WHERE "storeId"=${id}`;return [row.layoutJson.categories[0].productCodes,row.version]};
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of ['CREATE TABLE "Product" ("id" text PRIMARY KEY,"companyId" text,"name" text,"active" boolean)',
      'CREATE TABLE "StoreProduct" ("storeId" text,"productId" text,"active" boolean)',
      'CREATE TABLE "StorePosLayout" ("storeId" text PRIMARY KEY,"companyId" text,"layoutJson" jsonb,"version" int DEFAULT 1,"publishedBy" text,"publishedAt" timestamptz)',
      'CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL,"createdAt" timestamptz DEFAULT NOW())',
      `INSERT INTO "Product" VALUES('old-1','co','Τράπουλα',false),('mid-1','co','Τράπουλα',false),('new-1','co','Τράπουλα',true),('old-2','co','Again active',true),('new-2','co','X',true),('old-3','co','Y',false),('new-3','co','Y',true)`,
      `INSERT INTO "StoreProduct" VALUES('a','new-1',true),('a','new-2',true),('a','new-3',false),('b','new-1',true)`,
      `INSERT INTO "StorePosLayout"("storeId","companyId","layoutJson") VALUES('a','co','{"quickKeys":[],"categories":[{"label":"ΨΙΛΙΚΑ","productCodes":["z","old-1","new-1","old-2","old-3"]}]}'),('b','co','{"quickKeys":[],"categories":[{"productCodes":["old-1"]}]}')`,
      `INSERT INTO "StoreOperatorAudit" VALUES
        ('m1','co','a',NULL,'x','INVENTORY_PRODUCT_MERGE','{"sourceIds":["old-1"],"result":{"targetId":"mid-1"}}',NOW()-interval '3 day'),
        ('m2','co','a',NULL,'x','INVENTORY_PRODUCT_MERGE','{"sourceIds":["mid-1"],"result":{"targetId":"new-1"}}',NOW()-interval '2 day'),
        ('m3','co','a',NULL,'x','INVENTORY_PRODUCT_MERGE','{"sourceIds":["old-2"],"result":{"targetId":"new-2"}}',NOW()),
        ('m4','co','a',NULL,'x','INVENTORY_PRODUCT_MERGE','{"sourceIds":["old-3"],"result":{"targetId":"new-3"}}',NOW())`])await run(sql);
    assert.deepEqual(await db.$transaction(fixMergedButtons),{done:false,fixed:1});
    assert.deepEqual(await db.$transaction(fixMergedButtons),{done:true,fixed:0});
    assert.deepEqual(await codes('a'),[['z','new-1','old-2','old-3'],2]);
    assert.deepEqual(await codes('b'),[['old-1'],1],'a merge of another store proves nothing');
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
