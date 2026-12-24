import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import express from 'express';
import {registerPosTableServiceStatusRoute} from '../src/routes/pos-table-service-status.js';
import {rejectedRouteShape,createRejectedRequestMonitor} from '../src/rejected-request-monitor.js';

test('route shape keeps words and hides identifiers and query text',()=>{
 assert.equal(rejectedRouteShape('/api/store-pos/stores/cmw0pwyvo000uokg2jrjm1p0c/table-service?token=secret'),'/api/store-pos/stores/:id/table-service');
 assert.equal(rejectedRouteShape('/api/cloud/v1/device/video/heartbeat'),'/api/cloud/v1/device/video/heartbeat');
 assert.equal(rejectedRouteShape('/api/x/user@example.com/'+'a'.repeat(60)),'/api/x/:id/:id');
 assert.equal(rejectedRouteShape('/index.html'),null);
});

test('rejected answers are counted per minute and successes stay silent',()=>{
 let clock=0;const emitted=[],monitor=createRejectedRequestMonitor({now:()=>clock,emit:r=>emitted.push(r)});
 const hit=(status,url)=>{const res=Object.assign(new EventEmitter(),{statusCode:status});let passed=false;monitor({method:'POST',originalUrl:url},res,()=>{passed=true});assert.equal(passed,true);res.emit('finish')};
 for(let i=0;i<3;i++)hit(409,'/api/cloud/v1/device/video/heartbeat');
 hit(200,'/api/health');hit(403,'/api/store-pos/stores/s1/holds');
 clock=60_000;hit(200,'/api/health');
 assert.equal(emitted.length,1);assert.equal(emitted[0].total,4);
 assert.deepEqual(emitted[0].top.map(r=>[r.status,r.route,r.count]),[[409,'/api/cloud/v1/device/video/heartbeat',3],[403,'/api/store-pos/stores/:id/holds',1]]);
 clock=120_000;hit(200,'/api/health');assert.equal(emitted.length,1);
});

test('a failing log writer never affects the response',()=>{
 let clock=0;const monitor=createRejectedRequestMonitor({now:()=>clock,emit:()=>{throw Error('log')}}),res=()=>Object.assign(new EventEmitter(),{statusCode:409});
 const a=res();monitor({method:'GET',url:'/api/a'},a,()=>{});a.emit('finish');clock=60_000;
 const b=res();monitor({method:'GET',url:'/api/a'},b,()=>{});assert.doesNotThrow(()=>b.emit('finish'));
});

test('table availability answers 200 for stores with and without tables and refuses another store',async t=>{
 let enabled=true,module={id:'m'},missingTable=false;
 const db={companyModule:{findFirst:async({where})=>{assert.deepEqual(where,{companyId:'c',moduleKey:'TABLE_SERVICE',active:true});return module}},$queryRaw:async(_sql,companyId,storeId)=>{assert.deepEqual([companyId,storeId],['c','s']);if(missingTable)throw Error('relation does not exist');return enabled===null?[]:[{enabled}]}};
 const app=express(),router=express.Router();
 router.use('/stores/:storeId',(req,_res,next)=>{req.user={companyId:'c'};req.storeOperatorStore={id:'s',companyId:'c'};next()});
 registerPosTableServiceStatusRoute(router,db);app.use(router);
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const get=async id=>{const r=await fetch(`http://127.0.0.1:${server.address().port}/stores/${id}/table-service-status`);return [r.status,r.ok?await r.json():null]};
 assert.deepEqual(await get('s'),[200,{storeId:'s',enabled:true}]);
 enabled=false;assert.deepEqual(await get('s'),[200,{storeId:'s',enabled:false}]);
 enabled=null;assert.deepEqual(await get('s'),[200,{storeId:'s',enabled:false}]);
 enabled=true;missingTable=true;assert.deepEqual(await get('s'),[200,{storeId:'s',enabled:false}]);
 missingTable=false;module=null;assert.deepEqual(await get('s'),[200,{storeId:'s',enabled:false}]);
 assert.equal((await get('other'))[0],403);
});
