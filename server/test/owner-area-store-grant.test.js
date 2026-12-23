import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerAreaActions,ownerAreaAllows} from '../../shared/backoffice-owner-areas.mjs';
import {changeStaffCapability,staffCapabilities,staffPermissionSections,staffProfiles,validStaffCapabilities} from '../../shared/backoffice-staff.mjs';
import {createStaffInput} from '../src/services/backoffice-staff-accounts.js';
import {enforceBackofficeStaff} from '../src/services/backoffice-staff-access.js';

// Production has no company-rights column. A company screen must therefore work
// from the operator's ordinary store rights alone.
function fixture(){
  const state={profile:'STOCKTAKER',caps:[],modules:['CORE','INVENTORY','CASH_CONTROL','WHOLESALE_B2B'],audit:[],auditFails:false,sql:[]};
  const db={company:{findUnique:async()=>({id:'a',active:true,licenseStatus:'ACTIVE',modules:state.modules.map(moduleKey=>({moduleKey,active:true}))})},
    $queryRawUnsafe:async()=>[{schema:'isolated',fence:null}],
    $executeRaw:async(strings,...values)=>{assert.match(strings.join('?'),/INSERT INTO "BackofficeStaffAudit"/);if(state.auditFails)throw Error('AUDIT');state.audit.push(values)},
    $queryRaw:async(strings,...values)=>{const sql=strings.join('?');state.sql.push(sql);
      if(sql.includes('FROM "BackofficeStaffAccount" a'))return [{userId:'staff',companyId:'a',mustChangePassword:false,partnerAccess:state.profile==='PARTNER'}];
      if(sql.includes('FROM "BackofficeStaffGrant" g'))return values[2]==='a1'?[{profile:state.profile,capabilities:state.caps}]:[];
      return []}};
  const admit=async(area,method,path,{store='a1',headers={},body={}}={})=>{
    const all={...(store?{'x-backoffice-store-id':store}:{}),...(area===undefined?{}:{'x-backoffice-owner-area':area}),...headers};
    const req={method,originalUrl:path,query:{},body,user:{id:'staff',companyId:'a',sessionId:'session',sessionVersion:0,role:'EMPLOYEE',tokenType:'BACKOFFICE_USER',staffAccess:true},get:key=>all[key]};
    await enforceBackofficeStaff(db,req,{setHeader(){}});return req;
  };
  return {state,admit};
}
const denied={code:'STAFF_ACCESS_DENIED'};

test('every company screen is one visible choice in the ordinary rights of any role, and in no default',()=>{
  const section=staffPermissionSections.find(row=>row.key==='company-areas');
  assert.match(section.label,/ΟΛΑ τα καταστήματα/);
  assert.deepEqual(section.actions.map(row=>row.key),ownerAreaActions.map(row=>row.key));
  for(const {key} of ownerAreaActions){
    assert.ok(staffCapabilities.includes(key));
    for(const [profile,{capabilities}] of Object.entries(staffProfiles)){
      assert.ok(!capabilities.includes(key));
      const grants=[{storeId:'a1',profile,capabilities:[key]}];
      assert.equal(createStaffInput.safeParse({username:'user@example.invalid',fullName:'Synthetic',password:'isolated-password',pin:'1234',grants}).success,true,profile);
    }
  }
  assert.equal(validStaffCapabilities([...staffCapabilities]),true);
});
test('manager, partner and employee open the granted screen without any company-rights storage',async()=>{
  for(const profile of ['MANAGER','PARTNER','STOCKTAKER','AUDITOR']){
    const f=fixture();f.state.profile=profile;f.state.caps=['owner-area.customers'];
    const req=await f.admit('owner-area.customers','PATCH','/api/customer-control/c1',{body:{name:'Μυστικό',phone:'69'}});
    assert.equal(req.user.role,'MANAGER');assert.equal(req.user.staffAccess,true);assert.equal(req.user.storeId,undefined);assert.equal(req.staffOwnerArea.storeId,'a1');
    assert.ok(!f.state.sql.some(sql=>sql.includes('companyCapabilities')));
    const [,company,actor,,event,detail]=f.state.audit[0];
    assert.deepEqual([company,actor,event],['a','staff','OWNER_AREA_CHANGE_REQUESTED']);
    assert.deepEqual(JSON.parse(detail),{capability:'owner-area.customers',storeId:'a1',method:'PATCH',path:'/api/customer-control/c1',fields:['name','phone']});
  }
});
test('another screen, store, module, header mix or an unrecorded change stays closed',async()=>{
  const f=fixture(),key='owner-area.customers',path='/api/customer-control';
  await assert.rejects(f.admit(key,'POST',path),denied);
  f.state.caps=[key];
  await assert.rejects(f.admit('owner-area.suppliers','POST','/api/supplier-control/s1/units'),denied);
  await assert.rejects(f.admit(key,'POST','/api/supplier-control/s1/units'),denied);
  await assert.rejects(f.admit(key,'POST',path,{store:'a2'}),denied);
  await assert.rejects(f.admit(key,'POST',path,{store:''}),denied);
  await assert.rejects(f.admit('','POST',path),denied);
  await assert.rejects(f.admit(undefined,'POST',path),denied);
  await assert.rejects(f.admit(key,'POST',path,{headers:{'x-backoffice-owner-tool':'price-checker.manage'}}),denied);
  f.state.modules=['INVENTORY'];await assert.rejects(f.admit(key,'POST',path),{code:'MODULE_DISABLED'});f.state.modules=['CORE'];
  await f.admit(key,'GET','/api/customer-control/report');assert.equal(f.state.audit.length,0);
  f.state.auditFails=true;await assert.rejects(f.admit(key,'POST',path),/AUDIT/);
});
test('payments and receiving are not part of the supplier screen; cash photos are a separate choice',()=>{
  for(const [method,path] of [['POST','/api/transactions/stores/a1'],['POST','/api/purchase-orders'],['GET','/api/supplier-control/s1/product-transfer']])assert.equal(ownerAreaAllows('owner-area.suppliers',method,path),false);
  assert.deepEqual(changeStaffCapability([],'cash.photos',true).sort(),['cash.photos','cash.read']);
  assert.ok(!changeStaffCapability([],'cash.read',true).includes('cash.photos'));
});
