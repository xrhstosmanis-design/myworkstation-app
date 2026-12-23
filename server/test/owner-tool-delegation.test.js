import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ownerToolActions,ownerToolCapabilities,ownerToolRequest} from '../../shared/backoffice-owner-tools.mjs';
import {changeStaffCapability,staffCapabilities,staffProfiles,validStaffCapabilities} from '../../shared/backoffice-staff.mjs';
import {enforceBackofficeStaff} from '../src/services/backoffice-staff-access.js';

function fixture(){
  const state={grant:[],audit:[],modules:['CORE','INVENTORY','CASH_CONTROL','STORE_MODE','PRICE_CHECKER']};
  const db={company:{findUnique:async()=>({id:'a',active:true,licenseStatus:'ACTIVE',modules:state.modules.map(moduleKey=>({moduleKey,active:true}))})},
    $queryRawUnsafe:async()=>[{schema:'isolated',fence:null}],
    $executeRaw:async(strings,...values)=>{assert.match(strings.join('?'),/INSERT INTO "BackofficeStaffAudit"/);state.audit.push(values)},
    $queryRaw:async(strings,...values)=>{const sql=strings.join('?');
      if(sql.includes('FROM "BackofficeStaffAccount" a'))return [{userId:'staff',companyId:'a',mustChangePassword:false}];
      if(sql.includes('FROM "BackofficeStaffGrant" g'))return values[2]==='a1'&&state.grant.length?[{profile:'MANAGER',capabilities:state.grant}]:[];
      return []}};
  return {state,async admit(tool,method,path,{body={},query={},store='a1'}={}){
    const headers={'x-backoffice-store-id':store,...(tool===undefined?{}:{'x-backoffice-owner-tool':tool})};
    const req={user:{id:'staff',companyId:'a',sessionId:'s',sessionVersion:0,role:'EMPLOYEE',tokenType:'BACKOFFICE_USER',staffAccess:true},method,originalUrl:path,body,query,get:key=>headers[key]};
    await enforceBackofficeStaff(db,req,{setHeader(){}});return req;
  }};
}
const samples={
  'products.preparation':['POST','/api/management/preparation/products/p/recipe',{}],'payments.expense-document':['POST','/api/transactions/stores/a1/expense-documents/d/approve',{}],
  'payments.business-picture':['GET','/api/owner-payments/business-picture',{query:{storeId:'a1'}}],'payments.bank-file':['POST','/api/owner-payments/preview-bank',{body:{storeId:'a1'}}],
  'payments.card-bank':['POST','/api/commerce/card-bank/preview',{body:{storeId:'a1'}}],'price-checker.manage':['DELETE','/api/price-checker/stores/a1/devices/d',{}],
  'barcode-radio.manage':['PUT','/api/store-pos/stores/a1/online-radio/config',{}]};

test('each owner tool is its own choice, for its own requests and store only',async()=>{
  // The other tools are covered in owner-missing-rights.test.js.
  const f=fixture();for(const key of Object.keys(samples))assert.ok(ownerToolCapabilities.includes(key));
  assert.deepEqual(['products','payments','tools','chat','approvals','tables','video','inventory'].flatMap(group=>ownerToolActions(group).map(row=>row.key)).sort(),[...ownerToolCapabilities].sort());
  for(const [key,[method,path,input]] of Object.entries(samples)){
    f.state.grant=changeStaffCapability([],key,true);assert.equal(validStaffCapabilities(f.state.grant),true);
    for(const profile of Object.values(staffProfiles))assert.ok(!profile.capabilities.includes(key));
    const req=await f.admit(key,method,path,input);
    assert.equal(req.staffOwnerAction,key);assert.equal(req.user.role,'OWNER');assert.equal(req.user.staffAccess,true);assert.equal(req.user.storeId,'a1');
    await assert.rejects(f.admit(undefined,method,path,input),{code:'STAFF_ACCESS_DENIED'},key+' needs its tool header');
    for(const [other,[m,p,i]] of Object.entries(samples))if(other!==key){
      await assert.rejects(f.admit(key,m,p,i),{code:'STAFF_ACCESS_DENIED'});await assert.rejects(f.admit(other,m,p,i),{code:'STAFF_ACCESS_DENIED'});
    }
    const foreign=JSON.parse(JSON.stringify([path,input]).replaceAll('a1','a2'));
    if(foreign[0]!==path||JSON.stringify(foreign[1])!==JSON.stringify(input))await assert.rejects(f.admit(key,method,foreign[0],foreign[1]),{code:'STAFF_ACCESS_DENIED'});
    f.state.grant=staffCapabilities.filter(cap=>cap!==key);await assert.rejects(f.admit(key,method,path,input),{code:'STAFF_ACCESS_DENIED'});
  }
  f.state.grant=[...staffCapabilities];
  for(const [tool,method,path] of [['*','GET','/api/owner-payments/business-picture'],['','GET','/api/owner-payments/business-picture'],['payments.business-picture','GET','/api/owner-payments/business-picture'],['price-checker.manage','POST','/api/price-checker/kiosk/pair'],['barcode-radio.manage','POST','/api/store-pos/stores/a1/sales']])
    await assert.rejects(f.admit(tool,method,path),{code:'STAFF_ACCESS_DENIED'});
  f.state.modules=['CORE'];await assert.rejects(f.admit('price-checker.manage','GET','/api/price-checker/stores/a1/devices'),{code:'MODULE_DISABLED'});
});

test('tool changes are recorded before they run; reads and previews are not',async()=>{
  const f=fixture();f.state.grant=[...staffCapabilities];
  for(const key of ['payments.business-picture','payments.bank-file','payments.card-bank'])await f.admit(key,...samples[key]);
  assert.equal(f.state.audit.length,0);
  await f.admit('barcode-radio.manage','PUT','/api/store-pos/stores/a1/online-radio/config',{body:{enabled:true}});
  assert.equal(f.state.audit.length,1);assert.equal(f.state.audit[0][4],'OWNER_TOOL_CHANGE_REQUESTED');assert.deepEqual(JSON.parse(f.state.audit[0][5]).fields,['enabled']);
  assert.equal(ownerToolRequest('payments.card-bank','POST','/api/commerce/card-bank/preview','a1',{body:{}}),null);
});

test('native owner-only guards stay closed to staff without the admitted tool',async()=>{
  const read=name=>readFile(new URL('../src/routes/'+name,import.meta.url),'utf8');
  assert.match(await read('price-checker.js'),/user\?\.staffAccess && ownerAction !== 'price-checker\.manage'/);
  assert.match(await read('card-bank-reconciliation.js'),/staffAccess===true&&req\.staffOwnerAction!=="payments\.card-bank"/);
  assert.match(await read('store-pos-catalog.js'),/staffAccess===true&&req\.staffOwnerAction!=='barcode-radio\.manage'/);
});
