import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {ensureWorkforceSchema} from '../src/ensure-workforce-v2-schema.js';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('start closes the login after the pay change',async()=>{
  const start=JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).scripts.start;
  assert.ok(start.indexOf('deactivate-papadimos.js')>start.indexOf('set-papadimos-daily-rate.js'));
});

test('card and till login close once, for one person, and shifts stay',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{deactivate,PERSON:p}=await import('../scripts/deactivate-papadimos.js');
  const schema='off_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await run('CREATE TABLE "Company" ("id" text PRIMARY KEY)');await run('CREATE TABLE "Store" ("id" text PRIMARY KEY,"companyId" text)');await run('CREATE TABLE "Employee" ("id" text PRIMARY KEY,"active" boolean DEFAULT true)');
    await run('CREATE TABLE "CashShiftSession" ("id" text,"storeId" text,"openedBy" text,"status" text)');
    const routes=await readFile(new URL('../src/routes/store-operators.js',import.meta.url),'utf8');
    for(const name of ['StoreOperatorCredential','StoreOperatorAudit','StoreOperatorSession']){const at=routes.indexOf(`CREATE TABLE IF NOT EXISTS "${name}"`);assert.ok(at>0,name);await run(routes.slice(at,routes.indexOf('`',at)))}
    await ensureWorkforceSchema(db);
    await run(`INSERT INTO "Company" VALUES('${p.companyId}')`);await run(`INSERT INTO "Store" VALUES('${p.storeId}','${p.companyId}')`);await run(`INSERT INTO "Employee"("id") VALUES('${p.legacyEmployeeId}'),('e2')`);
    for(const [id,legacy,operator] of [[p.employeeId,p.legacyEmployeeId,p.operatorId],['w2','e2','o2']]){
      await db.workforceEmployee.create({data:{id,companyId:p.companyId,baseStoreId:p.storeId,legacyEmployeeId:legacy,fullName:id}});
      await run(`INSERT INTO "StoreOperatorCredential" ("id","companyId","storeId","employeeId","displayName","pinHash","createdBy") VALUES('${operator}','${p.companyId}','${p.storeId}','${legacy}','x','h','x')`);
    }
    await db.workforceAttendanceSession.create({data:{id:'a',companyId:p.companyId,storeId:p.storeId,employeeId:p.employeeId,startedAt:new Date('2026-12-11T20:08:19Z'),endedAt:new Date('2026-12-12T03:55:47Z'),status:'CLOSED'}});
    const apply=()=>db.$transaction(deactivate),state=async()=>[...(await db.workforceEmployee.findMany({orderBy:{id:'asc'}})).map(row=>[row.id,row.active]),...(await db.$queryRawUnsafe('SELECT "id","active" FROM "StoreOperatorCredential" ORDER BY "id"')).map(row=>[row.id,row.active])];
    await run(`INSERT INTO "CashShiftSession" VALUES('s','${p.storeId}','${p.operatorId}','OPEN')`);
    await assert.rejects(apply(),/open till shift/);assert.ok((await state()).every(row=>row[1]));
    await run('UPDATE "CashShiftSession" SET "status"=\'CLOSED\'');
    assert.equal((await apply()).done,false);
    assert.deepEqual(Object.fromEntries(await state()),{[p.employeeId]:false,w2:true,[p.operatorId]:false,o2:true});
    assert.equal(await db.workforceAttendanceSession.count({where:{employeeId:p.employeeId}}),1);
    await db.workforceEmployee.update({where:{id:p.employeeId},data:{active:true}});
    assert.equal((await apply()).done,true);assert.equal((await db.workforceEmployee.findUnique({where:{id:p.employeeId}})).active,true,'a later return is respected');
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
