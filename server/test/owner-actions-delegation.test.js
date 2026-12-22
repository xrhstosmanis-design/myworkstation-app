import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import {changeStaffCapability,staffCapabilities,staffProfiles,staffRequestCapability,validStaffCapabilities} from '../../shared/backoffice-staff.mjs';
import {enforceBackofficeStaff} from '../src/services/backoffice-staff-access.js';
import {canCorrectPaymentMethod,canCorrectIntoClosedShift,correctPaymentMethod} from '../src/lib/payment-method-correction.js';
import {assertCashTransferAccess} from '../src/lib/store-cash-transfer.js';
import {createCashReconciliationRouter} from '../src/routes/cash-reconciliation.js';

const rights=['payments.correct-method','payments.correct-method-closed','payments.cash-transfer','cash.review'];
const user={id:'staff',companyId:'a',storeId:'a1',sessionId:'session',sessionVersion:0,role:'EMPLOYEE',tokenType:'BACKOFFICE_USER',staffAccess:true,fullName:'Χειριστής'};
function policy(capabilities){
  let grant=capabilities;
  const db={company:{findUnique:async()=>({id:'a',active:true,licenseStatus:'ACTIVE',modules:['CASH_CONTROL','STORE_MODE','STORE_CHAT','AI_READER'].map(moduleKey=>({moduleKey,active:true}))})},
    $queryRaw:async(strings,...values)=>{const sql=strings.join('?');
      if(sql.includes('FROM "BackofficeStaffAccount" a'))return [{userId:'staff',companyId:'a',mustChangePassword:false}];
      if(sql.includes('FROM "BackofficeStaffGrant" g'))return values[2]==='a1'?[{profile:'MANAGER',capabilities:grant}]:[];
      return [];
    },$queryRawUnsafe:async()=>[{schema:'isolated',fence:null}]};
  return {db,set(value){grant=value}};
}
const admit=async(db,method,path,{storeId='a1',body={}}={})=>{
  const req={user:{...user},method,originalUrl:path,body,query:{},get:key=>key==='x-backoffice-store-id'?storeId:undefined};
  await enforceBackofficeStaff(db,req,{setHeader(){}});return req;
};

test('the new owner actions are separate choices, never part of a role preset, and carry their view',()=>{
  for(const key of rights){
    assert.ok(staffCapabilities.includes(key));
    for(const profile of Object.values(staffProfiles))assert.equal(profile.capabilities.includes(key),false);
    assert.equal(validStaffCapabilities([key]),false,'an action without its view is refused');
    assert.equal(validStaffCapabilities(changeStaffCapability([],key,true)),true);
  }
  assert.ok(!changeStaffCapability(changeStaffCapability([],'payments.correct-method-closed',true),'payments.correct-method',false).includes('payments.correct-method-closed'));
});

test('each request needs its exact right in the selected store and owner-only neighbours stay closed',async()=>{
  const transfer='/api/transactions/stores/a1/cash-transfer',review='/api/cash-reconciliation/stores/a1/reviews',correct='/api/transactions/stores/a1/payments/t/correct-method';
  const cases=[['POST',transfer,'payments.cash-transfer',{direction:'IN'}],['POST',review,'cash.review',{}],['POST',correct,'payments.correct-method',{paymentMethod:'CASH_SHIFT'}],
    ['GET','/api/transactions/stores/a1/payments/method-correction-candidates','payments.correct-method',{}]];
  for(const [method,path,key,body] of cases){
    const p=policy(changeStaffCapability([],key,true));
    assert.equal((await admit(p.db,method,path,{body})).staffGrant.capability,key);
    await assert.rejects(admit(p.db,method,path,{storeId:'a2',body}),{code:'STAFF_ACCESS_DENIED'});
    p.set(['payments.read','cash.read']);
    await assert.rejects(admit(p.db,method,path,{body}),{code:'STAFF_ACCESS_DENIED'});
  }
  for(const [method,path,body] of [['POST',transfer,{direction:'OUT'}],['POST','/api/transactions/stores/a1/shift-cash-transfer',{}],['GET','/api/cash-reconciliation/stores/a1/archive',{}],
    ['POST','/api/cash-reconciliation/stores/a1/kiosk-sources',{}],['POST','/api/cash-papers/stores/a1/read-next',{}]])assert.equal(staffRequestCapability(method,path,body),null);
});

test('payment correction and incoming cash follow the grant of this request, and closed shifts need the extra right',()=>{
  assert.equal(canCorrectPaymentMethod(user),false);
  const open={...user,paymentCorrectionCapability:'payments.correct-method'};
  assert.equal(canCorrectPaymentMethod(open),true);assert.equal(canCorrectIntoClosedShift(open),false);
  assert.equal(canCorrectIntoClosedShift({...open,closedShiftCorrection:true}),true);
  assert.equal(canCorrectIntoClosedShift({...user,closedShiftCorrection:true}),false);
  assert.equal(canCorrectIntoClosedShift({role:'OWNER'}),true);assert.equal(canCorrectIntoClosedShift({role:'MANAGER'}),false);
  assert.throws(()=>assertCashTransferAccess(user,'IN','a1'),{status:403});
  const granted={...user,cashTransferCapability:'payments.cash-transfer'};
  assert.doesNotThrow(()=>assertCashTransferAccess(granted,'IN','a1'));
  assert.throws(()=>assertCashTransferAccess(granted,'OUT','a1'),{status:403});assert.throws(()=>assertCashTransferAccess(granted,'IN','a2'),{status:403});
  assert.doesNotThrow(()=>assertCashTransferAccess({role:'OWNER'},'OUT','a1'));
});

test('a withdrawn grant stops the correction inside the transaction, before any write',async()=>{
  const body={paymentMethod:'CASH_SHIFT',sessionId:'s',expectedPaymentMethod:'BANK_TRANSFER',reason:'δοκιμαστική αιτία',idempotencyKey:'fixed-key-1'};
  const staff={...user,paymentCorrectionCapability:'payments.correct-method',closedShiftCorrection:true},writes=[];
  const db={$transaction:fn=>fn({$executeRaw:async()=>{writes.push(1);return 1},$queryRaw:async strings=>strings.join('').includes('FROM "CashShiftSession"')?[{id:'s',status:'CLOSED',expectedOperational:1,actualOperational:1,variance:0}]:[]})};
  const denied=()=>{throw Object.assign(new Error('Ανακλήθηκε.'),{status:403})};
  await assert.rejects(correctPaymentMethod(db,{companyId:'a',storeId:'a1',transactionId:'t',user:staff,authorize:async()=>denied()},body),{status:403});
  await assert.rejects(correctPaymentMethod(db,{companyId:'a',storeId:'a1',transactionId:'t',user:staff,authorize:async()=>{},authorizeClosed:async()=>denied()},body),{status:403,message:'Ανακλήθηκε.'});
  await assert.rejects(correctPaymentMethod(db,{companyId:'a',storeId:'a1',transactionId:'t',user:staff},body),{status:403});
  assert.equal(writes.length,0);
});

test('delegated cash review reads and records as the operator, rechecks in the write, and keeps owner routes closed',async()=>{
  const p=policy(['cash.read','cash.review']),seen=[];
  const repository={generation:async()=>'0',read:async(scope)=>({storeId:scope.storeId}),
    apply:async(scope,actor,data,authorizeWrite)=>{seen.push({scope,actor});await authorizeWrite(p.db);return {storeId:scope.storeId}}};
  const app=express();app.use(express.json());
  app.use(async(req,res,next)=>{req.user={...user};req.staffGrant={capability:'cash.review'};next()});
  app.use(createCashReconciliationRouter({db:p.db,repository,imports:{},onError(){},authorize:async()=>{throw Object.assign(new Error(),{code:'CASH_PAPER_ACCESS_DENIED',status:403})}}));
  const server=http.createServer(app);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const call=(path,body)=>fetch(`http://127.0.0.1:${server.address().port}${path}`,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{});
  const review={requestId:'3f0d9c1e-6f5f-4c0e-9a55-0a4f3d2b1c11',generation:'0',head:'0'.repeat(64),period:{from:'2026-12-20',to:'2026-12-20'},data:{kind:'CONFIRM',sessionId:'s',sourceHash:'0'.repeat(64),planHash:'0'.repeat(64),note:'έλεγχος στοιχείων βάρδιας',reviewed:true}};
  try{
    assert.equal((await call('/stores/a1?from=2026-12-20&to=2026-12-20')).status,200);
    const saved=await call('/stores/a1/reviews',review);assert.equal(saved.status,200,await saved.text());
    assert.deepEqual(seen[0].actor.id,'staff');assert.equal(seen[0].actor.fullName,'Χειριστής');assert.equal(seen[0].scope.companyId,'a');
    assert.equal((await call('/stores/a2/reviews',review)).status,403);
    assert.equal((await call('/stores/a1/kiosk-sources?from=2026-12-20&to=2026-12-20')).status,403);
    p.set(['cash.read']);assert.equal((await call('/stores/a1/reviews',review)).status,403);
  }finally{server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));}
});
