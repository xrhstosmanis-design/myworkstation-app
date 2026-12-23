import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as catalogue from '../../shared/backoffice-staff-company.mjs';
import {companyProtocolAreaActions as ownerAreaActions,ownerAreaAllows} from '../../shared/backoffice-owner-areas.mjs';
import {changeStaffCapability,staffProfiles,staffRequestCapability} from '../../shared/backoffice-staff.mjs';
import {enforceBackofficeStaff,liveStaff,staffError} from '../src/services/backoffice-staff-access.js';

const identity={id:'staff',companyId:'a',sessionId:'session',sessionVersion:0,role:'EMPLOYEE',tokenType:'BACKOFFICE_USER',staffAccess:true};
async function fixture(){
  const state={caps:[],modules:['CORE','INVENTORY','CASH_CONTROL','WHOLESALE_B2B'],partner:false,audit:[],auditFails:false};
  const source=(await readFile(new URL('../src/services/backoffice-staff-company.js',import.meta.url),'utf8')).replace(/^import .*;\s*$/gm,'').replace(/^export /gm,'');
  const deps={...catalogue,staffError,liveStaff:async()=>({companyId:'a',mustChangePassword:false,revision:1,partnerAccess:state.partner}),
    companyModuleState:async()=>({active:true,licenseAllowed:true,activeModules:state.modules}),isBackofficeCompanyInstalled:async()=>true};
  const {enforceStaffCompanyRequest}=new Function(...Object.keys(deps),source+';return {enforceStaffCompanyRequest};')(...Object.values(deps));
  const db={$queryRaw:async()=>[{companyCapabilities:state.caps}],$executeRaw:async(strings,...values)=>{assert.match(strings.join('?'),/INSERT INTO "BackofficeStaffAudit"/);if(state.auditFails)throw Error('AUDIT');state.audit.push(values)}};
  return {state,again:req=>enforceStaffCompanyRequest(db,req),async admit(area,method,path,{headers={},user={},body={}}={}){
    const all={'x-backoffice-company-id':'a',...(area===undefined?{}:{'x-backoffice-owner-area':area}),...headers};
    const req={method,originalUrl:path,query:{},body,user:{...identity,...user},get:key=>all[key]};
    await enforceStaffCompanyRequest(db,req);return req;
  }};
}

test('each owner screen is a separate company choice that opens only its own requests',async()=>{
  const f=await fixture(),samples={
    'owner-area.customers':['POST','/api/customer-control/c1/balance-adjustments'],'owner-area.expense-categories':['DELETE','/api/management/expense-categories/e1'],
    'owner-area.customer-categories':['POST','/api/management/customer-categories'],'owner-area.professions':['POST','/api/management/professions/synchronize'],
    'owner-area.banks':['PATCH','/api/management/business-units/banks/b1'],'owner-area.shipping-methods':['POST','/api/management/business-units/shipping-methods'],
    'owner-area.pos-terminals':['DELETE','/api/management/business-units/pos-terminals/t1'],'owner-area.categories':['PATCH','/api/management/products/bulk-move'],
    'owner-area.vat-departments':['PATCH','/api/management/vat-departments/products/bulk-assign'],'owner-area.product-companies':['DELETE','/api/management/product-companies/p1'],
    'owner-area.modifiers':['PUT','/api/management/modifiers/modifiers/m1/inventory-price'],
    'owner-area.promotions':['PATCH','/api/price-catalog/promotions/p1/scoped'],'owner-area.product-catalog':['PUT','/api/owner-products/bulk-audience-discount'],
    'owner-area.wholesale-customers':['POST','/api/wholesale/customers'],'owner-area.wholesale-prices':['PUT','/api/wholesale/price-lists/l1/products'],
    'owner-area.wholesale-orders':['POST','/api/wholesale/orders'],'owner-area.wholesale-portal':['PATCH','/api/wholesale/portal/accounts/a1']};
  assert.deepEqual(Object.keys(samples).sort(),ownerAreaActions.map(row=>row.key).sort());
  for(const [key,[method,path]] of Object.entries(samples)){
    f.state.caps=[key];
    const req=await f.admit(key,method,path);
    assert.equal(req.user.role,'MANAGER');assert.equal(req.user.staffAccess,true);assert.equal(req.user.companyId,'a');assert.equal(req.staffCompanyGrant,undefined);
    for(const [other,[m,p]] of Object.entries(samples))if(other!==key){
      await assert.rejects(f.admit(key,m,p),{code:'STAFF_ACCESS_DENIED'},`${key} must not open ${p}`);
      await assert.rejects(f.admit(other,m,p),{code:'STAFF_ACCESS_DENIED'},`${other} was not granted`);
    }
    await assert.rejects(f.admit(undefined,method,path),{code:'STAFF_ACCESS_DENIED'});
    f.state.caps=[];await assert.rejects(f.admit(key,method,path),{code:'STAFF_ACCESS_DENIED'});
    for(const profile of Object.values(staffProfiles))assert.ok(!profile.capabilities.includes(key));
  }
});

test('company, store, partner, module and unknown-area boundaries stay closed',async()=>{
  const f=await fixture(),key='owner-area.customers',path='/api/customer-control';f.state.caps=[key];
  await assert.rejects(f.admit(key,'POST',path,{headers:{'x-backoffice-company-id':'b'}}),{code:'STAFF_ACCESS_DENIED'});
  await assert.rejects(f.admit(key,'POST',path,{headers:{'x-backoffice-store-id':'a1'}}),{code:'STAFF_ACCESS_DENIED'});
  await assert.rejects(f.admit(key,'POST',path,{user:{storeId:'a1'}}),{code:'STAFF_ACCESS_DENIED'});
  await assert.rejects(f.admit('owner-area.*','POST',path),{code:'STAFF_ACCESS_DENIED'});
  await assert.rejects(f.admit('','POST',path),{code:'STAFF_ACCESS_DENIED'});
  f.state.partner=true;await assert.rejects(f.admit(key,'POST',path),{code:'STAFF_PARTNER_STORE_ONLY'});f.state.partner=false;
  f.state.modules=['INVENTORY'];await assert.rejects(f.admit(key,'POST',path),{code:'MODULE_DISABLED'});
  for(const path of ['/api/management/parameters','/api/management/parameters/email','/api/platform/companies','/api/customer-control/../management/parameters','/api/backoffice-staff/accounts','/api/wholesale/seller-admin/users/u1/membership','/api/wholesale/seller-admin/users/u1/assignments'])
    for(const {key} of ownerAreaActions)for(const method of ['GET','POST','PATCH','PUT','DELETE'])assert.equal(ownerAreaAllows(key,method,path),false,`${key} ${path}`);
});

test('invoice archive, draft deletion and counted-cost correction need their exact right in the selected store',async()=>{
  let grant=[],ownOrder=true;
  const db={company:{findUnique:async()=>({id:'a',active:true,licenseStatus:'ACTIVE',modules:['DOCUMENTS','INVENTORY'].map(moduleKey=>({moduleKey,active:true}))})},
    $queryRawUnsafe:async()=>[{schema:'isolated',fence:null}],
    $queryRaw:async(strings,...values)=>{const sql=strings.join('?');
      if(sql.includes('FROM "BackofficeStaffAccount" a'))return [{userId:'staff',companyId:'a',mustChangePassword:false}];
      if(sql.includes('FROM "BackofficeStaffGrant" g'))return values[2]==='a1'?[{profile:'MANAGER',capabilities:grant}]:[];
      if(sql.includes('FROM "PurchaseOrder"'))return ownOrder?[{id:'o1'}]:[];return []}};
  const admit=async(method,path,store='a1')=>{const req={user:{...identity},method,originalUrl:path,body:{storeId:store},query:{},get:key=>key==='x-backoffice-store-id'?store:undefined};await enforceBackofficeStaff(db,req,{setHeader(){}});return req};
  for(const [method,path,key] of [['POST','/api/purchase-orders/o1/archive','invoices.archive'],['DELETE','/api/purchase-orders/o1','invoices.delete-draft'],['DELETE','/api/commerce/documents/inbox/i1','invoices.delete-draft'],['POST','/api/purchase-orders/o1/correct-historical-cost','invoices.reopen']]){
    assert.equal(staffRequestCapability(method,path,{}),key);
    grant=changeStaffCapability([],key,true);assert.ok(grant.includes('invoices.read'));
    assert.equal((await admit(method,path)).staffGrant.capability,key);
    await assert.rejects(admit(method,path,'a2'),{code:'STAFF_ACCESS_DENIED'});
    if(path.includes('purchase-orders')){ownOrder=false;await assert.rejects(admit(method,path),{code:'STAFF_OBJECT_NOT_FOUND'});ownOrder=true}
    grant=['invoices.read'];await assert.rejects(admit(method,path),{code:'STAFF_ACCESS_DENIED'});
  }
});

test('every accepted change records the operator once, without values, and is refused when it cannot be recorded',async()=>{
  const f=await fixture(),key='owner-area.customers',path='/api/customer-control/c1';f.state.caps=[key];
  await f.admit(key,'GET','/api/customer-control/report');assert.equal(f.state.audit.length,0);
  const req=await f.admit(key,'PATCH',path,{body:{name:'Μυστικό όνομα',phone:'6900000000'}});
  req.user={...identity};await f.again(req);
  assert.equal(f.state.audit.length,1);const [,company,actor,,event,detail]=f.state.audit[0];
  assert.deepEqual([company,actor,event],['a','staff','OWNER_AREA_CHANGE_REQUESTED']);
  assert.deepEqual(JSON.parse(detail),{capability:key,method:'PATCH',path,fields:['name','phone']});
  f.state.caps=[];await assert.rejects(f.admit(key,'PATCH',path),{code:'STAFF_ACCESS_DENIED'});assert.equal(f.state.audit.length,1);
  f.state.caps=[key];f.state.auditFails=true;await assert.rejects(f.admit(key,'PATCH',path),/AUDIT/);
});

test('offer and wholesale routes keep staff out unless auth admitted that exact owner screen',async()=>{
  const read=name=>readFile(new URL('../src/routes/'+name,import.meta.url),'utf8');
  const guard=await read('price-catalog-promotion-guard.js');
  assert.match(guard,/const ownerAdmitted=req=>Boolean\(req\.staffOwnerArea\)\|\|req\.staffOwnerAction==='products\.wholesale-price'/);
  assert.match(guard,/if\(req\.user\?\.staffAccess===true&&!ownerAdmitted\(req\)\)\{/);
  const b2b=await read('wholesale-b2b.js');
  assert.match(b2b,/const staffReader=req=>req\.user\?\.staffAccess===true&&!req\.staffOwnerArea;/);
  assert.match(b2b,/if\(staffReader\(req\)\)return delegatedWholesaleRead\(req\)\?next\(\):next\(staffError\(\)\)/);
  assert.match(await read('owner-products.js'),/\(user\.staffAccess && !req\.staffOwnerArea\)/);
});
