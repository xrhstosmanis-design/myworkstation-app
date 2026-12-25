import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {ensureWorkforceSchema} from '../src/ensure-workforce-v2-schema.js';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('start applies the pay change after the schema check',async()=>{
  const start=JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).scripts.start;
  assert.ok(start.indexOf('set-papadimos-daily-rate.js')>start.indexOf('ensure-workforce-v2-schema.js'));
});

test('the pay changes once, for one employee, and never over a later edit',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{setDailyRate,EMPLOYEE}=await import('../scripts/set-papadimos-daily-rate.js');
  const schema='pay_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await run('CREATE TABLE "Company" ("id" text PRIMARY KEY)');await run('CREATE TABLE "Store" ("id" text PRIMARY KEY,"companyId" text)');await run('CREATE TABLE "Employee" ("id" text PRIMARY KEY)');
    await ensureWorkforceSchema(db);
    await run(`INSERT INTO "Company" VALUES('${EMPLOYEE.companyId}')`);await run(`INSERT INTO "Store" VALUES('${EMPLOYEE.baseStoreId}','${EMPLOYEE.companyId}')`);
    for(const id of [EMPLOYEE.id,'other'])await db.workforceEmployee.create({data:{...EMPLOYEE,id,fullName:id,paymentType:'FIXED_MONTHLY',fixedMonthlyAmount:id==='other'?1200:1300}});
    const read=async id=>{const row=await db.workforceEmployee.findUnique({where:{id}});return [row.paymentType,row.dailyRate&&Number(row.dailyRate),row.fixedMonthlyAmount&&Number(row.fixedMonthlyAmount),row.active]},apply=()=>db.$transaction(setDailyRate);
    await assert.rejects(apply(),/already changed/);assert.equal(await db.workforceAuditLog.count(),0);
    await db.workforceEmployee.update({where:{id:EMPLOYEE.id},data:{fixedMonthlyAmount:1200}});
    assert.equal((await apply()).done,false);
    assert.deepEqual(await read(EMPLOYEE.id),['DAILY',50,null,true]);assert.deepEqual(await read('other'),['FIXED_MONTHLY',null,1200,true]);
    await db.workforceEmployee.update({where:{id:EMPLOYEE.id},data:{dailyRate:60}});
    assert.equal((await apply()).done,true);assert.equal((await read(EMPLOYEE.id))[1],60);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
