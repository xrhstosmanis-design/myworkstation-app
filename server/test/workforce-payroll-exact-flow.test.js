import * as holidayRules from '../src/workforce-holidays.js';
import * as payTimeline from '../src/workforce-pay-timeline.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import express from 'express';
import * as payroll from '../src/workforce-v2-payroll.js';
import {posShiftEndTimes} from '../src/services/workforce-shift-end.js';
import {assertNoPendingRemuneration} from '../src/workforce-pending-pay.js';

test('draft payroll pays exact shift time, deducts money already taken once and locks',async()=>{
  const employee={id:'e1',fullName:'Synthetic Employee',paymentType:'HOURLY',hourlyRates:[{hourlyRate:5}],dailyRate:null,fixedMonthlyAmount:null};
  const sessions=[
    {id:'s1',employeeId:'e1',employee,startedAt:new Date('2026-12-03T06:00:00Z'),endedAt:new Date('2026-12-03T14:30:36Z'),workedMinutes:511,overtimeMinutes:0,status:'APPROVED',issueJson:{issues:[{code:'OVER_8_HOURS'}]},clockInEntryId:'in1'},
    {id:'s2',employeeId:'e1',employee,startedAt:new Date('2026-12-07T06:00:00Z'),endedAt:new Date('2026-12-07T18:00:00Z'),workedMinutes:720,overtimeMinutes:240,status:'NEEDS_APPROVAL',issueJson:{issues:[{code:'AUTO_OUT_12H'}]},clockInEntryId:'in2'}
  ];
  const payments=[
    {id:'p1',employeeId:'e1',storeId:'store',companyId:'company',paymentType:'ADVANCE',amount:207,paymentDate:new Date('2026-12-08'),note:'Περίοδος 2026-12 · x',payrollPeriodId:null,live:{amount:20}},
    {id:'p2',employeeId:'e1',storeId:'store',companyId:'company',paymentType:'REST_DAY',amount:60,paymentDate:new Date('2026-12-09'),note:'Περίοδος 2026-12 · x',payrollPeriodId:null,live:{amount:60,reversed:true}},
    {id:'p3',employeeId:'e1',storeId:'store',companyId:'company',paymentType:'REST_DAY',amount:30,paymentDate:new Date('2026-12-02'),note:'Περίοδος 2026-11 · x',payrollPeriodId:null,live:{amount:30}}
  ];
  let period=null,lines=[];const touch=()=>new Date();
  const db={
    $transaction:fn=>fn(db),$executeRaw:async()=>1,
    $queryRaw:async strings=>{const sql=strings.join('?');
      if(sql.includes('to_regclass'))return [{ready:false}];
      if(sql.includes('FROM "WorkforceEmployeePayment" p'))return payments.map(p=>({...p,recordedAmount:p.amount,amount:p.live?.amount??p.amount,reversed:Boolean(p.live?.reversed),periodStart:period?.periodStart,periodEnd:period?.periodEnd}));
      if(sql.includes('FROM "CashShiftSession"')&&sql.includes('"closedAt"'))return [{id:'shift2',closedAt:new Date('2026-12-07T19:00:00Z')}];
      if(sql.includes('"WorkforcePayrollPeriod"'))return [];
      if(sql.includes('"BankAccount"'))return [{id:'bank'}];
      assert.fail(sql);},
    workforceTimeClockEntry:{findMany:async()=>[{id:'in2',note:'Αυτόματη έναρξη από άνοιγμα POS shift2'}]},
    workforceAttendanceSession:{findMany:async()=>sessions,count:async({where})=>where.status?sessions.filter(s=>where.status.in.includes(s.status)).length:0},
    workforceEmployee:{findMany:async()=>[employee],findFirst:async()=>employee},
    workforceScheduleAssignment:{findMany:async()=>[]},workforceAbsence:{findMany:async()=>[]},workforceLeaveRequest:{findMany:async()=>[]},
    workforcePayrollPeriod:{findFirst:async({where})=>where.id&&period?{...period,lines:lines.map(l=>({...l})),payments:payments.filter(p=>p.payrollPeriodId==='period'),closing:null}:null,
      create:async({data})=>{const {lines:nested,...rest}=data;period={...rest,id:'period',status:'DRAFT',updatedAt:touch()};lines=nested.create.map((l,i)=>({...l,id:`l${i}`,paidAmount:0}));return period},
      update:async({data})=>Object.assign(period,data,{updatedAt:touch()})},
    workforcePayrollLine:{findMany:async()=>lines,findUnique:async({where})=>lines.find(l=>l.employeeId===where.payrollPeriodId_employeeId.employeeId),
      update:async({where,data})=>Object.assign(lines.find(l=>where.id?l.id===where.id:l.employeeId===where.payrollPeriodId_employeeId.employeeId),data)},
    workforceEmployeePayment:{findUnique:async()=>null,findMany:async()=>payments.filter(p=>p.payrollPeriodId==='period'),update:async({where,data})=>Object.assign(payments.find(p=>p.id===where.id),data),
      aggregate:async()=>({_sum:{amount:payments.filter(p=>p.payrollPeriodId==='period').reduce((s,p)=>s+Number(p.amount),0)}}),create:async({data})=>{const row={...data,id:`new${payments.length}`};payments.push(row);return row}},
    workforcePayrollClosing:{create:async({data})=>({...data,id:'closing',closedAt:touch()})}
  };
  const source=await readFile(new URL('../src/routes/platform-workforce-v2-payroll.js',import.meta.url),'utf8');
  const deps={Router:express.Router,prisma:db,crypto:globalThis.crypto,...payTimeline,...holidayRules,PERSONNEL_PAYROLL:'P',requirePersonnelPackage:async()=>{},...payroll,posShiftEndTimes,assertNoPendingRemuneration,audit:async()=>{},contextFor:async()=>({company:{id:'company'},store:{id:'store'}}),requireStaffAction:async()=>{},requireStaffGrant:async()=>{},staffError:()=>new Error()};
  const router=new Function(...Object.keys(deps),source.replace(/^import .*;\s*$/gm,'').replace('export default router;','return router;'))(...Object.values(deps));
  const app=express();app.use(express.json());app.use('/companies/:companyId/stores/:storeId',router);app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:error.message}));
  const server=await new Promise(resolve=>{const handle=app.listen(0,'127.0.0.1',()=>resolve(handle))});
  const call=async(path,body)=>{const response=await fetch(`http://127.0.0.1:${server.address().port}/companies/company/stores/store${path}`,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{});return {status:response.status,body:await response.json()}};
  const range={from:'2026-12-01T00:00:00.000Z',to:'2027-01-01T00:00:00.000Z'};
  try{
    const preview=await call(`/preview?from=${range.from}&to=${range.to}`);
    assert.equal(preview.status,200,JSON.stringify(preview.body));
    const [entry]=preview.body.entries;
    assert.equal(entry.actualSeconds,8*3600+30*60+36+13*3600);
    assert.equal(entry.grossAmount,107.55);assert.equal(entry.deductions.advances,20);assert.equal(entry.deductions.restDays,0);assert.equal(entry.balanceAmount,87.55);
    assert.equal(payments[0].payrollPeriodId,null,'preview must not write');

    assert.equal((await call('/periods',{...range,name:'Δεκέμβριος'})).status,201);
    assert.deepEqual([payments[0].payrollPeriodId,Number(payments[0].amount)],['period',20]);
    assert.equal(payments[1].payrollPeriodId,null);assert.equal(payments[2].payrollPeriodId,null);
    assert.equal(lines[0].balanceAmount,87.55);

    const pay=amount=>call('/periods/period/payments',{employeeId:'e1',amount,paymentMethod:'BANK_TRANSFER',requestKey:`synthetic-${amount}`});
    assert.equal((await pay(87.55)).status,409,'unapproved time blocks payment');
    sessions[1].status='APPROVED';sessions[1].endedAt=new Date('2026-12-07T19:00:00Z');
    payments.push({id:'p4',employeeId:'e1',storeId:'store',companyId:'company',paymentType:'ADVANCE',amount:10,paymentDate:new Date('2026-12-30'),note:'Περίοδος 2026-12 · x',payrollPeriodId:null});
    assert.match((await pay(87.55)).body.error,/77\.55/,'an advance taken after the draft still counts');
    const paid=await pay(77.55);assert.equal(paid.status,201,JSON.stringify(paid.body));assert.equal(paid.body.balanceAmount,0);
    const closed=await call('/periods/period/close',{confirmed:true,reason:'Synthetic close'});
    assert.equal(closed.status,200,JSON.stringify(closed.body));assert.equal(closed.body.totals.paidAmount,107.55);
  }finally{await new Promise(resolve=>server.close(resolve))}
});
