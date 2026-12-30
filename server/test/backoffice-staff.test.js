import {staffInventoryAction} from '../src/services/backoffice-staff-inventory-actions.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {staffProfiles,staffRequestCapability,changeStaffCapability,validStaffCapabilities} from '../../shared/backoffice-staff.mjs';
import {targetStocktakeForSavedProduct,shouldRefreshStocktakeAfterAttach} from '../../shared/inventory-stocktake-product-origin.mjs';
import {createStaffInput,updateStaffInput,staffLoginInput} from '../src/services/backoffice-staff-accounts.js';
import {enforceBackofficeStaff,staffAccount,liveStaff} from '../src/services/backoffice-staff-access.js';
const grant={storeId:'store-a',profile:'STOCKTAKER',capabilities:['inventory.read','inventory.count']};
const account={username:'counter.1',fullName:'Isolated Counter',password:'isolated-test-password',pin:'624918',grants:[grant]};
test('invoice read is an exact list/file admission, never sync, AI, draft approval or deletion',()=>{
  assert.equal(staffRequestCapability('GET','/api/commerce/documents/inbox/archive'),'invoices.read');
  assert.equal(staffRequestCapability('GET','/api/commerce/documents/inbox/invoice/file'),'invoices.read');
  assert.equal(staffRequestCapability('POST','/api/commerce/documents/mydata/sync'),'invoices.sync-mydata');
  assert.equal(staffRequestCapability('DELETE','/api/commerce/documents/inbox/invoice'),'invoices.delete-draft');
  for(const [method,path] of [['POST','/api/commerce/documents/inbox/invoice/original'],['PATCH','/api/commerce/documents/inbox/invoice'],['POST','/api/commerce/purchases/invoice/approve'],['POST','/api/commerce/ai-reader/jobs/job/confirm']])assert.equal(staffRequestCapability(method,path),null);
});
test('product view, creation and opening stock are independent explicit rights with dependency closure',()=>{
  const all=changeStaffCapability([],'products.opening-stock',true);
  assert.deepEqual(new Set(all),new Set(['products.read','products.create','products.opening-stock']));
  assert.equal(validStaffCapabilities(all),true);
  assert.deepEqual(changeStaffCapability(all,'products.create',false),['products.read']);
  assert.deepEqual(changeStaffCapability(all,'products.read',false),[]);
  assert.equal(validStaffCapabilities(['products.create']),false);
  assert.equal(validStaffCapabilities(['products.read','products.opening-stock']),false);
  for(const profile of ['MANAGER','STOCKTAKER','AUDITOR'])assert.equal(createStaffInput.safeParse({...account,grants:[{...grant,profile,capabilities:all}]}).success,true);
  assert.equal(staffRequestCapability('GET','/api/inventory-archive'),'products.read');
  assert.equal(staffRequestCapability('GET','/api/owner-products/new-card/options'),'products.create');
  assert.equal(staffRequestCapability('POST','/api/owner-products/new-card'),'products.create');
  assert.equal(validStaffCapabilities(['products.edit']),false);
  assert.deepEqual(new Set(changeStaffCapability([],'products.edit',true)),new Set(['products.read','products.edit']));
  for(const [method,path] of [['PATCH','/api/owner-products/p/card'],['POST','/api/owner-products/p/stock-adjustment'],['GET','/api/owner-products/catalog'],['GET','/api/owner-products/p/details'],['GET','/api/owner-products/p/composition'],['POST','/api/owner-products/p/set-items'],['DELETE','/api/owner-products/p/recipe-items/item']])assert.equal(staffRequestCapability(method,path),'products.edit');
  for(const [method,path,capability] of [['POST','/api/inventory-archive/import','products.import'],['POST','/api/inventory-archive/stock-transfer','products.stock-transfer'],['POST','/api/owner-products/merge/confirm','products.merge'],['PATCH','/api/owner-products/p/delivery','products.delivery']]){assert.equal(staffRequestCapability(method,path),capability);assert.ok(!all.includes(capability))}
});
test('owner chooses explicit rights independently of profile without role elevation or implicit finalization',()=>{
  assert.equal(createStaffInput.parse({...account,username:'Counter.1'}).username,'counter.1');
  assert.equal(createStaffInput.safeParse({...account,grants:[{...grant,capabilities:['cash.read']}]}).success,true);
  assert.equal(createStaffInput.safeParse({...account,grants:[{...grant,profile:'AUDITOR',capabilities:['inventory.read','inventory.count']}]}).success,true);
  assert.equal(createStaffInput.safeParse({...account,grants:[{...grant,profile:'MANAGER',capabilities:[]}]}).success,true);
  for(const body of [{...account,role:'OWNER'},{...account,grants:[{...grant,capabilities:['inventory.count']}]},{...account,grants:[{...grant,capabilities:['cash.read','cash.read']}]},{...account,grants:[{...grant,capabilities:['inventory.finalize']}]},{...account,grants:[grant,grant]},{...account,pin:'123'},{...account,password:'short'}])assert.equal(createStaffInput.safeParse(body).success,false);
  assert.equal(updateStaffInput.safeParse({expectedRevision:0,active:true,grants:[]}).success,false);
});
test('personal login requires exactly one credential and refuses scope/session injection',()=>{
  assert.equal(staffLoginInput.safeParse({username:'counter.1',pin:'624918'}).success,true);
  for(const body of [{username:'counter.1'},{username:'counter.1',pin:'624918',password:'anything'},{username:'counter.1',pin:'624918',companyId:'other'}])assert.equal(staffLoginInput.safeParse(body).success,false);
});
test('delegated request admission is an exact default-deny allowlist',()=>{
  assert.equal(staffRequestCapability('GET','/api/backoffice-staff/me'),'SESSION');
  assert.equal(staffRequestCapability('GET','/api/backoffice-staff/inventory/stores/s/stocktakes/st'),'inventory.read');
  assert.equal(staffRequestCapability('POST','/api/inventory-v2/stocktakes/st/count'),'inventory.count');
  for(const [method,path] of [['POST','/api/inventory-v2/stocktakes/st/products'],['GET','/api/inventory-v2/stocktakes/st'],['POST','/api/backoffice-staff/admin/accounts'],['GET','/api/platform/companies'],['POST','/api/transactions/stores/s'],['POST','/api/backoffice-staff/cash/stores/s'],['POST','/api/auth/owner-companies/select'],['GET','/api/backoffice-staff/me/'],['GET','/api/backoffice-staff/cash/stores/s/archive']])assert.equal(staffRequestCapability(method,path),null,path);
});
test('ordinary owner, operator and existing employee auth never queries new staff tables',async()=>{
  const db={$queryRaw:()=>assert.fail('unrelated identity queried new staff schema')};
  for(const user of [{role:'OWNER',tokenType:'BACKOFFICE_USER'},{role:'EMPLOYEE',tokenType:'BACKOFFICE_USER'},{role:'EMPLOYEE',tokenType:'STORE_OPERATOR'}])assert.equal(await enforceBackofficeStaff(db,{user},{}),true);
});
test('schema absence preserves old account discovery but never admits a signed staff identity',async()=>{
  let queries=0;const db={$queryRaw:async()=>{queries++;return [{relation:null}]}};
  assert.equal(await staffAccount(db,{id:'ordinary-user'}),null);assert.equal(queries,1);
  await assert.rejects(liveStaff({$queryRaw:async()=>[]},{id:'staff',role:'EMPLOYEE',tokenType:'BACKOFFICE_USER',staffAccess:true,sessionId:'session',companyId:'a',sessionVersion:0}),{code:'STAFF_SESSION_INVALID'});
});

test('PIN-first creation accepts four digits without weakening optional password or existing longer PINs',()=>{
  const {password,...pinOnly}=account;
  for(const pin of ['0483','624918','123456789012']){
    assert.equal(createStaffInput.safeParse({...pinOnly,pin}).success,true);
    assert.equal(staffLoginInput.safeParse({username:account.username,pin}).success,true);
    assert.equal(updateStaffInput.safeParse({expectedRevision:1,active:true,grants:[],pin}).success,true);
  }
  for(const pin of ['123','1234567890123','12a4',' 1234','１２３４'])assert.equal(createStaffInput.safeParse({...pinOnly,pin}).success,false);
  assert.equal(createStaffInput.safeParse({...pinOnly,password:'short'}).success,false);
  assert.equal(createStaffInput.safeParse({...pinOnly,password:''}).success,false);
  assert.equal(createStaffInput.safeParse({...pinOnly,password}).success,true);
});

test('inventory creation and finalization require explicit independent rights plus view, and never admit other writers',()=>{
  for(const cap of ['inventory.create','inventory.finalize']){
    assert.equal(validStaffCapabilities([cap]),false);
    assert.equal(validStaffCapabilities(['inventory.read',cap]),true);
    assert.deepEqual(new Set(changeStaffCapability([],cap,true)),new Set([cap,'inventory.read']));
    assert.deepEqual(changeStaffCapability([cap,'inventory.read'],'inventory.read',false),[]);
  }
  assert.equal(staffRequestCapability('POST','/api/inventory-v2/stocktakes'),'inventory.create');
  assert.equal(staffRequestCapability('POST','/api/inventory-v2/stocktakes/st/finalize'),'inventory.finalize');
  for(const [method,path] of [['POST','/api/inventory-v2/stocktakes/st/access-grants'],['POST','/api/inventory-v2/stocktakes/st/attach-barcode']])assert.equal(staffRequestCapability(method,path),null);
});

test('clear, selected zero and draft deletion are independent explicit store rights with no profile escalation',()=>{
  const actions=[['DELETE','/api/inventory-v2/stocktakes/st/count/line','inventory.clear'],['POST','/api/inventory-v2/stocktakes/st/count/bulk-zero','inventory.bulk-zero'],['DELETE','/api/inventory-v2/stocktakes/st','inventory.delete']];
  for(const [method,path,key] of actions){
    assert.equal(staffRequestCapability(method,path),key);
    assert.equal(validStaffCapabilities([key]),false);
    assert.equal(validStaffCapabilities(['inventory.read',key]),true);
    assert.deepEqual(new Set(changeStaffCapability([],key,true)),new Set([key,'inventory.read']));
    assert.equal(staffRequestCapability('PATCH',path),null);
    assert.equal(staffRequestCapability(method,path+'/unexpected'),null);
  }
});

test('destructive inventory payloads reject forged authority, duplicate lines and extra scope before a transaction',async()=>{
  let transactions=0;const db={$transaction:async()=>{transactions++;throw Error('must not reach database')}};
  const req={user:{staffAccess:true},staffGrant:{capability:'inventory.delete'},params:{stocktakeId:'take'},body:{clientEventId:'997eb29e-2c24-41f6-aaf6-dc5bff762e21',confirmed:true,storeId:'foreign'}};
  await assert.rejects(staffInventoryAction(db,req,'inventory.delete'),{name:'ZodError'});
  await assert.rejects(staffInventoryAction(db,{...req,user:{staffAccess:false}},'inventory.delete'),{status:403});
  await assert.rejects(staffInventoryAction(db,{...req,staffGrant:{capability:'inventory.count'}},'inventory.delete'),{status:403});
  const duplicate={lineId:'line',expectedVersion:0};
  await assert.rejects(staffInventoryAction(db,{...req,staffGrant:{capability:'inventory.bulk-zero'},body:{lines:[duplicate,duplicate],clientBatchId:req.body.clientEventId}},'inventory.bulk-zero'),{status:400});
  assert.equal(transactions,0);
  for(const profile of Object.values(staffProfiles))for(const key of ['inventory.clear','inventory.bulk-zero','inventory.delete'])assert.equal(profile.capabilities.includes(key),false);
});

test('staff new-product line admission is inventory.count for exact POST only',()=>{
  assert.equal(staffRequestCapability('POST','/api/inventory-v2/stocktakes/take-1/lines'),'inventory.count');
  for(const [method,path] of [['GET','/api/inventory-v2/stocktakes/take-1/lines'],['DELETE','/api/inventory-v2/stocktakes/take-1/lines'],['POST','/api/inventory-v2/stocktakes/take-1/line'],['POST','/api/inventory-v2/stocktakes/take-1/lines/other']])assert.equal(staffRequestCapability(method,path),null);
});

test('product creation after stocktake navigation does not attach to a different draft',()=>{
  const origin=Object.freeze({storeId:'store-a',stocktakeId:'draft-a',scope:'store-a:inventory',barcode:'123'});
  const target=(selectedStocktakeId,storeId='store-a',scope=origin.scope,savedStoreId='store-a')=>targetStocktakeForSavedProduct(origin,{storeId,scope,savedStoreId,selectedStocktakeId});
  assert.equal(target('draft-a'),'draft-a');
  assert.equal(target('draft-b'),null);
  assert.equal(target(null),null);
  assert.equal(target('draft-a','store-b'),null);
  assert.equal(target('draft-a','store-a','store-a:products'),null);
  assert.equal(target('draft-a','store-a',origin.scope,'store-b'),null);
  assert.equal(targetStocktakeForSavedProduct(null,{storeId:'store-a',scope:origin.scope,savedStoreId:'store-a',selectedStocktakeId:'draft-a'}),null);
  assert.equal(shouldRefreshStocktakeAfterAttach('draft-a','draft-b'),false);
  assert.equal(shouldRefreshStocktakeAfterAttach('draft-a','draft-a'),true);
});

test('posted invoice reopening and cancellation require separate explicit store rights',()=>{
  assert.equal(staffRequestCapability('GET','/api/purchase-orders/order/reopen-preview'),'invoices.reopen');
  assert.equal(staffRequestCapability('POST','/api/purchase-orders/order/reopen'),'invoices.reopen');
  assert.equal(staffRequestCapability('GET','/api/purchase-orders/order/reopen'),null);
  assert.equal(validStaffCapabilities(['invoices.reopen']),false);
  assert.equal(validStaffCapabilities(['invoices.read','invoices.reopen']),true);
});

test('invoice cancellation admits only the exact preview and submit routes and requires invoice viewing',()=>{
  const view='invoices.read';
  const cancel='invoices.cancel';
  assert.equal(staffRequestCapability('GET','/api/purchase-orders/order/cancel-preview'),cancel);
  assert.equal(staffRequestCapability('POST','/api/purchase-orders/order/cancel'),cancel);
  assert.equal(staffRequestCapability('GET','/api/purchase-orders/order/cancel'),null);
  assert.equal(staffRequestCapability('POST','/api/purchase-orders/order/restore-cancelled'),'invoices.reopen');
  assert.equal(staffRequestCapability('GET','/api/purchase-orders/order/restore-cancelled'),null);
  assert.equal(staffRequestCapability('POST','/api/purchase-orders/order/cancel-preview'),null);
  assert.equal(staffRequestCapability('POST','/api/purchase-orders/order/cancel/extra'),null);
  assert.equal(validStaffCapabilities([cancel]),false);
  assert.equal(validStaffCapabilities([view,cancel]),true);
  assert.deepEqual(new Set(changeStaffCapability([],cancel,true)),new Set([view,cancel]));
  assert.deepEqual(changeStaffCapability([view,cancel],view,false),[]);
  for(const profile of Object.values(staffProfiles))assert.equal(profile.capabilities.includes(cancel),false);
});

test('shift report viewing is an independent exact read grant',()=>{
  const capability='shifts.read';
  assert.equal(validStaffCapabilities([capability]),true);
  assert.deepEqual(changeStaffCapability([],capability,true),[capability]);
  for(const [key,profile] of Object.entries(staffProfiles))assert.equal(profile.capabilities.includes(capability),key==='PARTNER');
  for(const prefix of ['/api/cash-control','/api/cash']){
   const path=prefix+'/stores/store/reporting-overview';
   assert.equal(staffRequestCapability('GET',path),capability);
   assert.equal(staffRequestCapability('POST',path),null);
   assert.equal(staffRequestCapability('GET',path+'/extra'),null);
  }
});

test('invoice item creation has exact draft-line admission and never unlocks sibling OCR actions',()=>{
  const line='/api/commerce/purchase-orders/order/ocr-lines/line';
  const action=line+'/create-product';
  assert.equal(staffRequestCapability('POST',action),'invoices.edit');
  for(const [method,path] of [
    ['GET',action],['PATCH',action],['DELETE',action],['POST',action+'/'],
    ['POST',line+'/resolve-existing'],['GET',line+'/google-barcode-search'],
    ['POST','/api/commerce/purchase-orders/order/create-product'],
    ['POST','/api/purchase-orders/order/ocr-lines/line/create-product'],
    ['POST','/api/commerce/purchase-orders/order/ocr-lines/create-product']
  ])assert.equal(staffRequestCapability(method,path),null,`${method} ${path}`);
});

test('smart entry gives products.create only an exact local store barcode lookup',()=>{
  const path='/api/owner-products/new-card/stores/store-a/barcode/1234567890123';
  assert.equal(staffRequestCapability('GET',path),'products.create');
  assert.equal(staffRequestCapability('POST',path),null);
  for(const invalid of [path+'/',path+'/online',path.replace(/1234567890123$/,'12345'),path.replace(/1234567890123$/,'ABC123456')]){
    assert.equal(staffRequestCapability('GET',invalid),null);
  }
  assert.equal(staffRequestCapability('GET','/api/owner-products/smart-entry/barcode/1234567890123'),null);
});
