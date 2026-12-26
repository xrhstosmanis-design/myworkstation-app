import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('the 49 costs return only where the old invoices still hold them, once, with one audit row',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{restoreDiadoxouCosts,COSTS,SCOPE,MARKER,INVOICES}=await import('../scripts/restore-diadoxou-costs-20261226.js');
  assert.equal(new Set(COSTS.map(([id])=>id)).size,49);
  const schema='costs_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await run('CREATE TABLE "Product" ("id" text PRIMARY KEY,"companyId" text,"costPrice" numeric(14,6),"updatedAt" timestamptz)');
    await run('CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL)');
    for(const [index,[id,wrong]] of COSTS.entries())await run(`INSERT INTO "Product" VALUES('${id}','${index===1?'other':SCOPE.companyId}',${index?wrong:9},NOW())`);
    await run('CREATE TABLE "PurchaseDocument" ("id" text PRIMARY KEY,"companyId" text,"documentDate" timestamp,"updatedAt" timestamptz)');
    await run('CREATE TABLE "PurchaseOrder" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"status" text,"sourceDocumentId" text)');
    for(const [index,id] of [...INVOICES,'unrelated'].entries()){
      await run(`INSERT INTO "PurchaseDocument" VALUES('src-${id}','${SCOPE.companyId}','2026-10-2${index}',NULL),('${id}','${SCOPE.companyId}','2026-12-26 10:25:51',NULL)`);
      await run(`INSERT INTO "PurchaseOrder" VALUES('${id}','${SCOPE.companyId}','${SCOPE.storeId}','INVOICED','src-${id}')`);
    }
    const cost=async index=>Number((await db.$queryRaw`SELECT "costPrice" FROM "Product" WHERE "id"=${COSTS[index][0]}`)[0].costPrice);
    assert.deepEqual(await db.$transaction(restoreDiadoxouCosts),{done:false,restored:47,dated:6});
    assert.equal(await cost(0),9,'a cost set meanwhile stays');assert.equal(await cost(1),COSTS[1][1],'another company stays');
    for(let index=2;index<COSTS.length;index++)assert.equal(await cost(index),COSTS[index][2]);
    const dates=await db.$queryRaw`SELECT "id",to_char("documentDate",'YYYY-MM-DD') AS "day" FROM "PurchaseDocument" WHERE "id" NOT LIKE 'src-%'`;
    for(const {id,day} of dates)assert.equal(day,id==='unrelated'?'2026-12-26':`2026-10-2${INVOICES.indexOf(id)}`);
    const audits=await db.$queryRaw`SELECT * FROM "StoreOperatorAudit"`;
    assert.equal(audits.length,1);assert.equal(audits[0].id,MARKER);assert.equal(audits[0].details.products.length,47);
    await run(`UPDATE "Product" SET "costPrice"=${COSTS[2][1]} WHERE "id"='${COSTS[2][0]}'`);
    assert.deepEqual(await db.$transaction(restoreDiadoxouCosts),{done:true,restored:0,dated:0});
    assert.equal(await cost(2),COSTS[2][1],'runs once');
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});

test('the restore runs from the earlier cost step, before the application starts',async()=>{
  const {readFile}=await import('node:fs/promises'),read=path=>readFile(new URL(path,import.meta.url),'utf8');
  assert.match(JSON.parse(await read('../../package.json')).scripts.start,/restore-low-costs-20261226\.js && .*npm run start -w server$/);
  assert.match(await read('../scripts/restore-low-costs-20261226.js'),/prisma\.\$transaction\(restoreDiadoxouCosts/);
});
