import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import express from 'express';
import * as timeline from '../src/workforce-pay-timeline.js';
import * as payroll from '../src/workforce-v2-payroll.js';
import * as holidayRules from '../src/workforce-holidays.js';
import * as warningRules from '../src/workforce-payroll-warnings.js';
import {ensureWorkforceSchema} from '../src/ensure-workforce-v2-schema.js';
import {assertNoPendingRemuneration} from '../src/workforce-pending-pay.js';
import {posShiftEndTimes} from '../src/services/workforce-shift-end.js';

const {payParts,partsGross,fullMonthSeconds,withPayChange,cardTerms}=timeline;
const from=new Date('2026-12-01T00:00:00Z'),to=new Date('2027-01-01T00:00:00Z'),H=3600;
const fixed=(amount,day=null)=>({from:day,paymentType:'FIXED_MONTHLY',amount}),daily=(amount,day=null)=>({from:day,paymentType:'DAILY',amount});
const worked=rows=>new Map(rows.map(([day,hours])=>[`2026-12-${day}`,hours*H]));
const parts=(terms,rows=[],extra={})=>payParts({terms,from,to,secondsByDay:worked(rows),...extra});

test('a fixed wage is whole for a whole month and follows the hours otherwise',()=>{
  assert.equal(partsGross(parts([fixed(800)])),800,'no dates: exactly as before');
  assert.equal(partsGross(parts([fixed(800)],[['01',8]],{spans:[{from:'2026-12-01',to:'2026-12-31'}]})),800);
  assert.equal(partsGross(parts([fixed(800)],[['01',8]],{spans:[{from:'2025-01-01',to:null}]})),800);
  assert.equal(fullMonthSeconds('2026-12-15'),Math.round(31*5/7*8*H));
  const left=parts([fixed(800)],[['01',40],['08',40]],{spans:[{from:null,to:'2026-12-14'}]});
  assert.deepEqual([left[0].basis,partsGross(left)],['HOURS',Math.round(800*80*H/fullMonthSeconds('2026-12-01')*100)/100]);
  assert.equal(partsGross(parts([fixed(800)],[['05',300]],{spans:[{from:'2026-12-02',to:null}]})),800,'never above the wage');
  assert.equal(partsGross(parts([fixed(800)],[],{spans:[{from:null,to:'2026-11-20'}]})),0,'left before the month');
  assert.equal(partsGross(parts([fixed(310)],[],{spans:[{from:'2026-12-22',to:null}],neverClocked:true})),100,'no clock at all: 10 of 31 days');
  assert.equal(partsGross(parts([fixed(800)],[['01',8]],{spans:[{from:null,to:'2026-12-10'},{from:'2026-12-11',to:null}]})),800,'back the next day is one span');
});

test('a wage change splits the month and leaves earlier days alone',()=>{
  const raise=parts([fixed(800),fixed(1000,'2026-12-16')],[['01',60],['20',60]]);
  assert.deepEqual([raise.map(row=>row.basis),partsGross(raise)],[['SHARE','SHARE'],900]);
  assert.equal(partsGross(parts([fixed(620),fixed(1240,'2026-12-16')])),Math.round((620*15/31+1240*16/31)*100)/100,'no hours: by days');
  const mixed=parts([daily(40),daily(50,'2026-12-10')],[['09',8],['10',8]]);
  assert.deepEqual(mixed.map(row=>[row.from,row.to,row.gross]),[['2026-12-01','2026-12-09',40],['2026-12-10','2026-12-31',50]]);
  assert.equal(partsGross(parts([daily(40),daily(50,'2027-01-01')],[['09',8]])),40,'a future wage waits');
  assert.equal(partsGross(parts([daily(40,'2026-12-05')],[['02',8]])),40,'days before the first wage use the first wage');
  const toFixed=parts([daily(40),fixed(800,'2026-12-16')],[['01',8],['20',80]]);
  assert.deepEqual(toFixed.map(row=>row.basis),['TIME','HOURS']);
});

test('history keeps what was before and replaces only what follows the date',()=>{
  assert.deepEqual(withPayChange([fixed(800)],fixed(900,'2026-12-01')),[fixed(800),fixed(900,'2026-12-01')]);
  assert.deepEqual(withPayChange([fixed(800),fixed(900,'2026-12-01')],fixed(950,'2026-12-01')),[fixed(800),fixed(950,'2026-12-01')],'same date corrects');
  assert.deepEqual(withPayChange([fixed(800),fixed(900,'2026-12-01')],fixed(800,'2026-11-01')),[fixed(800)],'back to the old wage');
  assert.deepEqual(cardTerms({paymentType:'HOURLY'},[{hourlyRate:6,validFrom:'2026-12-10T00:00:00Z'},{hourlyRate:5,validFrom:'2026-01-01T00:00:00Z'}]),[{from:null,paymentType:'HOURLY',amount:5},{from:'2026-12-10',paymentType:'HOURLY',amount:6}]);
  assert.deepEqual(cardTerms({paymentType:'UNSET'}),[]);
  assert.equal(timeline.isDay('2026-02-30'),false);assert.equal(timeline.isDay('2026-02-28'),true);
});

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
test('dates and wages reach the payroll of this store and month only',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),schema='timeline_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}});let server;
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);await ensureWorkforceSchema(db);
    await db.$executeRawUnsafe(`CREATE TABLE "StoreTransaction" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"type" text,"amount" numeric(12,2),"description" text,"actorName" text,"supplierId" text,"paymentMethod" text,"reversedAt" timestamptz,"occurredAt" timestamptz)`);
    for(const row of [{id:'fix',paymentType:'FIXED_MONTHLY',fixedMonthlyAmount:800},{id:'quiet',paymentType:'FIXED_MONTHLY',fixedMonthlyAmount:310},{id:'day',paymentType:'DAILY',dailyRate:40},{id:'far',baseStoreId:'other',paymentType:'DAILY',dailyRate:40}])await db.workforceEmployee.create({data:{companyId:'c',baseStoreId:'st',fullName:`Δοκιμή ${row.id}`,...row}});
    let n=0;const shift=(employeeId,day,hours)=>db.workforceAttendanceSession.create({data:{id:`s${++n}`,companyId:'c',storeId:'st',employeeId,startedAt:new Date(`2026-${day}T07:00:00Z`),endedAt:new Date(Date.parse(`2026-${day}T07:00:00Z`)+hours*H*1000),workedMinutes:hours*60,status:'CLOSED'}});
    for(const day of ['12-01','12-02','12-03'])await shift('fix',day,8);
    for(const day of ['11-20','12-09','12-10'])await shift('day',day,8);
    const audits=[],source=(await readFile(new URL('../src/routes/platform-workforce-v2-payroll.js',import.meta.url),'utf8')).replace(/^import .*;\s*$/gm,'').replace('export default router;','return router;');
    const deps={Router:express.Router,prisma:db,crypto,PERSONNEL_PAYROLL:'P',requirePersonnelPackage:async()=>{},...payroll,...timeline,...holidayRules,...warningRules,posShiftEndTimes,assertNoPendingRemuneration,audit:async(_tx,_req,row)=>{audits.push(row.action)},contextFor:async()=>({company:{id:'c'},store:{id:'st'}}),requireStaffAction:async()=>{},requireStaffGrant:async()=>{},staffError:()=>Error('staff')};
    const app=express();app.use(express.json());app.use('/companies/:companyId/stores/:storeId',new Function(...Object.keys(deps),source)(...Object.values(deps)));app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:error.message}));
    server=await new Promise(resolve=>{const handle=app.listen(0,'127.0.0.1',()=>resolve(handle))});
    const call=async(method,path,body)=>{const response=await fetch(`http://127.0.0.1:${server.address().port}/companies/c/stores/st${path}`,{method,headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json()}};
    const month=async(first,end)=>{const result=await call('GET',`/preview?from=${first}&to=${end}`);assert.equal(result.status,200,JSON.stringify(result.body));return Object.fromEntries(result.body.entries.map(row=>[row.employeeId,row]))};
    const december=()=>month('2026-12-01','2027-01-01'),november=()=>month('2026-11-01','2026-12-01');
    let rows=await december();assert.deepEqual([rows.fix.grossAmount,rows.quiet.grossAmount,rows.day.grossAmount],[800,310,80]);
    assert.equal((await db.$queryRaw`SELECT to_regclass('"WorkforcePayTimeline"') IS NULL AS "none"`)[0].none,true,'reading never creates the table');

    const dates=(id,body)=>call('PATCH',`/employees/${id}/work-dates`,{reason:'Synthetic',confirmed:true,...body});
    assert.equal((await dates('fix',{from:'2026-12-10',to:'2026-12-03'})).status,400);assert.equal((await dates('fix',{to:'2026-13-01'})).status,400);assert.equal((await dates('fix',{to:'2026-12-03',confirmed:false})).status,400);assert.equal((await dates('far',{to:'2026-12-03'})).status,404);
    const saved=await dates('fix',{to:'2026-12-03'});assert.equal(saved.status,200,JSON.stringify(saved.body));
    assert.equal((await dates('quiet',{from:'2026-12-22'})).status,200);
    rows=await december();
    assert.equal(rows.fix.grossAmount,Math.round(800*24*H/fullMonthSeconds('2026-12-01')*100)/100);assert.equal(rows.fix.payParts[0].basis,'HOURS');assert.deepEqual(rows.fix.workSpan,{from:null,to:'2026-12-03'});
    assert.deepEqual([rows.quiet.grossAmount,rows.quiet.payParts[0].basis],[100,'DAYS']);
    assert.equal((await november()).fix.grossAmount,800,'the earlier month stays whole');
    await db.workforceEmployee.update({where:{id:'fix'},data:{active:false}});assert.ok((await december()).fix,'an inactive leaver stays in the last month');assert.equal((await month('2027-01-01','2027-02-01')).fix,undefined);

    const rate=(id,amount,effectiveFrom)=>call('PATCH',`/employees/${id}/rate`,{paymentType:'DAILY',amount,effectiveFrom,reason:'Synthetic',confirmed:true});
    assert.equal((await rate('day',50,'2026-12-10')).status,200);rows=await december();
    assert.deepEqual([rows.day.grossAmount,rows.day.dailyRate,rows.day.payParts.map(row=>row.gross)],[90,50,[40,50]]);
    assert.equal((await november()).day.grossAmount,40,'an earlier month keeps the old wage');
    assert.equal((await rate('day',60,'2026-12-01')).status,200);assert.deepEqual([(await december()).day.grossAmount,(await november()).day.grossAmount],[120,40]);
    const [hourly,again]=[await call('PATCH','/employees/day/rate',{paymentType:'HOURLY',amount:10,effectiveFrom:'2026-12-10',reason:'Synthetic',confirmed:true}),await december()];
    assert.equal(hourly.status,200,JSON.stringify(hourly.body));assert.deepEqual([again.day.grossAmount,again.day.hourlyRate,again.day.dailyRate],[140,10,null]);

    await db.workforceEmployee.create({data:{id:'eve',companyId:'c',baseStoreId:'st',fullName:'Δοκιμή eve',paymentType:'DAILY',dailyRate:50}});
    await db.workforceEmployee.create({data:{id:'xmas',companyId:'c',baseStoreId:'st',fullName:'Δοκιμή xmas',paymentType:'FIXED_MONTHLY',fixedMonthlyAmount:782}});
    await db.workforceAttendanceSession.create({data:{id:'eve1',companyId:'c',storeId:'st',employeeId:'eve',startedAt:new Date('2026-12-24T20:00:00Z'),endedAt:new Date('2026-12-25T04:00:00Z'),workedMinutes:480,status:'CLOSED'}});
    await db.workforceAttendanceSession.create({data:{id:'xmas1',companyId:'c',storeId:'st',employeeId:'xmas',startedAt:new Date('2026-12-25T04:00:00Z'),endedAt:new Date('2026-12-25T16:00:00Z'),workedMinutes:720,status:'NEEDS_APPROVAL'}});
    rows=await december();
    assert.deepEqual([rows.eve.grossAmount,rows.eve.holidayPay.amount,rows.eve.holidayPay.days.map(row=>[row.day,row.seconds])],[87.5,37.5,[['2026-12-25',21600]]],'only the hours after midnight are doubled');
    assert.deepEqual([rows.xmas.grossAmount,rows.xmas.payParts],[Math.round((782+782*12*H/fullMonthSeconds('2026-12-25'))*100)/100,undefined]);
    const value=(holidayDayValue,amount=782)=>call('PATCH','/employees/xmas/rate',{paymentType:'FIXED_MONTHLY',amount,holidayDayValue,effectiveFrom:'2026-12-01',reason:'Synthetic',confirmed:true});
    assert.equal((await value(-1)).status,400);assert.equal((await value(60)).status,200);rows=await december();
    assert.deepEqual([rows.xmas.grossAmount,rows.xmas.holidayPay.amount,rows.xmas.holidayDayValue,rows.xmas.payParts],[872,90,60,undefined]);
    const period=await call('POST','/periods',{from:'2026-12-01',to:'2027-01-01',name:'Δεκέμβριος'});assert.equal(period.status,201,JSON.stringify(period.body));
    const lines=(await call('GET',`/periods/${period.body.id}`)).body.lines,line=id=>lines.find(row=>row.employeeId===id);
    assert.equal(Number(line('fix').grossAmount),rows.fix.grossAmount);assert.equal(line('day').calculationJson.payParts.length,2);assert.deepEqual([Number(line('xmas').grossAmount),line('xmas').calculationJson.holidayPay.amount],[872,90]);
    assert.ok(audits.includes('WORKFORCE_EMPLOYEE_WORK_DATES_UPDATED'));

    const follow=(active,today)=>db.$transaction(tx=>timeline.workDatesFollowStatus(tx,{companyId:'c',employeeId:'day',active,today})),spans=result=>result.after.spans;
    assert.deepEqual(spans(await follow(false,'2026-12-20')),[{from:null,to:'2026-12-20'}]);
    assert.deepEqual(spans(await follow(true,'2026-12-20')),[],'undone the same day');
    await follow(false,'2026-12-20');assert.deepEqual(spans(await follow(true,'2027-02-05')),[{from:null,to:'2026-12-20'},{from:'2027-02-05',to:null}],'a return opens a new span');
    assert.equal((await dates('day',{from:'2026-12-19'})).status,400,'spans never overlap');
    assert.equal((await db.$queryRaw`SELECT "terms" FROM "WorkforcePayTimeline" WHERE "employeeId"='day'`)[0].terms.length,3);
  }finally{
    if(server)await new Promise(resolve=>server.close(resolve));
    await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect();
  }
});
