import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ownerProductActions,ownerProductCapabilities,ownerProductRequest} from '../../shared/backoffice-owner-products.mjs';
import {changeStaffCapability,staffCapabilities,staffProfiles,staffRequestCapability,validStaffCapabilities} from '../../shared/backoffice-staff.mjs';
import {enforceBackofficeStaff} from '../src/services/backoffice-staff-access.js';
import {readSupplierReturnSuppliers} from '../src/lib/supplier-return-suppliers.js';
import {requireOwnerProductAccess} from '../src/middleware/owner-product-access.js';

function fixture(){
  const state={grants:{a1:[],a2:[]},audit:[],auditFails:false};
  const db={company:{findUnique:async()=>({id:'a',active:true,licenseStatus:'ACTIVE',modules:['CORE','INVENTORY'].map(moduleKey=>({moduleKey,active:true}))})},
    $queryRawUnsafe:async()=>[{schema:'isolated',fence:null}],
    $executeRaw:async(strings,...values)=>{assert.match(strings.join('?'),/INSERT INTO "BackofficeStaffAudit"/);if(state.auditFails)throw Error('AUDIT');state.audit.push(values)},
    $queryRaw:async(strings,...values)=>{const sql=strings.join('?');
      if(sql.includes('FROM "BackofficeStaffAccount" a'))return [{userId:'staff',companyId:'a',mustChangePassword:false}];
      if(sql.includes('FROM "BackofficeStaffGrant" g'))return state.grants[values[2]]?.length?[{profile:'MANAGER',capabilities:state.grants[values[2]]}]:[];
      return []}};
  return {state,async admit(method,path,{body={},query={},store='a1'}={}){
    const req={user:{id:'staff',companyId:'a',sessionId:'s',sessionVersion:0,role:'EMPLOYEE',tokenType:'BACKOFFICE_USER',staffAccess:true},method,originalUrl:path,body,query,get:key=>key==='x-backoffice-store-id'?store:undefined};
    await enforceBackofficeStaff(db,req,{setHeader(){}});return req;
  }};
}
const p='/api/owner-products',a='/api/inventory-archive';
const samples=[
  ['products.wholesale-price','GET','/api/price-catalog/lookups',{}],['products.wholesale-price','GET','/api/price-catalog/wholesale',{}],['products.wholesale-price','POST','/api/price-catalog/wholesale',{}],
  ['products.history','GET',`${p}/x/price-history`,{query:{storeId:'a1'}}],['products.history','GET',`${p}/x/purchases`,{query:{storeId:'a1'}}],
  ['products.bulk-edit','PATCH',`${p}/bulk-card`,{body:{storeId:'a1'}}],['products.delivery','GET',`${p}/x/delivery`,{}],['products.delivery','PATCH',`${p}/x/delivery`,{}],
  ['products.merge','POST',`${p}/merge/preview`,{body:{storeId:'a1'}}],['products.merge','POST',`${p}/merge/confirm`,{body:{storeId:'a1'}}],
  ['products.import','POST',`${a}/import-preview`,{body:{storeId:'a1'}}],['products.import','POST',`${a}/import`,{body:{storeId:'a1'}}],
  ['products.stock-package','GET',`${p}/x/stock-package`,{query:{storeId:'a1'}}],['products.stock-package','POST',`${p}/x/stock-package`,{query:{storeId:'a1'}}],
  ['products.destroy','POST',`${p}/x/destruction`,{body:{storeId:'a1'}}],['products.supplier-return','GET',`${p}/supplier-return/suppliers`,{query:{storeId:'a1'}}],
  ['products.supplier-return','POST',`${p}/x/supplier-return`,{body:{storeId:'a1'}}],['products.stock-reset','POST',`${p}/bulk-stock-reset`,{body:{storeId:'a1',scope:'ALL'}}]];

test('each owner product action is its own store choice and opens nothing else',async()=>{
  const f=fixture();
  assert.deepEqual([...new Set([...samples.map(row=>row[0]),'products.stock-transfer'])].sort(),[...ownerProductCapabilities].sort());
  for(const {key} of ownerProductActions){
    assert.ok(staffCapabilities.includes(key));const closed=changeStaffCapability([],key,true);assert.ok(closed.includes('products.read'));assert.equal(validStaffCapabilities(closed),true);
    for(const profile of Object.values(staffProfiles))assert.ok(!profile.capabilities.includes(key));
  }
  for(const [key,method,path,input] of samples){
    assert.equal(staffRequestCapability(method,path,input.body||{},input.query||{}),key);
    f.state.grants={a1:changeStaffCapability([],key,true),a2:changeStaffCapability([],key,true)};
    const req=await f.admit(method,path,input);
    assert.equal(req.user.role,'OWNER');assert.equal(req.user.staffAccess,true);assert.equal(req.user.storeId,'a1');assert.equal(req.staffOwnerAction,key);
    let passed=false;requireOwnerProductAccess(Object.assign(req,{path:path.slice(p.length)}),{status(){throw Error('denied')}},()=>{passed=true});assert.equal(passed,true);
    if(input.body?.storeId||input.query?.storeId){
      const other=JSON.parse(JSON.stringify(input).replaceAll('"a1"','"a2"'));await assert.rejects(f.admit(method,path,other),{code:'STAFF_ACCESS_DENIED'});
      await assert.rejects(f.admit(method,path,{}),{code:'STAFF_ACCESS_DENIED'});
    }
    f.state.grants.a1=[...staffCapabilities].filter(cap=>cap!==key);await assert.rejects(f.admit(method,path,input),{code:'STAFF_ACCESS_DENIED'});
  }
  assert.equal(ownerProductRequest('POST',`${p}/x/merge`),null);assert.equal(ownerProductRequest('DELETE',`${p}/bulk-card`),null);
});

test('ordinary product rights never receive the owner role',async()=>{
  const f=fixture();f.state.grants.a1=['products.read','products.edit'];
  const req=await f.admit('GET',`${p}/catalog`,{query:{productId:'x'}});assert.equal(req.user.role,'EMPLOYEE');assert.equal(req.staffOwnerAction,undefined);
});

test('a stock transfer needs the same right in both stores',async()=>{
  const f=fixture(),key='products.stock-transfer',path=`${a}/stock-transfer`,body={sourceStoreId:'a1',destinationStoreId:'a2'},grant=changeStaffCapability([],key,true);
  f.state.grants={a1:grant,a2:grant};assert.equal((await f.admit('POST',path,{body})).staffOwnerAction,key);
  f.state.grants.a2=['products.read'];await assert.rejects(f.admit('POST',path,{body}),{code:'STAFF_ACCESS_DENIED'});
  f.state.grants.a2=grant;
  for(const wrong of [{},{sourceStoreId:'a2',destinationStoreId:'a1'},{sourceStoreId:'a1',destinationStoreId:'a1'},{sourceStoreId:'a1'},{sourceStoreId:'a1',destinationStoreId:'foreign'}])await assert.rejects(f.admit('POST',path,{body:wrong}),{code:'STAFF_ACCESS_DENIED'});
});

test('writes are recorded once before they run; previews and reads are not',async()=>{
  const f=fixture();f.state.grants.a1=changeStaffCapability(changeStaffCapability([],'products.merge',true),'products.destroy',true);
  await f.admit('POST',`${p}/merge/preview`,{body:{storeId:'a1'}});assert.equal(f.state.audit.length,0);
  await f.admit('POST',`${p}/x/destruction`,{body:{storeId:'a1',quantity:2}});assert.equal(f.state.audit.length,1);
  const [,company,actor,,event,detail]=f.state.audit[0];assert.deepEqual([company,actor,event],['a','staff','OWNER_PRODUCT_CHANGE_REQUESTED']);
  assert.deepEqual(JSON.parse(detail),{capability:'products.destroy',storeId:'a1',method:'POST',path:`${p}/x/destruction`,fields:['storeId','quantity']});
  f.state.auditFails=true;await assert.rejects(f.admit('POST',`${p}/x/destruction`,{body:{storeId:'a1'}}),/AUDIT/);
});

test('native owner-only guards open only for their own admitted action, and the return form reads supplier names only',async()=>{
  const read=name=>readFile(new URL('../src/routes/'+name,import.meta.url),'utf8');
  const actions=await read('owner-product-actions.js');
  assert.match(actions,/req\.user\.staffAccess===true&&req\.staffOwnerAction!=='products\.stock-reset'/);
  assert.match(actions,/"\/supplier-return\/suppliers"[\s\S]{0,140}readSupplierReturnSuppliers\(prisma,companyId\(req\)\)/);
  let sql,values;await readSupplierReturnSuppliers({$queryRaw:async(strings,...args)=>{sql=strings.join('?');values=args;return []}},'a');
  assert.match(sql,/SELECT "id","name" FROM "Supplier" WHERE "companyId"=\? AND "active"=true/);assert.deepEqual(values,['a']);
  assert.match(await read('owner-product-compositions.js'),/req\.user\?\.staffAccess&&req\.staffOwnerAction!=='products\.stock-package'/);
  assert.match(await read('inventory-archive.js'),/staffOwnerAction==='products\.stock-transfer'&&capability===req\.staffOwnerAction&&req\.method==='POST'&&req\.path==='\/stock-transfer'/);
});
