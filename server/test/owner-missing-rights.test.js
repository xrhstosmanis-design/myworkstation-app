import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ownerAreaAllows,ownerAreaRole,isOwnerArea} from '../../shared/backoffice-owner-areas.mjs';
import {ownerToolCapabilities,ownerToolRequest} from '../../shared/backoffice-owner-tools.mjs';
import {changeStaffCapability,staffCapabilities,staffProfiles} from '../../shared/backoffice-staff.mjs';
import {enforceBackofficeStaff} from '../src/services/backoffice-staff-access.js';
import {authenticateWholesaleSellerManager} from '../src/lib/wholesale-seller-auth.js';

const store='/stores/a1';
const samples={
  'chat.participate':['POST',`/api/store-chat${store}/messages`],'approvals.decide':['POST','/api/transactions/supplier-settlements/x1/review'],
  'table-service.manage':['PATCH',`/api/store-pos${store}/tables/t1`],'video.manage':['PUT',`/api/video-admin${store}/cameras`],
  'connector.manage':['POST',`/api/cloud/v1${store}/pairing-code`],'eas.manage':['POST',`/api/eas${store}/alarms/e1/resolve`],
  'inventory.import':['POST','/api/inventory-v2/stocktakes/x1/import-counts'],'inventory.free':['POST','/api/inventory-v2/stocktakes/x1/free']};
function fixture(){
  const state={caps:[],owned:true,audit:[]};
  const modules=['CORE','INVENTORY','CASH_CONTROL','WHOLESALE_B2B','STORE_MODE','STORE_CHAT','TABLE_SERVICE','VIDEO_EVENTS','CONNECTOR_RBS','ADVANCED_ONLINE_PRODUCT_SEARCH'];
  const db={company:{findUnique:async()=>({id:'a',active:true,licenseStatus:'ACTIVE',modules:modules.map(moduleKey=>({moduleKey,active:true}))})},
    $queryRawUnsafe:async()=>[{schema:'isolated',fence:null}],$executeRaw:async(_s,...values)=>{state.audit.push(values)},
    $queryRaw:async(strings,...values)=>{const sql=strings.join('?');
      if(sql.includes('FROM "BackofficeStaffAccount" a'))return [{userId:'staff',companyId:'a',mustChangePassword:false}];
      if(sql.includes('FROM "BackofficeStaffGrant" g'))return values[2]==='a1'?[{profile:'PARTNER',capabilities:state.caps}]:[];
      if(/FROM "(?:SupplierPaymentSettlement|BankLedgerEntry|Stocktake)"/.test(sql)){assert.deepEqual(values.slice(1),['a','a1']);return state.owned?[{id:values[0]}]:[]}
      return []}};
  const admit=async(headers,method,path,at='a1')=>{const all={'x-backoffice-store-id':at,...headers},req={method,originalUrl:path,query:{},body:{},user:{id:'staff',companyId:'a',sessionId:'session',sessionVersion:0,role:'EMPLOYEE',tokenType:'BACKOFFICE_USER',staffAccess:true},get:key=>all[key]};await enforceBackofficeStaff(db,req,{setHeader(){}});return req};
  return {state,tool:(key,...rest)=>admit({'x-backoffice-owner-tool':key},...rest),area:(key,...rest)=>admit({'x-backoffice-owner-area':key},...rest)};
}
const denied={code:'STAFF_ACCESS_DENIED'};
test('each missing store action is its own choice, for any role and only in the chosen store',async()=>{
  for(const [key,[method,path]] of Object.entries(samples)){
    assert.ok(ownerToolCapabilities.includes(key)&&staffCapabilities.includes(key));
    for(const {capabilities} of Object.values(staffProfiles))assert.ok(!capabilities.includes(key));
    const f=fixture();await assert.rejects(f.tool(key,method,path),denied);
    f.state.caps=changeStaffCapability([],key,true);
    const req=await f.tool(key,method,path);
    assert.equal(req.user.role,'OWNER');assert.equal(req.user.staffAccess,true);assert.equal(req.user.storeId,'a1');assert.equal(req.staffOwnerAction,key);assert.equal(f.state.audit.length,1);
    await assert.rejects(f.tool(key,method,path,'a2'),denied);
    for(const [other,[m,p]] of Object.entries(samples))if(other!==key)await assert.rejects(f.tool(key,m,p),denied,`${key} must not open ${p}`);
    if(path.includes('/x1/')){f.state.owned=false;await assert.rejects(f.tool(key,method,path),{code:'STAFF_OBJECT_NOT_FOUND'});assert.equal(f.state.audit.length,1)}
  }
});
test('company screens for parameters, dispatch, internet and sellers admit only their own requests',async()=>{
  for(const [key,method,path,role] of [['owner-area.parameters','PATCH','/api/management/parameters/pos','MANAGER'],['owner-area.dispatch-notes','POST','/api/logistics/dispatch-notes/n1/finalize-local','MANAGER'],
    ['owner-area.internet-search','POST','/api/commerce/internet-product-search/price-proposals/p1/decision','OWNER'],['owner-area.wholesale-sellers','PUT','/api/wholesale/seller-admin/users/u1/membership','MANAGER']]){
    assert.ok(isOwnerArea(key));assert.equal(ownerAreaRole(key),role);
    const f=fixture();await assert.rejects(f.area(key,method,path),denied);f.state.caps=[key];
    const req=await f.area(key,method,path);assert.equal(req.user.role,role);assert.equal(req.user.staffArea,key);
  }
  for(const path of ['/api/management/parameters/unknown','/api/logistics/store-pos/suppliers','/api/platform/internet-product-search/price-proposals','/api/commerce/internet-product-search/create-product','/api/backoffice-staff/admin/accounts'])
    for(const key of ['owner-area.parameters','owner-area.dispatch-notes','owner-area.internet-search','owner-area.wholesale-sellers'])for(const method of ['GET','POST','PATCH','PUT'])assert.equal(ownerAreaAllows(key,method,path),false,path);
});
test('object routes hand the object to auth instead of treating it as a store',()=>{
  assert.deepEqual(ownerToolRequest('approvals.decide','POST','/api/transactions/bank-ledger/b1/attachment','a1'),{capability:'approvals.decide',storeField:null,write:true,object:{type:'BankLedgerEntry',id:'b1'}});
  assert.equal(ownerToolRequest('video.manage','PUT','/api/video-admin/stores/a2/cameras','a1'),null);
  assert.equal(ownerToolRequest('chat.participate','POST',`/api/store-chat${store}/messages/m1/forward`,'a1'),null);
  assert.equal(ownerToolRequest('chat.participate','PUT',`/api/store-chat${store}/access-moderation`,'a1'),null);
});
test('seller administration accepts an operator only inside the granted screen',async()=>{
  const row={id:'staff',userCompanyId:'a',role:'EMPLOYEE',sessionVersion:0,sessionId:'s',expiresAt:new Date(Date.now()+60000)};
  const db={$queryRaw:async(sql)=>Array.isArray(sql)&&sql.join('').includes('clock_timestamp')?[{now:new Date()}]:[row]};
  const user={id:'staff',companyId:'a',sessionId:'s',sessionVersion:0,tokenType:'BACKOFFICE_USER',staffAccess:true,role:'MANAGER'};
  await assert.rejects(authenticateWholesaleSellerManager(db,user));
  await assert.rejects(authenticateWholesaleSellerManager(db,{...user,staffArea:'owner-area.wholesale-customers'}));
  assert.equal(await authenticateWholesaleSellerManager(db,{...user,staffArea:'owner-area.wholesale-sellers'}),true);
});
test('native guards keep the read-only rights read-only',async()=>{
  const read=name=>readFile(new URL('../src/routes/'+name,import.meta.url),'utf8');
  assert.match(await read('store-chat.js'),/const readsOnly=req=>req\.user\?\.staffAccess===true&&req\.staffOwnerAction!=="chat\.participate"/);
  assert.match(await read('store-table-orders.js'),/const manages=req=>req\.staffOwnerAction==='table-service\.manage'/);
  assert.match(await read('backoffice-video-admin.js'),/req\.user\?\.staffAccess===true&&req\.staffOwnerAction!=='video\.manage'/);
});
