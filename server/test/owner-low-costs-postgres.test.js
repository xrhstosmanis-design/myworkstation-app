import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('five reviewed costs replace only the exact wrong cost, once, with an audit row per store',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{restoreLowCosts,COSTS}=await import('../scripts/restore-low-costs-20261226.js');
  const schema='costs_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await run('CREATE TABLE "Product" ("id" text PRIMARY KEY,"companyId" text,"costPrice" numeric(14,6),"updatedAt" timestamptz)');
    await run(`CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL,"createdAt" timestamptz NOT NULL DEFAULT NOW())`);
    for(const [index,item] of COSTS.entries())await run(`INSERT INTO "Product" VALUES('${item.productId}','${item.companyId}',${index?item.before:0.9},NOW())`);
    const cost=async id=>Number((await db.$queryRaw`SELECT "costPrice" FROM "Product" WHERE "id"=${id}`)[0].costPrice);
    assert.deepEqual(await db.$transaction(restoreLowCosts),{done:false,restored:COSTS.length-1});
    assert.equal(await cost(COSTS[0].productId),0.9,'a cost set meanwhile stays');
    for(const item of COSTS.slice(1))assert.equal(await cost(item.productId),item.cost);
    const audits=await db.$queryRaw`SELECT * FROM "StoreOperatorAudit" ORDER BY "id"`;
    assert.deepEqual(audits.map(row=>row.details.products.length),[1,1,2]);
    await run(`UPDATE "Product" SET "costPrice"=${COSTS[1].before} WHERE "id"='${COSTS[1].productId}'`);
    assert.deepEqual(await db.$transaction(restoreLowCosts),{done:true,restored:0});
    assert.equal(await cost(COSTS[1].productId),COSTS[1].before,'runs once');
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
