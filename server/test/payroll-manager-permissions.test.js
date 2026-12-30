import * as holidayRules from '../src/workforce-holidays.js';
import * as payTimeline from '../src/workforce-pay-timeline.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import express from 'express';
import * as payroll from '../src/workforce-v2-payroll.js';
import {assertNoPendingRemuneration} from '../src/workforce-pending-pay.js';
import {requireStaffAction,requireStaffGrant,staffError} from '../src/services/backoffice-staff-access.js';
import {changeStaffCapability,staffProfiles,staffRequestCapability,validStaffCapabilities} from '../../shared/backoffice-staff.mjs';

const base='/api/platform/store-modules/companies/company/stores/store/workforce-v2/payroll';
const writes=[['POST','/periods','payroll.manage'],['POST','/periods/p/recalculate','payroll.manage'],['POST','/periods/p/payments','payroll.pay'],['POST','/periods/p/close','payroll.close'],['PATCH','/employees/e1/rate','payroll.rates'],['PATCH','/employees/e1/work-dates','payroll.rates']];

test('each payroll action has its own explicit permission and no profile gets one by default',()=>{
  for(const [method,path,capability] of writes){
    assert.equal(staffRequestCapability(method,base+path),capability);
    assert.equal(staffRequestCapability(method==='POST'?'DELETE':'POST',base+path),null);
    assert.equal(validStaffCapabilities([capability]),false);
    assert.equal(validStaffCapabilities(['payroll.read',capability]),true);
    for(const profile of Object.values(staffProfiles))assert.equal(profile.capabilities.includes(capability),false);
  }
  assert.equal(staffRequestCapability('GET',base+'/open-cash-sessions'),'payroll.pay');
  assert.equal(staffRequestCapability('GET',base+'/periods'),'payroll.read');
  assert.equal(staffRequestCapability('POST',base+'/periods/p/reopen'),null);
  assert.deepEqual(changeStaffCapability([],'payroll.pay',true).sort(),['payroll.pay','payroll.read']);
  assert.deepEqual(changeStaffCapability(['payroll.read','payroll.pay'],'payroll.read',false),[]);
});

test('delegated managers write payroll only with the live permission of the selected store',async()=>{
  let capabilities=[],packages=['PERSONNEL_BASIC','PERSONNEL_PAYROLL'];const done=[];
  const employee={id:'e1',fullName:'Synthetic',paymentType:'FIXED_MONTHLY',dailyRate:null,fixedMonthlyAmount:800};
  const db={
    company:{findUnique:async()=>({id:'company',active:true,licenseStatus:'ACTIVE',modules:[]})},
    $transaction:fn=>fn(db),
    $executeRawUnsafe:async()=>0,$executeRaw:async()=>1,
    $queryRaw:async(strings,...values)=>{const sql=strings.join('?');
      if(sql.includes('FROM "BackofficeStaffAccount" a'))return [{mustChangePassword:false}];
      if(sql.includes('FROM "BackofficeStaffGrant" g'))return values.includes('store')?[{profile:'MANAGER',capabilities}]:[];
      if(sql.includes('FROM "StorePaidModule"'))return packages.map(moduleKey=>({moduleKey,active:true}));
      if(sql.includes('to_regclass'))return [{ready:false}];
      if(sql.includes('FROM "WorkforceEmployee"')||sql.includes('"WorkforcePayrollPeriod"'))return [];
      return [{generation:'0',id:'store',active:true,maintenance:false}];},
    workforceEmployee:{findFirst:async({where})=>{assert.equal(where.companyId,'company');assert.equal(where.baseStoreId,'store');return where.id==='e1'?employee:null},update:async({data})=>{done.push(['employee',data])}},
    workforceHourlyRate:{findFirst:async()=>null,create:async({data})=>{done.push(['rate',data])},update:async()=>{}},
    workforceEmployeePayment:{findUnique:async()=>null},
    workforcePayrollPeriod:{findFirst:async()=>null}
  };
  const source=await readFile(new URL('../src/routes/platform-workforce-v2-payroll.js',import.meta.url),'utf8');
  const action=async(_db,req,storeId,capability)=>{if(req.user.storeId!==storeId||req.staffGrant?.capability!==capability||!capabilities.includes(capability))throw staffError()};
  const grant=async(_db,_user,_store,capability)=>{if(!capabilities.includes(capability)||!packages.includes('PERSONNEL_PAYROLL'))throw staffError()};
  const deps={Router:express.Router,prisma:db,crypto:globalThis.crypto,...payTimeline,...holidayRules,PERSONNEL_PAYROLL:'P',requirePersonnelPackage:async()=>assert.fail('staff must not use the owner path'),...payroll,posShiftEndTimes:async()=>new Map(),assertNoPendingRemuneration,audit:async(_tx,_req,entry)=>{done.push(['audit',entry.action])},contextFor:async()=>({company:{id:'company'},store:{id:'store'}}),requireStaffAction:action,requireStaffGrant:grant,staffError};
  const router=new Function(...Object.keys(deps),source.replace(/^import .*;\s*$/gm,'').replace('export default router;','return router;'))(...Object.values(deps));
  const app=express();app.use(express.json());
  app.use((req,_res,next)=>{const capability=staffRequestCapability(req.method,req.originalUrl.split('?')[0]);req.user={id:'staff',companyId:'company',storeId:'store',staffAccess:true};req.staffGrant={capability};next()});
  app.use('/api/platform/store-modules/companies/:companyId/stores/:storeId/workforce-v2/payroll',router);
  app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:error.message}));
  const server=await new Promise(resolve=>{const handle=app.listen(0,'127.0.0.1',()=>resolve(handle))});
  const call=async(method,path,body={})=>{const response=await fetch(`http://127.0.0.1:${server.address().port}${base}${path}`,{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)});return {status:response.status,body:await response.json()}};
  const bodies={'/periods':{from:'2026-12-01',to:'2027-01-01',name:'x'},'/periods/p/payments':{employeeId:'e1',amount:5,paymentMethod:'CASH_SHIFT',sessionId:'s',requestKey:'synthetic-key'},'/employees/e1/rate':{paymentType:'HOURLY',amount:5,effectiveFrom:'2026-12-01',reason:'Synthetic rate',confirmed:true}};
  try{
    for(const [method,path,capability] of writes){
      capabilities=['payroll.read',...writes.map(item=>item[2]).filter(key=>key!==capability)];
      assert.equal((await call(method,path,bodies[path]||{confirmed:true,reason:'Synthetic'})).status,403,`${path} without ${capability}`);
    }
    assert.deepEqual(done,[]);
    capabilities=['payroll.read','payroll.pay'];
    assert.equal((await call('POST','/periods/p/payments',bodies['/periods/p/payments'])).status,403,'cash needs payments.cash too');
    capabilities.push('payments.cash');
    assert.equal((await call('POST','/periods/p/payments',bodies['/periods/p/payments'])).status,409,'authorized, then stopped by the missing period');
    capabilities=['payroll.read','payroll.rates'];
    const rate=bodies['/employees/e1/rate'];
    assert.equal((await call('PATCH','/employees/foreign/rate',rate)).status,404);
    for(const bad of [{amount:0},{amount:'x'},{paymentType:'UNSET'},{effectiveFrom:'later'},{reason:''},{confirmed:false}])assert.equal((await call('PATCH','/employees/e1/rate',{...rate,...bad})).status,400);
    assert.deepEqual(done,[]);
    const saved=await call('PATCH','/employees/e1/rate',rate);assert.equal(saved.status,200,JSON.stringify(saved.body));
    assert.equal(done[0][1].hourlyRate,5);assert.deepEqual(done[1],['employee',{paymentType:'HOURLY',dailyRate:null,fixedMonthlyAmount:null}]);assert.deepEqual(done[2],['audit','WORKFORCE_EMPLOYEE_PAY_UPDATED']);
    assert.equal((await call('PATCH','/employees/foreign/work-dates',{to:'2026-12-10',reason:'Synthetic',confirmed:true})).status,404);
    assert.equal((await call('PATCH','/employees/e1/work-dates',{to:'2026-12-10',reason:'Synthetic',confirmed:true})).status,200);assert.deepEqual(done.at(-1),['audit','WORKFORCE_EMPLOYEE_WORK_DATES_UPDATED']);
    packages=['PERSONNEL_BASIC'];assert.equal((await call('PATCH','/employees/e1/rate',rate)).status,403);
  }finally{await new Promise(resolve=>server.close(resolve))}
});

test('the shared grant check accepts the new permissions only with the payroll package',async()=>{
  let packages=[];
  const db={company:{findUnique:async()=>({id:'company',active:true,licenseStatus:'ACTIVE',modules:[]})},$queryRaw:async strings=>{const sql=strings.join('?');if(sql.includes('FROM "BackofficeStaffAccount" a'))return [{mustChangePassword:false}];if(sql.includes('FROM "BackofficeStaffGrant" g'))return [{profile:'MANAGER',capabilities:['payroll.read','payroll.manage']}];if(sql.includes('FROM "StorePaidModule"'))return packages.map(moduleKey=>({moduleKey,active:true}));return []}};
  const user={id:'staff',companyId:'company',storeId:'store',role:'EMPLOYEE',tokenType:'BACKOFFICE_USER',staffAccess:true,sessionId:'session',sessionVersion:0};
  packages=['PERSONNEL_BASIC'];
  await assert.rejects(requireStaffGrant(db,user,'store','payroll.manage'),error=>error.code==='MODULE_DISABLED');
  packages=['PERSONNEL_BASIC','PERSONNEL_PAYROLL'];
  await assert.rejects(requireStaffGrant(db,user,'store','payroll.pay'),error=>error.code==='STAFF_ACCESS_DENIED');
  await assert.rejects(requireStaffAction(db,{user,staffGrant:{capability:'payroll.read'},get:()=>'',body:{}},'store','payroll.manage'),error=>error.status===403);
});
