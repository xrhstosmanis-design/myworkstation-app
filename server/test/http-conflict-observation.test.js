import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter,once} from 'node:events';
import express from 'express';
import {createRequestLatencyMonitor} from '../src/request-latency-monitor.js';

function setup(emit) {
  let time=0;
  const records=[];
  const monitor=createRequestLatencyMonitor({wallNow:()=>time,now:()=>time,windowMs:60000,
    emit:()=>{},emitErrors:emit??(r=>records.push(r))});
  const send=(url,status,method='POST')=>{
    const res=new EventEmitter();
    res.statusCode=status;
    let calls=0;
    monitor({originalUrl:url,method},res,()=>calls++);
    assert.equal(calls,1);
    res.emit('finish');res.emit('finish');
  };
  return {monitor,records,send,tick:()=>{time+=60000}};
}

test('count conflicts and server errors only, bounded by fixed groups across windows',()=>{
  const {send,tick,records}=setup();
  for(let i=0;i<1000;i++)send('/api/unknown/private-'+i+'?token=hidden',409);
  send('/api/store-pos/stores/private/checkout',409);
  send('/api/store-pos/stores/private/checkout',503);
  send('/api/store-pos/stores/private/checkout',403);
  send('/api/cloud/v1/device/video/commands/private/chunks',409);
  send('/api/cloud/v1/device/video/heartbeat',409);
  send('/api/remote-agent/private/frame',502);
  send('/api/not-video?url=/api/video-admin',401);
  send('/api/ftext/v1/device/work-poll',200);
  assert.equal(records.length,0);
  tick();send('/api/store-pos/stores/private/checkout',409);
  assert.equal(records.length,5);
  const groups=Object.fromEntries(records.map(x=>[x.route,[x.status409,x.status5xx]]));
  assert.deepEqual(groups,{other_api:[1000,0],pos_checkout:[1,1],video_chunks:[1,0],video_heartbeat:[1,0],remote_agent:[0,1]});
  assert.doesNotMatch(JSON.stringify(records),/private|hidden|token|\/api\//);
  tick();send('/api/health',200,'GET');
  assert.equal(records.length,6);
  assert.equal(records[5].status409,1);
  assert.equal(records[5].status5xx,0);
  assert.equal(records[5].windowStart,records[0].windowEnd);
});

test('failed error sink, unrelated requests and aborted responses do not alter handling',()=>{
  let errors=0;
  const {send,tick,monitor}=setup(()=>{errors++;throw Error('sink offline')});
  const res=new EventEmitter();res.statusCode=409;
  monitor({url:'/api/auth/login',method:'POST'},res,()=>{});
  res.emit('close');
  send('/assets/private',500);
  send('/api/remote-agent/private/frame',403);
  tick();send('/api/auth/session',409);
  assert.equal(errors,0);
  tick();send('/api/health',200,'GET');
  assert.equal(errors,1);
  tick();send('/api/health',200,'GET');
  assert.equal(errors,1);
});

test('mounted Express conflict stays intact, unknown IDs, payload and headers stay private',async t=>{
  const {monitor,tick,records}=setup();
  const app=express();app.use(monitor);app.use(express.json());
  app.post('/api/store-pos/stores/:store/ftext-cash/:id/outcome',(req,res)=>res.status(409).json({code:'private-response'}));
  app.get('/api/health',(_,res)=>res.sendStatus(200));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const root='http://127.0.0.1:'+server.address().port;
  const response=await fetch(root+'/api/store-pos/stores/private-store/ftext-cash/private-id/outcome?q=private-query',{
    method:'POST',headers:{'content-type':'application/json',authorization:'Bearer private-header'},body:'{"note":"private-body"}'});
  assert.equal(response.status,409);
  assert.deepEqual(await response.json(),{code:'private-response'});
  tick();await (await fetch(root+'/api/health')).text();
  assert.equal(records.length,1);
  assert.equal(records[0].route,'pos_ftext_outcome');
  assert.equal(records[0].status409,1);
  assert.doesNotMatch(JSON.stringify(records),/private|Bearer|\/api\//);
});
