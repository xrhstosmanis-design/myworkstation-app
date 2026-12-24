import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {ensureWorkforceSchema} from '../src/ensure-workforce-v2-schema.js';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('start runs the owner cards after the schema check',async()=>{
  const start=JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).scripts.start;
  assert.ok(start.indexOf('add-tonia-kaloudis-payroll-cards.js')>start.indexOf('ensure-workforce-v2-schema.js'));
});

test('owner cards and payments apply once, all or nothing, without touching the till',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{applyCards,CARDS,PAYMENTS}=await import('../scripts/add-tonia-kaloudis-payroll-cards.js');
  const schema='cards_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await run('CREATE TABLE "Company" ("id" text PRIMARY KEY)');await run('CREATE TABLE "Store" ("id" text PRIMARY KEY,"companyId" text)');await run('CREATE TABLE "Employee" ("id" text PRIMARY KEY)');
    await run('CREATE TABLE "StoreTransaction" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"type" text,"amount" numeric(12,2),"supplierId" text,"paymentMethod" text,"reversedAt" timestamptz,"occurredAt" timestamptz)');
    await ensureWorkforceSchema(db);
    const company=CARDS[0].companyId,store=CARDS[0].storeId;
    for(const id of new Set(CARDS.map(card=>card.companyId)))await run(`INSERT INTO "Company" VALUES('${id}')`);
    for(const card of CARDS)await run(`INSERT INTO "Store" VALUES('${card.storeId}','${card.companyId}') ON CONFLICT DO NOTHING`);
    for(const item of PAYMENTS){
      await run(`INSERT INTO "StoreTransaction" VALUES('${item.tx}','${company}','${store}','OTHER_EXPENSE',${item.amount},NULL,'CASH_SHIFT',NULL,'${item.month}-06T10:00:00Z')`);
      if(item.from){await db.workforceEmployee.create({data:{id:item.from,companyId:company,baseStoreId:store,fullName:item.from}});await db.workforceEmployeePayment.create({data:{id:'p-'+item.from,companyId:company,storeId:store,employeeId:item.from,paymentDate:new Date(),paymentType:'REST_DAY',amount:item.amount,paymentMethod:'CASH_SHIFT',sourceType:'STORE_TRANSACTION',sourceId:item.tx}})}
    }
    const till=()=>db.$queryRawUnsafe('SELECT "id","amount"::text,"reversedAt","occurredAt" FROM "StoreTransaction" ORDER BY "id"'),before=JSON.stringify(await till()),apply=()=>db.$transaction(applyCards);
    const last=PAYMENTS.at(-1).tx;
    await run(`UPDATE "StoreTransaction" SET "reversedAt"=now() WHERE "id"='${last}'`);
    await assert.rejects(apply(),/payment changed/);assert.equal(await db.workforceEmployee.count(),2,'a changed payment rolls everything back');
    await run(`UPDATE "StoreTransaction" SET "reversedAt"=NULL WHERE "id"='${last}'`);
    assert.deepEqual(await apply(),{done:false,cards:4,payments:6});
    const paid=await db.workforceEmployeePayment.findMany();assert.equal(paid.length,6);
    const total=id=>paid.filter(row=>row.employeeId===id).reduce((sum,row)=>sum+Number(row.amount),0);
    assert.deepEqual([total('card-tonia-diadoxou'),total('card-kaloudis-diadoxou')],[900,180]);
    assert.deepEqual(paid.filter(row=>row.employeeId==='card-tonia-diadoxou').map(row=>row.note.slice(0,16)).sort(),['Περίοδος 2026-10','Περίοδος 2026-11','Περίοδος 2026-12']);
    await db.workforceEmployee.update({where:{id:'card-kaloudis-diadoxou'},data:{dailyRate:70}});
    assert.equal((await apply()).done,true);assert.equal(Number((await db.workforceEmployee.findUnique({where:{id:'card-kaloudis-diadoxou'}})).dailyRate),70,'owner edits survive a restart');
    assert.equal(JSON.stringify(await till()),before);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
