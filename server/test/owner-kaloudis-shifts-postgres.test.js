import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {ensureWorkforceSchema} from '../src/ensure-workforce-v2-schema.js';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('start moves the shifts after the card exists',async()=>{
  const start=JSON.parse(await readFile(new URL('../../package.json',import.meta.url),'utf8')).scripts.start;
  assert.ok(start.indexOf('move-kaloudis-shifts.js')>start.indexOf('add-tonia-kaloudis-payroll-cards.js'));
});

test('three confirmed shifts move once, all or nothing, with the same hours',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{moveShifts,SHIFTS,SCOPE,CARD}=await import('../scripts/move-kaloudis-shifts.js');
  const schema='shifts_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await run('CREATE TABLE "Company" ("id" text PRIMARY KEY)');await run('CREATE TABLE "Store" ("id" text PRIMARY KEY,"companyId" text)');await run('CREATE TABLE "Employee" ("id" text PRIMARY KEY)');
    await ensureWorkforceSchema(db);
    await run(`INSERT INTO "Company" VALUES('${SCOPE.companyId}')`);await run(`INSERT INTO "Store" VALUES('${SCOPE.storeId}','${SCOPE.companyId}')`);
    for(const id of [CARD,...new Set(SHIFTS.map(shift=>shift.from))])await db.workforceEmployee.create({data:{id,companyId:SCOPE.companyId,baseStoreId:SCOPE.storeId,fullName:id}});
    for(const [index,shift] of SHIFTS.entries())await db.workforceAttendanceSession.create({data:{id:shift.id,...SCOPE,employeeId:shift.from,startedAt:new Date(shift.startedAt),endedAt:new Date(shift.endedAt),status:index?'NEEDS_APPROVAL':'CLOSED',issueJson:{issues:[]}}});
    await db.workforceAttendanceSession.create({data:{id:'keep',...SCOPE,employeeId:SHIFTS[1].from,startedAt:new Date('2026-12-13T04:00:00Z'),endedAt:new Date('2026-12-13T12:00:00Z'),status:'CLOSED'}});
    const apply=()=>db.$transaction(moveShifts),mine=()=>db.workforceAttendanceSession.findMany({where:{employeeId:CARD},orderBy:{startedAt:'asc'}}),last=SHIFTS.at(-1);
    await db.workforceAttendanceSession.update({where:{id:last.id},data:{endedAt:new Date('2026-12-19T11:00:00Z')}});
    await assert.rejects(apply(),/shift changed/);assert.equal((await mine()).length,0,'a changed shift rolls everything back');
    await db.workforceAttendanceSession.update({where:{id:last.id},data:{endedAt:new Date(last.endedAt)}});
    assert.deepEqual(await apply(),{done:false,moved:3});
    const rows=await mine();
    assert.deepEqual(rows.map(row=>[row.id,row.startedAt.toISOString(),row.endedAt.toISOString(),row.issueJson.reassignedFrom]),SHIFTS.map(shift=>[shift.id,shift.startedAt,shift.endedAt,shift.from]));
    assert.deepEqual(rows.map(row=>row.status),['CLOSED','NEEDS_APPROVAL','NEEDS_APPROVAL'],'approval stays with the store');
    await db.workforceAttendanceSession.update({where:{id:last.id},data:{employeeId:last.from}});
    assert.equal((await apply()).done,true);assert.equal((await mine()).length,2,'a later owner change is not undone');
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
