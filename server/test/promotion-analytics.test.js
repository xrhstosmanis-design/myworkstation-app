import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createPromotionAnalyticsRouter} from '../src/routes/promotion-analytics.js';
import {promotionAnalyticsFilters,readPromotionAnalytics} from '../src/services/promotion-analytics.js';

const day = {from:'2026-03-29',to:'2026-03-29'};
const store = {id:'store',companyId:'tenant',name:'Εργαστήριο'};

test('promotion analytics accepts bounded Athens calendar dates and known export formats',()=>{
  const {start,end} = promotionAnalyticsFilters(day);
  assert.equal(start.toISOString(),'2026-03-28T22:00:00.000Z');
  assert.equal(end.toISOString(),'2026-03-29T21:00:00.000Z');
  assert.throws(()=>promotionAnalyticsFilters({...day,to:'2026-02-31'}),{status:400});
  assert.throws(()=>promotionAnalyticsFilters({from:'2024-01-01',to:'2025-01-01'}),{status:400});
  assert.throws(()=>promotionAnalyticsFilters({...day,format:['xlsx']}),{status:400});
});

test('promotion analytics never returns a truncated aggregate and normalizes decimal quantities',async()=>{
  const fixture = {promotionId:'offer',productId:'item',productName:'Item',promotionType:'GIFT',
    supplierId:null,supplierName:null,supplierStatus:'AMBIGUOUS',salesCount:1,
    soldQuantity:'1.2500',salesAmount:'3.2000',discountAmount:'0.1500',returnedQuantity:'0.2500',returnedAmount:'0.2000'};
  const filters = promotionAnalyticsFilters(day);
  const report = await readPromotionAnalytics({$queryRaw:async()=>[fixture]},store,filters);
  assert.equal(report.items[0].supplierStatus,'AMBIGUOUS');
  assert.equal(report.items[0].soldQuantity,1.25);
  assert.equal(report.totals.returnedAmount,0.2);
  assert.equal(report.items[0].supplierId,null);
  await assert.rejects(readPromotionAnalytics({$queryRaw:async()=>Array(1001).fill(fixture)},store,filters),{status:422});
});

test('promotion analytics HTTP denies operators, delegated access, disabled modules and foreign scope before reading or exporting',async()=>{
  const app = express();
  let active = true;
  let user;
  let reads = 0;
  let exports = 0;
  let revoked = false;
  let staffGrant;
  const report = {companyId:store.companyId,storeId:store.id,items:[]};
  app.use((req,_res,next)=>{req.user=user;req.staffGrant=staffGrant;next()});
  app.use(createPromotionAnalyticsRouter({
    db:{store:{findFirst:async ({where})=>{
      assert.deepEqual(where,{id:store.id,companyId:store.companyId,active:true});
      return store;
    }}},
    moduleAccess:key=>{
      assert.equal(key,'OFFERS_ADVANCED');
      return (req,res,next)=>{
        if (!active) return res.sendStatus(403);
        req.targetStore = store;
        next();
      };
    },
    readReport:async (_db,target,filters)=>{
      assert.equal(target,store);
      assert.equal(filters.from,day.from);
      reads++;
      return report;
    },
    verifyStaff:async (_db,req,storeId,capability)=>{
      if (!req.user.staffAccess) return;
      assert.equal(storeId,store.id);
      assert.equal(capability,'promotions.advanced.read');
      if (revoked) throw Object.assign(new Error('Revoked'),{status:403});
    },
    exportReport:async (value,format)=>{
      assert.equal(value,report);
      assert.equal(format,'xlsx');
      exports++;
      return {filename:'report.xlsx'};
    }
  }));
  app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:error.message}));
  const server = app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base = `http://127.0.0.1:${server.address().port}/stores/`;
  const call = (id=store.id,extra='')=>fetch(`${base}${id}?from=${day.from}&to=${day.to}${extra}`);
  try{
    user = {role:'OWNER',companyId:'tenant'};
    assert.equal((await call()).status,200);
    user = {role:'SUPER_ADMIN',companyId:'tenant'};
    assert.equal((await call()).status,200);
    user = {role:'MANAGER',companyId:'tenant'};
    assert.equal((await call()).status,403);
    user = {role:'MANAGER',companyId:'tenant',storeId:store.id,staffAccess:true};
    staffGrant = {capability:'promotions.read'};
    assert.equal((await call()).status,403);
    staffGrant = {capability:'promotions.advanced.read'};
    const exportResponse = await call('store','&format=xlsx');
    assert.equal(exportResponse.status,200);
    assert.deepEqual(await exportResponse.json(),{filename:'report.xlsx'});
    assert.match(exportResponse.headers.get('cache-control'),/no-store/);
    assert.equal((await call('store','&format=csv')).status,400);
    assert.equal((await call('other')).status,403);
    revoked = true;
    assert.equal((await call()).status,403);
    revoked = false;
    staffGrant = undefined;
    user = {role:'OWNER',companyId:'other'};
    assert.equal((await call()).status,404);
    user = {role:'OWNER',companyId:'tenant',isSuperAdmin:true,supportContext:{companyId:'tenant',storeId:'other'}};
    assert.equal((await call()).status,404);
    user = {role:'MANAGER',companyId:'tenant',staffAccess:true};
    assert.equal((await call()).status,403);
    user = {role:'MANAGER',companyId:'tenant',tokenType:'STORE_OPERATOR'};
    assert.equal((await call()).status,403);
    user = {role:'OWNER',companyId:'tenant'};
    active = false;
    assert.equal((await call('store','&format=xlsx')).status,403);
    assert.equal(reads,4);
    assert.equal(exports,1);
  }finally{
    await new Promise(resolve=>server.close(resolve));
  }
});
