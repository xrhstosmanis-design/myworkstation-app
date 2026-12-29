import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {randomUUID} from 'node:crypto';
import {MARKER,STAFF,closeStaff} from '../scripts/close-kat-example-staff-20261229.js';
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
test('the correction runs before the application',()=>{const start=JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8')).scripts.start;const at=start.indexOf('close-kat-example-staff-20261229.js');assert.ok(at>0&&at<start.indexOf('npm run start -w server'));assert.equal(new Set(STAFF.map(x=>x[0])).size,9)});
test('only unused example cards are switched off, once',{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema=`kat_staff_${randomUUID().replaceAll('-','')}`,url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()}),run=sql=>db.$executeRawUnsafe(sql);
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  await run('CREATE TABLE "Store"(id text,"companyId" text)');await run('CREATE TABLE "Employee"(id text,"storeId" text,"fullName" text,active boolean,"updatedAt" timestamp)');
  await run('CREATE TABLE "StoreOperatorAudit"(id text primary key,"companyId" text,"storeId" text,"operatorId" text,"actorId" text,"eventType" text,details jsonb)');
  for(const t of ['AttendanceEvent','LeaveRequest','PayrollEntry','ScheduleAssignment','StoreOperatorCredential','StoreOperatorProfile'])await run(`CREATE TABLE "${t}"("employeeId" text)`);
  await run('CREATE TABLE "OnlineOrder"("assignedEmployeeId" text)');await run('CREATE TABLE "Sale"("operatorEmployeeId" text)');await run('CREATE TABLE "ShiftHandover"("fromEmployeeId" text,"toEmployeeId" text)');await run('CREATE TABLE "StoreChatTask"("assigneeEmployeeId" text)');await run('CREATE TABLE "WorkforceEmployee"("legacyEmployeeId" text)');
  assert.equal((await db.$transaction(closeStaff)).closed,0,'no such store');
  await run(`INSERT INTO "Store" VALUES('kat-store','c')`);
  for(const [id,name] of STAFF)await run(`INSERT INTO "Employee" VALUES('${id}','kat-store','${name}',true,now())`);
  await run(`INSERT INTO "Employee" VALUES('real','kat-store','ΑΘΗΝΑ ΜΑΡΗ',true,now())`);
  await run(`INSERT INTO "ScheduleAssignment" VALUES('${STAFF[7][0]}')`);await run(`UPDATE "Employee" SET "fullName"='ΧΡΙΣΤΙΝΑ Π.' WHERE id='${STAFF[1][0]}'`);
  assert.deepEqual(await db.$transaction(closeStaff),{done:false,closed:7});
  const active=(await db.$queryRaw`SELECT id FROM "Employee" WHERE active ORDER BY id`).map(x=>x.id);
  assert.deepEqual(active,[STAFF[1][0],STAFF[7][0],'real'].sort(),'a used card, a renamed card and the real card stay');
  await run(`UPDATE "Employee" SET active=true WHERE id='${STAFF[0][0]}'`);assert.equal((await db.$transaction(closeStaff)).done,true);
  assert.equal((await db.$queryRaw`SELECT active FROM "Employee" WHERE id=${STAFF[0][0]}`)[0].active,true,'a card the store switches on again stays on');
  assert.equal((await db.$queryRaw`SELECT details FROM "StoreOperatorAudit" WHERE id=${MARKER}`)[0].details.kept.length,2);
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
