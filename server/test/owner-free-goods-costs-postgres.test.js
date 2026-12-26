import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('the correction runs before the application starts',async()=>{
  const start=JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).scripts.start;
  assert.match(start,/restore-free-goods-costs\.js && node server\/scripts\/restore-token-goods-costs\.js && node server\/scripts\/fix-lykovrysi-piece-units\.js && node server\/scripts\/move-rizareiou-loose-gum-barcodes\.js && node server\/scripts\/fix-acharnon-loose-gum-pack\.js && node server\/scripts\/fix-diadoxou-drakou-pack-costs\.js && node server\/scripts\/fix-rizareiou-double-pack-stock\.js && node server\/scripts\/fix-merged-pos-buttons\.js && node server\/scripts\/fix-diadoxou-invoice-pack-units\.js && node server\/scripts\/relink-drakou-catalog-replace-purchases\.js && node server\/scripts\/relink-drakou-pack-history\.js && node server\/scripts\/restore-low-costs-20261226\.js && node server\/scripts\/link-drakou-old-sale-lines\.js && node server\/scripts\/split-joined-barcodes\.js && node server\/scripts\/fix-shared-barcodes-20261226\.js && node server\/scripts\/fix-shared-barcodes-2-20261226\.js && node server\/scripts\/enable-card-service-fee-20261226\.js && npm run start -w server$/);
});

test('proved costs replace only a zero cost, once, with an audit row per store',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{restoreCosts,COSTS}=await import('../scripts/restore-free-goods-costs.js');
  const schema='costs_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await run('CREATE TABLE "Product" ("id" text PRIMARY KEY,"companyId" text,"costPrice" numeric(14,6),"updatedAt" timestamptz)');
    await run(`CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL,"createdAt" timestamptz NOT NULL DEFAULT NOW())`);
    for(const [index,item] of COSTS.entries())await run(`INSERT INTO "Product" VALUES('${item.productId}','${item.companyId}',${index?0:0.9},NOW())`);
    await run(`INSERT INTO "Product" VALUES('other','${COSTS[0].companyId}',0,NOW())`);
    const cost=async id=>Number((await db.$queryRaw`SELECT "costPrice" FROM "Product" WHERE "id"=${id}`)[0].costPrice);
    assert.deepEqual(await db.$transaction(restoreCosts),{done:false,restored:COSTS.length-1});
    assert.equal(await cost(COSTS[0].productId),0.9,'a cost set meanwhile stays');
    for(const item of COSTS.slice(1))assert.equal(await cost(item.productId),item.costPrice);
    assert.equal(await cost('other'),0);
    const audits=await db.$queryRaw`SELECT * FROM "StoreOperatorAudit" ORDER BY "id"`;
    assert.deepEqual(audits.map(row=>row.details.products.length),[1,3]);
    await run(`UPDATE "Product" SET "costPrice"=0 WHERE "id"='${COSTS[1].productId}'`);
    assert.equal((await db.$transaction(restoreCosts)).done,true);
    assert.equal(await cost(COSTS[1].productId),0,'runs once');
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
