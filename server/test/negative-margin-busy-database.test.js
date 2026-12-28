import test from 'node:test';import assert from 'node:assert/strict';
import {createPosMarginReader} from '../src/services/negative-margin-warnings.js';
const scope={companyId:'c',storeId:'s',page:1},busy=()=>Object.assign(Error('statement timeout'),{code:'P2010'});

test('POS margin notice: shared read, last complete result while busy, never old, foreign or hidden errors',async()=>{
  let clock=0,calls=0,fail=null,release;const db={};
  const read=createPosMarginReader({now:()=>clock,read:async(_db,input)=>{calls++;if(release===undefined)await new Promise(r=>{release=r});if(fail)throw fail;return {storeId:input.storeId,total:calls,checkedAt:String(clock)}}});
  const first=[read(db,scope),read(db,scope),read(db,{...scope})];await new Promise(r=>setImmediate(r));release();
  assert.deepEqual((await Promise.all(first)).map(x=>x.total),[1,1,1]);assert.equal(calls,1,'terminals of a store share one read');
  assert.equal((await read(db,scope)).total,1,'automatic polls reuse the check for 15 minutes');clock=899999;assert.equal((await read(db,scope)).total,1);assert.equal(calls,1);
  assert.equal((await read(db,{...scope,page:3})).total,2);
  clock=0;assert.equal((await read(db,{...scope,fresh:true})).total,3,'the refresh button always reads again');assert.equal((await read(db,scope)).total,3);
  assert.equal((await read(db,{...scope,page:3})).total,4,'a refresh drops the other pages of the store');
  fail=busy();clock=900000;const kept=await read(db,scope);assert.deepEqual([kept.total,kept.stale,kept.checkedAt],[3,true,'0']);
  await assert.rejects(read(db,{...scope,storeId:'other'}),/statement timeout/);await assert.rejects(read(db,{...scope,companyId:'x'}),/statement timeout/);await assert.rejects(read(db,{...scope,page:2}),/statement timeout/);
  fail=Object.assign(Error('bug'),{status:400});await assert.rejects(read(db,scope),/bug/);
  fail=busy();clock=3600001;await assert.rejects(read(db,scope),/statement timeout/,'older than an hour is not shown');
  fail=null;const again=await read(db,scope);assert.equal(again.stale,undefined);
});
