import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {randomUUID} from 'node:crypto';
import {applyExpenseCategoryCatalog} from '../src/services/expense-category-catalog.js';import {withDdlLockTimeout} from '../src/ddl-lock-timeout.js';import {ensureNetlinkPaidIssuanceSchema} from '../src/integrations/netlink/paid-issuance-schema.js';
const read=path=>fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('startup steps on Payment, NetlinkTransaction and StoreTransaction give way to the working stores',()=>{
  for(const file of ['scripts/ensure-pos-return-compat.js','scripts/ensure-netlink-reports-compat.js'])assert.match(read(file),/withDdlLockTimeout\(new PrismaClient\(\)\)/,file);
  assert.match(read('prisma/seed.js'),/await applyExpenseCategoryCatalog\(prisma\)/);assert.doesNotMatch(read('prisma/seed.js'),/executeRaw/);
});
test('closing a shift waits longer than one schema lock and a busy system answers in Greek',()=>{
  const source=read('src/routes/cash-control.js'),close=source.slice(source.indexOf('router.post("/sessions/:sessionId/close"'));
  assert.match(close.slice(0,close.indexOf('if(!closeResult)')),/\},\{maxWait:10000,timeout:30000\}\);\s*$/);
  const wrapper=source.match(/^function route\(handler\).*$/m)[0],run=async error=>{const out={},res={status(s){out.status=s;return res},json(b){out.body=b;return res}};await new Function('ensureTables','console',wrapper+';return route')(async()=>{},{error(){}})(async()=>{throw error})({},res);return out};
  return Promise.all([
    run(Object.assign(new Error('Invalid `prisma.$queryRaw()` invocation'),{code:'P2028'})).then(out=>{assert.equal(out.status,503);assert.match(out.body.error,/ξαναδοκίμασε/);assert.doesNotMatch(out.body.error,/prisma/)}),
    run(Object.assign(new Error('Απαιτείται αιτιολογία'),{status:409})).then(out=>assert.deepEqual(out,{status:409,body:{error:'Απαιτείται αιτιολογία'}}))]);
});
test('native restart does not queue the stores behind a long read, and still installs what is missing',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema='startup_locks_'+randomUUID().replaceAll('-','');
  const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()}),store=new PrismaClient({datasourceUrl:url.toString()});
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of ['CREATE TABLE "Company"("id" text primary key)','CREATE TABLE "StoreTransaction"("id" text primary key)','CREATE TABLE "Payment"("id" text primary key)','CREATE TABLE "NetlinkTransaction"("id" text primary key,"companyId" text,"storeId" text)',`INSERT INTO "Company" VALUES('c')`])await db.$executeRawUnsafe(sql);
    const steps=async()=>{const guarded=withDdlLockTimeout(db);await guarded.$executeRawUnsafe('ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "terminalRef" TEXT');await ensureNetlinkPaidIssuanceSchema(guarded);await applyExpenseCategoryCatalog(db)};
    await steps();
    const [made]=await db.$queryRaw`SELECT (SELECT count(*)::int FROM "ManagementExpenseCategory") AS n,(SELECT count(*)::int FROM information_schema.columns WHERE table_schema=${schema} AND column_name IN('expenseCategoryId','terminalRef','fiscalEvidence')) AS columns`;
    assert.deepEqual([made.n,made.columns],[13,3]);
    let release;const held=new Promise(resolve=>{release=resolve});let ready;const reading=new Promise(resolve=>{ready=resolve});
    const long=store.$transaction(async tx=>{for(const table of ['StoreTransaction','Payment','NetlinkTransaction'])await tx.$queryRawUnsafe(`SELECT count(*) FROM "${table}"`);ready();await held},{timeout:30000});
    await reading;const started=Date.now();
    try{await Promise.all([steps(),store.$queryRawUnsafe('SELECT count(*) FROM "StoreTransaction"')]);assert.ok(Date.now()-started<3000,`waited ${Date.now()-started}ms`)}finally{release();await long}
    assert.equal((await db.$queryRaw`SELECT count(*)::int AS n FROM "ManagementExpenseCategory"`)[0].n,13);
  }finally{await db.$disconnect();await store.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
