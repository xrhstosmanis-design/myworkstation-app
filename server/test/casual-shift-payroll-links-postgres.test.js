import * as holidayRules from '../src/workforce-holidays.js';
import * as payTimeline from '../src/workforce-pay-timeline.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import express from 'express';
import {z} from 'zod';
import * as payroll from '../src/workforce-v2-payroll.js';
import {ensureWorkforceSchema} from '../src/ensure-workforce-v2-schema.js';
import {assertPosShiftOwner} from '../src/lib/pos-shift-owner.js';
import * as posAccount from '../src/services/workforce-pos-account.js';
import * as casual from '../src/services/casual-shift.js';
import {assertNoPendingRemuneration} from '../src/workforce-pending-pay.js';
import * as warningRules from '../src/workforce-payroll-warnings.js';
import {posShiftEndTimes} from '../src/services/workforce-shift-end.js';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
const source=path=>readFile(new URL(path,import.meta.url),'utf8');
const lift=(text,deps)=>new Function(...Object.keys(deps),text.replace(/^import .*;\s*$/gm,'').replace('export default router;','return router;'))(...Object.values(deps));

async function withDatabase(run){
  const {PrismaClient}=await import('@prisma/client'),schema='casual_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),servers=[];
  const sql=async text=>{for(const statement of text.split(';').map(s=>s.trim()).filter(Boolean))await db.$executeRawUnsafe(statement)};
  const serve=async router=>{
    const app=express();app.use(express.json());app.use('/companies/:companyId/stores/:storeId',router);app.use(router);
    app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:error.message}));
    const server=await new Promise(resolve=>{const handle=app.listen(0,'127.0.0.1',()=>resolve(handle))});servers.push(server);
    return async(method,path,body)=>{const response=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json()}};
  };
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await db.$executeRawUnsafe(`CREATE TYPE "EmployeeType" AS ENUM ('PERMANENT','TEMPORARY')`);
    await sql(`
      CREATE TABLE "Company" ("id" text PRIMARY KEY,"name" text,"active" boolean DEFAULT true);
      CREATE TABLE "Store" ("id" text PRIMARY KEY,"companyId" text,"name" text,"active" boolean DEFAULT true);
      CREATE TABLE "Employee" ("id" text PRIMARY KEY,"fullName" text NOT NULL,"phone" text,"email" text,"position" text,"type" "EmployeeType" NOT NULL DEFAULT 'PERMANENT',"active" boolean NOT NULL DEFAULT true,"maxDaysPerWeek" int NOT NULL DEFAULT 5,"allowSixthDay" boolean NOT NULL DEFAULT false,"maxHoursPerWeek" int NOT NULL DEFAULT 40,"storeId" text NOT NULL,"userId" text,"createdAt" timestamp(3) NOT NULL DEFAULT now(),"updatedAt" timestamp(3) NOT NULL DEFAULT now());
      CREATE TABLE "CashShiftSession" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"terminalPos" text,"openedBy" text,"openedByName" text,"openedAt" timestamptz DEFAULT now(),"closedAt" timestamptz,"status" text);
      CREATE TABLE "StoreTransaction" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"type" text,"amount" numeric(12,2),"description" text,"actorName" text,"supplierId" text,"paymentMethod" text,"reversedAt" timestamptz,"occurredAt" timestamptz);
      INSERT INTO "Company" VALUES('c','Fixture',true);
      INSERT INTO "Store" VALUES('st','c','Fixture',true),('other','c','Other',true)`);
    const operators=await source('../src/routes/store-operators.js'),profiles=await source('../src/routes/operator-management-v2.js');
    for(const [text,name] of [[operators,'StoreOperatorCredential'],[operators,'StoreOperatorAudit'],[operators,'StoreOperatorLoginGuard'],[operators,'StoreOperatorSession'],[operators,'StoreInstallationTerminal'],[profiles,'StoreOperatorProfile']]){
      const start=text.indexOf(`CREATE TABLE IF NOT EXISTS "${name}"`);assert.ok(start>0,name);await db.$executeRawUnsafe(text.slice(start,text.indexOf('`',start)));
    }
    await ensureWorkforceSchema(db);
    await run({db,sql,serve,operators});
  }finally{
    for(const server of servers)await new Promise(resolve=>server.close(resolve));
    await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect();
  }
}

test('casual names and phones are real and normalized',()=>{
  assert.equal(casual.casualName('  Αντώνης   Καλούδης '),'Αντώνης Καλούδης');
  for(const bad of ['Αντώνης','ΕΚΤΑΚΤΟΣ ΔΥΟ','Έκτακτος Υπάλληλος','Α Β','Νίκος 123'])assert.throws(()=>casual.casualName(bad),{status:400},bad);
  assert.equal(casual.nameKey('Αντώνης Καλούδης'),casual.nameKey('ΑΝΤΩΝΗΣ ΚΑΛΟΥΔΗΣ'));
  assert.equal(casual.casualPhone('+30 690 000 0000'),'6900000000');assert.equal(casual.casualPhone('00306900000000'),'6900000000');
  assert.throws(()=>casual.casualPhone('12345'),{status:400});
});

test('a casual worker opens exactly one shift under their own name, only from an activated till',{skip:!isolated()},()=>withDatabase(async({db,sql,serve,operators})=>{
  await sql(`INSERT INTO "StoreInstallationTerminal" ("id","companyId","storeId","terminalPos","displayName","createdBy") VALUES('t','c','st','POS1','Till','x');
    INSERT INTO "Employee" ("id","fullName","storeId") VALUES('ea','Μόνιμος Χειριστής','st');
    INSERT INTO "StoreOperatorCredential" ("id","companyId","storeId","employeeId","displayName","pinHash","createdBy") VALUES('a','c','st','ea','Μόνιμος Χειριστής','h:4821','x')`);
  const prisma=new Proxy(db,{get:(target,key)=>key==='store'?{findFirst:async({where})=>['st','other'].includes(where.id)?{id:where.id,name:'Fixture',companyId:'c',responsibleEmail:'owner@example.test',company:{active:true,name:'Fixture'}}:null}:key==='user'?{findMany:async()=>[]}:typeof target[key]==='function'?target[key].bind(target):target[key]});
  const mails=[],tokens={good:{tokenType:'STORE_TERMINAL',terminalId:'t',storeId:'st',terminalPos:'POS1'},foreign:{tokenType:'STORE_TERMINAL',terminalId:'t',storeId:'other',terminalPos:'POS1'}};
  const pad=name=>name.padEnd(24,'.');
  const router=lift(operators,{Router:express.Router,z,crypto,prisma,...casual,...posAccount,assertPosShiftOwner,
    auth:(_req,_res,next)=>next(),chatAccessRevoked:async()=>false,issueChatOperatorSession:async()=>'',createLegacyWorkCardCode:()=>'',createWorkCardCode:()=>'',normalizeWorkCard:String,
    bcrypt:{hash:async pin=>`h:${pin}`,compare:async(pin,hash)=>hash===`h:${pin}`},jwt:{sign:()=>'token',verify:token=>{const found=Object.entries(tokens).find(([name])=>pad(name)===token);if(!found)throw Error('bad');return found[1]}},
    sendEmail:async mail=>{mails.push(mail)}});
  const call=await serve(router),person={storeId:'st',fullName:'Αντώνης Καλούδης',phone:'690 000 0000',pin:'7391',terminalToken:pad('good')};
  const casualLogin=extra=>call('POST','/login/casual',{...person,...extra}),pinLogin=(employeeId,pin)=>call('POST','/login/pin',{storeId:'st',employeeId,pin,terminalToken:pad('good')});
  const names=async()=>(await call('GET','/stores/st/directory')).body.operators.map(row=>row.displayName);
  const count=async table=>(await db.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "${table}"`))[0].n;

  assert.equal((await casualLogin({terminalToken:pad('forged')})).status,401);
  assert.equal((await casualLogin({terminalToken:pad('foreign')})).status,403);
  assert.equal((await casualLogin({terminalToken:undefined})).status,400);
  assert.equal((await casualLogin({pin:'1111'})).status,400);
  assert.equal((await casualLogin({fullName:'ΜΟΝΙΜΟΣ ΧΕΙΡΙΣΤΗΣ'})).status,400);
  await sql(`UPDATE "Employee" SET "fullName"='Μαρία Παππά' WHERE "id"='ea'; UPDATE "StoreOperatorCredential" SET "displayName"='Μαρία Παππά' WHERE "id"='a'`);
  assert.equal((await casualLogin({fullName:'ΜΑΡΙΑ ΠΑΠΠΑ'})).status,409,'cannot use a permanent operator name');
  assert.equal(await count('Employee'),1,'rejected attempts create nobody');

  const first=await casualLogin();assert.equal(first.status,201,JSON.stringify(first.body));
  const {id,employeeId}=first.body.user;assert.equal(first.body.user.fullName,'Αντώνης Καλούδης');assert.equal(first.body.user.role,'EMPLOYEE');assert.equal(first.body.store.terminalPos,'POS1');
  const [card]=await db.workforceEmployee.findMany();assert.deepEqual([card.fullName,card.paymentType,card.legacyEmployeeId,card.baseStoreId],['Αντώνης Καλούδης','UNSET',employeeId,'st']);
  await new Promise(resolve=>setTimeout(resolve,50));assert.equal(mails.length,1);assert.match(mails[0].text,/Όρισε την αμοιβή/);

  await sql(`INSERT INTO "CashShiftSession" ("id","companyId","storeId","terminalPos","openedBy","status") VALUES('shift1','c','st','POS1','${id}','OPEN')`);
  assert.equal((await pinLogin(employeeId,'7391')).status,200,'same PIN works during the shift');
  assert.equal((await casualLogin({pin:'9999'.replace(/9$/,'1')})).status,409,'an open shift cannot be taken over with name and phone');
  assert.equal(await casual.casualOperatorExpired(db,{id,companyId:'c',storeId:'st'}),false);

  await sql(`UPDATE "CashShiftSession" SET "status"='CLOSED',"closedAt"=now() WHERE "id"='shift1'`);
  const ended=await pinLogin(employeeId,'7391');assert.equal(ended.status,401);assert.match(ended.body.error,/έληξε/);
  assert.deepEqual(await names(),['Μαρία Παππά']);
  await sql(`UPDATE "StoreOperatorCredential" SET "updatedAt"=now() WHERE "id"='${id}'`);
  assert.equal(await casual.casualOperatorExpired(db,{id,companyId:'c',storeId:'st'}),true,'a profile edit does not revive the PIN');

  assert.equal((await casualLogin({phone:'6911111111'})).status,409,'returning worker needs the same phone');
  const again=await casualLogin({pin:'5820'});assert.equal(again.status,201,JSON.stringify(again.body));assert.equal(again.body.user.id,id);
  assert.deepEqual([await count('Employee'),await count('WorkforceEmployee')],[2,1],'returning worker keeps one card');
  assert.equal((await pinLogin(employeeId,'5820')).status,200);
  await sql(`UPDATE "StoreOperatorAudit" SET "createdAt"=now()-interval '13 hours'`);
  assert.equal((await pinLogin(employeeId,'5820')).status,401,'an unused PIN ends after 12 hours');
  await sql(`UPDATE "StoreOperatorCredential" SET "active"=false WHERE "id"='${id}'`);
  assert.equal((await casualLogin()).status,403,'a disabled casual worker stays out');
  assert.equal((await pinLogin('ea','4821')).status===401,false,'permanent operators are unaffected');
}));

test('a till expense is linked, moved and unlinked without touching the till',{skip:!isolated()},()=>withDatabase(async({db,sql,serve})=>{
  for(const [id,fullName,paymentType,fixed] of [['w1','Τόνια Δοκιμαστική','FIXED_MONTHLY',300],['w2','Αντώνης Δοκιμαστικός','UNSET',null],['w3','Ξένος Εργαζόμενος','UNSET',null]])
    await db.workforceEmployee.create({data:{id,companyId:'c',baseStoreId:id==='w3'?'other':'st',fullName,paymentType,fixedMonthlyAmount:fixed}});
  await sql(`INSERT INTO "StoreTransaction" ("id","companyId","storeId","type","amount","description","actorName","paymentMethod","occurredAt") VALUES
    ('x1','c','st','OTHER_EXPENSE',300,'τονια','A','CASH_SHIFT','2026-12-06T10:00:00Z'),
    ('x2','c','st','OTHER_EXPENSE',60,'αντωνης','A','CASH_SHIFT','2026-12-31T21:59:00Z'),
    ('x3','c','st','OTHER_EXPENSE',60,'next month','A','CASH_SHIFT','2026-12-31T22:00:00Z'),
    ('x4','c','other','OTHER_EXPENSE',60,'other store','A','CASH_SHIFT','2026-12-06T10:00:00Z'),
    ('x5','c','st','OTHER_EXPENSE',36,'overtime','A','CASH_SHIFT','2026-12-07T10:00:00Z');
    INSERT INTO "WorkforceEmployeePayment" ("id","companyId","storeId","employeeId","paymentDate","paymentType","amount","paymentMethod","sourceType","sourceId","requestKey","note") VALUES('p2','c','st','w1','2026-12-31','REST_DAY',60,'CASH_SHIFT','STORE_TRANSACTION','x2','pos-key','Περίοδος 2026-12 · POS')`);
  const till=()=>db.$queryRawUnsafe('SELECT * FROM "StoreTransaction" ORDER BY "id"'),before=JSON.stringify(await till()),audits=[];
  const router=lift(await source('../src/routes/platform-workforce-v2-payroll.js'),{Router:express.Router,prisma:db,crypto,...payTimeline,...holidayRules,PERSONNEL_PAYROLL:'P',requirePersonnelPackage:async()=>{},...payroll,posShiftEndTimes,...warningRules,assertNoPendingRemuneration,audit:async(_tx,_req,row)=>{audits.push(row)},
    contextFor:async()=>({company:{id:'c'},store:{id:'st'}}),requireStaffAction:async()=>{},requireStaffGrant:async()=>{},staffError:(status,_code,message)=>Object.assign(Error(message),{status})});
  const call=await serve(router),root='/companies/c/stores/st',link=(id,body)=>call('PUT',`${root}/till-expenses/${id}/link`,{confirmed:true,reason:'Synthetic',month:'2026-12',paymentType:'PAYROLL',...body});
  const list=await call('GET',`${root}/till-expenses?month=2026-12`);assert.equal(list.status,200,JSON.stringify(list.body));
  assert.deepEqual(list.body.items.map(row=>row.id),['x2','x5','x1'],'Athens month and this store only');
  assert.deepEqual([list.body.items[0].employeeId,list.body.items[0].month,list.body.items[0].canUnlink],['w1','2026-12',false]);
  assert.equal(list.body.items[2].employeeId,null);assert.deepEqual(list.body.employees.map(row=>row.id).sort(),['w1','w2']);

  assert.equal((await link('x1',{employeeId:'w3'})).status,404);assert.equal((await link('x4',{employeeId:'w1'})).status,404);assert.equal((await link('x1',{employeeId:'w1',confirmed:false})).status,400);
  const linked=await link('x1',{employeeId:'w1'});assert.equal(linked.status,200,JSON.stringify(linked.body));
  assert.equal((await link('x1',{employeeId:'w2'})).status,409,'stale screen');
  const races=await Promise.all([1,2].map(()=>link('x5',{employeeId:'w1',paymentType:'OVERTIME'})));assert.deepEqual(races.map(row=>row.status).sort(),[200,409]);
  assert.equal((await link('x2',{employeeId:null,expectedEmployeeId:'w1'})).status,409,'a POS payroll payment is moved, never dropped');
  const moved=await link('x2',{employeeId:'w2',expectedEmployeeId:'w1',paymentType:'ADVANCE'});assert.equal(moved.status,200,JSON.stringify(moved.body));

  const range='from=2026-12-01T00:00:00.000Z&to=2027-01-01T00:00:00.000Z',entry=async id=>{const result=await call('GET',`${root}/preview?${range}`);assert.equal(result.status,200,JSON.stringify(result.body));return result.body.entries.find(row=>row.employeeId===id)};
  const fixed=await entry('w1');assert.equal(fixed.grossAmount,300);assert.equal(fixed.balanceAmount,0);assert.equal(fixed.deductions.extraOvertime,36,'overtime never reduces a fixed wage');
  assert.equal((await entry('w2')).deductions.advances,60);
  const check=await call('GET',`${root}/warnings?${range}`);assert.equal(check.status,200,JSON.stringify(check.body));
  assert.deepEqual(check.body.warnings,[],'everything is linked and fair');
  await sql(`INSERT INTO "StoreTransaction" ("id","companyId","storeId","type","amount","description","actorName","paymentMethod","occurredAt") VALUES('x6','c','st','OTHER_EXPENSE',45,'τονια','A','CASH_SHIFT','2026-12-20T10:00:00Z'),('x7','c','st','OTHER_EXPENSE',17,'ταξι τονια','A','CASH_SHIFT','2026-12-20T11:00:00Z'),('x8','c','other','OTHER_EXPENSE',45,'τονια','A','CASH_SHIFT','2026-12-20T10:00:00Z')`);
  assert.deepEqual((await call('GET',`${root}/warnings?${range}`)).body.warnings.map(row=>[row.code,row.amount,row.reason]),[['UNLINKED_PAY',45,'τονια']],'only this store and only pay');
  await sql(`DELETE FROM "StoreTransaction" WHERE "id" IN ('x6','x7','x8')`);

  await db.workforcePayrollPeriod.create({data:{id:'p',companyId:'c',storeId:'st',name:'Δεκέμβριος',periodStart:new Date('2026-12-01'),periodEnd:new Date('2027-01-01'),lines:{create:{employeeId:'w1',fixedAmount:300,grossAmount:300,paidAmount:0,balanceAmount:300,calculationJson:{paymentType:'FIXED_MONTHLY'}}}}});
  assert.equal((await link('x1',{employeeId:null,expectedEmployeeId:'w1'})).status,200);
  assert.equal((await link('x1',{employeeId:'w1'})).status,200);
  const line=()=>db.workforcePayrollLine.findFirst({where:{payrollPeriodId:'p'}});
  assert.deepEqual([Number((await line()).paidAmount),Number((await line()).balanceAmount)],[300,0]);
  const shown=await call('GET',`${root}/periods/p`);assert.equal(shown.status,200,JSON.stringify(shown.body));assert.deepEqual([shown.body.lines[0].paidAmount,shown.body.lines[0].extraOvertime],[300,36],'overtime is shown beside the wage, not inside it');
  assert.equal((await link('x1',{employeeId:null,expectedEmployeeId:'w1'})).status,200);
  assert.deepEqual([Number((await line()).paidAmount),Number((await line()).balanceAmount)],[0,300],'draft follows an unlink');
  await db.workforcePayrollPeriod.update({where:{id:'p'},data:{status:'CLOSED'}});
  assert.equal((await link('x1',{employeeId:'w1'})).status,409,'closed month is locked');
  assert.equal(JSON.stringify(await till()),before,'till rows are identical');
  assert.deepEqual([...new Set(audits.map(row=>row.action))].sort(),['WORKFORCE_EXPENSE_LINKED_TO_PAYROLL','WORKFORCE_EXPENSE_RELINKED','WORKFORCE_EXPENSE_UNLINKED']);
}));

test('a shift worked under another operator moves to the right person once',{skip:!isolated()},()=>withDatabase(async({db,serve})=>{
  for(const [id,store] of [['w1','st'],['w2','st'],['w3','other']])await db.workforceEmployee.create({data:{id,companyId:'c',baseStoreId:store,fullName:id}});
  const shift=(id,employeeId,from,to,status='CLOSED')=>db.workforceAttendanceSession.create({data:{id,companyId:'c',storeId:'st',employeeId,startedAt:new Date(from),endedAt:to?new Date(to):null,workedMinutes:480,status}});
  await shift('a1','w1','2026-12-05T06:00:00Z','2026-12-05T14:00:00Z');await shift('a2','w1','2026-12-06T06:00:00Z',null,'OPEN');await shift('a3','w1','2026-12-07T06:00:00Z','2026-12-07T14:00:00Z');await shift('b3','w2','2026-12-07T13:00:00Z','2026-12-07T20:00:00Z');
  const audits=[],router=lift(await source('../src/routes/platform-workforce-v2-attendance.js'),{Router:express.Router,z,prisma:db,confirmed:z.literal(true),isUnverifiedAutoOut:payroll.isUnverifiedAutoOut,posShiftEndTimes,loadEmployee:async()=>null,requireStaffGrant:async()=>{},audit:async(_tx,_req,row)=>{audits.push(row)},contextFor:async()=>({company:{id:'c'},store:{id:'st'}})});
  const user=(role='OWNER')=>{const wrapped=express.Router({mergeParams:true});wrapped.use((req,_res,next)=>{req.user={id:'u',role};next()});wrapped.use(router);return wrapped};
  const call=await serve(user()),manager=await serve(user('MANAGER')),move=(id,employeeId,via=call)=>via('POST',`/companies/c/stores/st/${id}/reassign`,{confirmed:true,reason:'Synthetic',employeeId});
  assert.equal((await move('a1','w2',manager)).status,403);
  assert.equal((await move('a1','w3')).status,404);assert.equal((await move('a2','w2')).status,409);assert.equal((await move('a3','w2')).status,409,'overlap');
  const moved=await move('a1','w2');assert.equal(moved.status,200,JSON.stringify(moved.body));
  const row=await db.workforceAttendanceSession.findUnique({where:{id:'a1'}});assert.deepEqual([row.employeeId,row.startedAt.toISOString(),row.issueJson.reassignedFrom],['w2','2026-12-05T06:00:00.000Z','w1']);
  assert.equal((await move('a1','w2')).status,409);assert.equal(audits.length,1);assert.equal(audits[0].before.employeeId,'w1');
}));
