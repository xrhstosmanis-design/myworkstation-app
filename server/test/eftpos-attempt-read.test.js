import test from 'node:test';
import assert from 'node:assert/strict';
import {readUnsuccessfulEftposAttempts} from '../src/routes/eftpos-attempt-read.js';

test('legacy installations without RBS requests return no EFTPOS attempts', async () => {
  let queries=0;
  const db={$queryRaw:async()=>{queries++;return [{available:false}]}};
  assert.deepEqual(await readUnsuccessfulEftposAttempts(db,{companyId:'company',storeId:'store'}),[]);
  assert.equal(queries,1);
});

test('EFTPOS read limits rows to declined or uncertain card attempts, with shift and operator scopes', async () => {
  const calls=[];
  const db={$queryRaw:async (sql,...params)=>{
    calls.push({sql:sql.join('?'),params});
    return calls.length===1?[{available:true}]:[{id:'attempt'}];
  }};
  const scope={companyId:'company',storeId:'store',terminalPos:'POS-01',operatorId:'operator',activeShift:true,limit:50};
  assert.deepEqual(await readUnsuccessfulEftposAttempts(db,scope),[{id:'attempt'}]);
  const {sql,params}=calls[1];
  assert.match(sql,/"paymentMethod"='CARD' AND r\."saleId" IS NULL/);
  assert.match(sql,/r\.status='DECLINED' AND r\."operatorOutcome"='NO'/);
  assert.match(sql,/r\.status='REQUIRES_CHECK' AND r\."operatorOutcome"='UNCERTAIN'/);
  assert.match(sql,/sh\.status='OPEN'/);
  for(const value of Object.values(scope))assert.ok(params.includes(value));
  assert.doesNotMatch(sql,/"checkoutJson"|"commandText"/);
});
