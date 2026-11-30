import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {z} from 'zod';
import {inventoryStocktakeScopeAllowed,inventoryStoreScopeAllowed} from '../src/lib/inventory-stocktake-scope.js';
import {finalizeInventoryStocktake} from '../src/lib/inventory-stocktake-finalize.js';
import {lockDraftInventoryStocktake} from '../src/lib/inventory-stocktake-draft.js';
import {createValuationDeliveryHandler} from '../src/services/inventory-valuation-delivery.js';
import {createInventoryReconciliationHandler,createInventoryReviewHandler} from '../src/services/inventory-reconciliation-handler.js';

test('stocktake authorization retains central company scope and strict existing store/counter bindings',()=>{
  const st={id:'take',companyId:'company',storeId:'store'};
  assert.equal(inventoryStocktakeScopeAllowed({companyId:'company',role:'OWNER'},st),true);
  assert.equal(inventoryStocktakeScopeAllowed({companyId:'foreign'},st),false);
  assert.equal(inventoryStocktakeScopeAllowed({companyId:'company',storeId:'store'},st),true);
  assert.equal(inventoryStocktakeScopeAllowed({companyId:'company',storeId:'control'},st),false);
  for(const user of [{tokenType:'INVENTORY_COUNTER'},{tokenType:'INVENTORY_COUNTER',stocktakeId:'take'},{tokenType:'INVENTORY_COUNTER',stocktakeId:'other',storeId:'store'}])assert.equal(inventoryStocktakeScopeAllowed({companyId:'company',...user},st),false);
  assert.equal(inventoryStocktakeScopeAllowed({companyId:'company',tokenType:'INVENTORY_COUNTER',stocktakeId:'take',storeId:'store'},st),true);
  assert.equal(inventoryStoreScopeAllowed({storeId:'store'},'control'),false);assert.equal(inventoryStoreScopeAllowed({},'store'),true);assert.equal(inventoryStoreScopeAllowed({},''),false);
});
test('actual store-bound Inventory2.0 handlers reject foreign store before reads/writes beyond access lookup',async()=>{
  const handlers=new Map(),Router=()=>Object.fromEntries(['get','post','delete','patch'].map(method=>[method,(path,...hs)=>handlers.set(method+path,hs)]));
  let queries=0,writes=0,transactions=0;
  const prisma={$queryRaw:async()=>{queries++;return [{id:'take',companyId:'company',storeId:'store',status:'DRAFT'}]},$executeRaw:async()=>{writes++;return 1},$transaction:async()=>{transactions++;throw Error('foreign transaction must not start')},store:{findFirst:async()=>{throw Error('foreign store lookup must not run')}}};
  for(const file of ['inventory-v2.js','inventory-v2-import.js','inventory-v2-audit.js']){
    const source=fs.readFileSync(new URL('../src/routes/'+file,import.meta.url),'utf8').replace(/^import[\s\S]*?;\n/gm,'').replace(/^export .*;\n/gm,'');
    new Function('Router','z','crypto','prisma','jwt','assertCustomerDemoRuntimeClosed','finalizeInventoryStocktake','lockDraftInventoryStocktake','inventoryStocktakeScopeAllowed','inventoryStoreScopeAllowed','createInventoryReconciliationHandler','createInventoryReviewHandler','createValuationDeliveryHandler','requireStaffGrant',source)(Router,z,crypto,prisma,{},()=>{},finalizeInventoryStocktake,lockDraftInventoryStocktake,inventoryStocktakeScopeAllowed,inventoryStoreScopeAllowed,createInventoryReconciliationHandler,createInventoryReviewHandler,createValuationDeliveryHandler,()=>assert.fail('fixed legacy scope cannot request staff grants'));
  }
  const paths=['get/stocktakes/:stocktakeId','get/stocktakes/:stocktakeId/product-search','delete/stocktakes/:stocktakeId','post/stocktakes/:stocktakeId/count','post/stocktakes/:stocktakeId/count/bulk-zero','delete/stocktakes/:stocktakeId/count/:lineId','post/stocktakes/:stocktakeId/lines','post/stocktakes/:stocktakeId/attach-barcode','post/stocktakes/:stocktakeId/finalize','post/stocktakes/:stocktakeId/free','post/stocktakes/:stocktakeId/import-counts','get/stocktakes/:stocktakeId/audit','get/stocktakes/:stocktakeId/audit.csv','get/stocktakes/:stocktakeId/investigation','get/stocktakes/:stocktakeId/reconciliation','post/stocktakes/:stocktakeId/reconciliation/reviews'];
  for(const path of paths){let status=200,error;const before=queries;const req={user:{companyId:'company',storeId:'control',role:'OWNER',sessionId:'scope-session'},params:{stocktakeId:'take',lineId:'line'},query:{},body:{}};const res={status(value){status=value;return this},json(){return this}};for(const fn of handlers.get(path)){let proceed=false;await fn(req,res,e=>{if(e)error=e;else proceed=true});if(error||!proceed)break}assert.equal(error,undefined,path);assert.equal(status,404,path);assert.equal(queries-before,1,path)}
  for(const [path,body] of [['post/zones',{storeId:'store',code:'TEST',name:'Virtual'}],['post/stocktakes',{storeId:'store',name:'Virtual'}]]){let status,error;const req={user:{companyId:'company',storeId:'control',role:'OWNER'},body};const res={status(value){status=value;return this},json(){return this}};for(const fn of handlers.get(path)){let proceed=false;await fn(req,res,e=>{if(e)error=e;else proceed=true});if(error||!proceed)break}assert.equal(error,undefined);assert.equal(status,404)}
  for (const suffix of ['', '/history']) {
    const path = 'post/stocktakes/valuation-report' + suffix;
    const user = {id:'owner', companyId:'company', storeId:'control', role:'OWNER'};
    const body = {storeId:'store', stocktakeIds:['take']};
    const res = {set(){}, json(){assert.fail('A foreign report must not render');}};
    await assert.rejects(handlers.get(path)[0]({user, body}, res, error => {throw error;}), {status:403});
  }
  assert.equal(writes,0);assert.equal(transactions,0);
});
test('actual initial audit preserves shortage and surplus while unknown cost stays unvalued',async()=>{
  const handlers=new Map(),Router=()=>({get:(path,...hs)=>handlers.set('get'+path,hs),post:(path,...hs)=>handlers.set('post'+path,hs)});
  const lines=[{id:'unknown',sku:'U',name:'Χωρίς κόστος',expectedQuantity:5,countedQuantity:4,unitCost:0,salePrice:3},{id:'known',sku:'K',name:'Με κόστος',expectedQuantity:8,countedQuantity:10,unitCost:2,salePrice:4}];
  const prisma={$queryRaw:async(strings)=>{const sql=strings.join('?');if(sql.includes('SELECT st.*'))return[{id:'take',companyId:'company',storeId:'store',status:'FINALIZED'}];if(sql.includes('FROM "StocktakeLine"'))return lines;return[];},$executeRaw:async()=>{throw Error('audit must not write')}};
  const source=fs.readFileSync(new URL('../src/routes/inventory-v2-audit.js',import.meta.url),'utf8').replace(/^import[\s\S]*?;\n/gm,'').replace(/^export .*;\n/gm,'');
  new Function('Router','prisma','z','inventoryStocktakeScopeAllowed','createInventoryReconciliationHandler','createInventoryReviewHandler','createValuationDeliveryHandler',source)(Router,prisma,z,inventoryStocktakeScopeAllowed,createInventoryReconciliationHandler,createInventoryReviewHandler,createValuationDeliveryHandler);
  let result,error;const req={user:{id:'owner',companyId:'company',storeId:'store',role:'OWNER'},params:{stocktakeId:'take'}},res={json(x){result=x;return this},status(){throw Error('unexpected access denial')}};
  await handlers.get('get/stocktakes/:stocktakeId/audit')[0](req,res,e=>{error=e});assert.equal(error,undefined);
  assert.equal(result.lines[0].unitCost,null);assert.equal(result.lines[0].differenceValue,null);assert.equal(result.summary.shortageQuantity,1);assert.equal(result.summary.shortageCostValue,null);assert.equal(result.summary.surplusQuantity,2);assert.equal(result.summary.surplusCostValue,4);assert.equal(result.summary.totalDifferenceValue,null);assert.equal(result.summary.totalCostValue,null);assert.equal(result.summary.missingCostItems,1);
});
