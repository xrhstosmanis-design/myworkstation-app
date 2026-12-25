import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {ensureWorkforceSchema} from '../src/ensure-workforce-v2-schema.js';
import {isExtraPay} from '../src/workforce-v2-payroll.js';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('start applies the overtime kind and a fixed wage is not reduced by it',async()=>{
  const start=JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).scripts.start;
  assert.ok(start.indexOf('anastasiou-overtime-kind.js')>start.indexOf('ensure-workforce-v2-schema.js'));
  assert.equal(isExtraPay('FIXED_MONTHLY','OVERTIME'),true);assert.equal(isExtraPay('FIXED_MONTHLY','REST_DAY'),false);
});

test('three payments become overtime once, all or nothing',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{markOvertime,SCOPE,PAYMENTS}=await import('../scripts/anastasiou-overtime-kind.js');
  const schema='ot_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const table of ['Company','Store','Employee'])await run(`CREATE TABLE "${table}" ("id" text PRIMARY KEY)`);
    await ensureWorkforceSchema(db);
    await run(`INSERT INTO "Company" VALUES('${SCOPE.companyId}')`);await run(`INSERT INTO "Store" VALUES('${SCOPE.storeId}')`);
    await db.workforceEmployee.create({data:{id:SCOPE.employeeId,companyId:SCOPE.companyId,baseStoreId:SCOPE.storeId,fullName:'x'}});
    for(const [id,amount] of [...PAYMENTS,['keep',60]])await db.workforceEmployeePayment.create({data:{id,...SCOPE,paymentDate:new Date(),paymentType:'REST_DAY',amount,paymentMethod:'CASH_SHIFT',note:'Περίοδος 2026-12 · x'}});
    const kinds=async()=>Object.fromEntries((await db.workforceEmployeePayment.findMany()).map(row=>[row.id,row.paymentType])),apply=()=>db.$transaction(markOvertime),last=PAYMENTS.at(-1)[0];
    await db.workforceEmployeePayment.update({where:{id:last},data:{amount:35}});
    await assert.rejects(apply(),/payment changed/);assert.ok(Object.values(await kinds()).every(kind=>kind==='REST_DAY'));
    await db.workforceEmployeePayment.update({where:{id:last},data:{amount:36}});
    assert.deepEqual(await apply(),{done:false,changed:3});
    assert.deepEqual(await kinds(),{...Object.fromEntries(PAYMENTS.map(([id])=>[id,'OVERTIME'])),keep:'REST_DAY'});
    await db.workforceEmployeePayment.update({where:{id:last},data:{paymentType:'ADVANCE'}});
    assert.equal((await apply()).done,true);assert.equal((await kinds())[last],'ADVANCE');
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
