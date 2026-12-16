import test from 'node:test';
import assert from 'node:assert/strict';
import {recordNetlinkPrepaymentProof,assertNetlinkPrepaymentProof,CARD_PROOF_MAX_AGE_MS,CASH_PROOF_MAX_AGE_MS} from '../src/integrations/netlink/prepayment-proof.js';

const scope={companyId:'synthetic-company',storeId:'synthetic-lab'};
const input={checkoutId:'fake-checkout',requestIds:['b','a'],actorId:'cashier'};
const now=1_800_000_000_000;
const options={now,required:true};
function fake(){
 let details,queries=0;
 return {
  get details(){return details},get queries(){return queries},
  async $executeRaw(strings,...args){assert.match(strings.join(' '),/INSERT INTO "StoreOperatorAudit"/);details=JSON.parse(args.at(-1));},
  async $queryRaw(strings,...args){queries++;assert.match(strings.join(' '),/"companyId".*"actorId".*'checkoutId'.*'requestIds'/);return details?[{details}]:[];}
 };
}
test('only a genuine scoped successful prepayment proof authorizes a new checkout',async()=>{
 const previous=process.env.INTEGRATION_CREDENTIALS_KEY;process.env.INTEGRATION_CREDENTIALS_KEY='unit-synthetic-netlink-key';
 try{
  const db=fake();
  const blocked={code:'NETLINK_PREPAYMENT_PROOF_REQUIRED'};
  await assert.rejects(assertNetlinkPrepaymentProof(db,scope,input,options),blocked);
  await recordNetlinkPrepaymentProof(db,scope,input,now);
  assert.deepEqual(db.details.requestIds,['a','b']);
  await assertNetlinkPrepaymentProof(db,scope,{...input,requestIds:['a','b']},options);
  for(const changed of [{...input,checkoutId:'other'},{...input,actorId:'other'},{...input,requestIds:['a']},{...input,requestIds:['a','b','c']}])await assert.rejects(assertNetlinkPrepaymentProof(db,scope,changed,options),blocked);
  await assert.rejects(assertNetlinkPrepaymentProof(db,{...scope,storeId:'other'},input,options),blocked);
  await assert.rejects(assertNetlinkPrepaymentProof(db,{...scope,companyId:'other'},input,options),blocked);
  await assert.rejects(assertNetlinkPrepaymentProof(db,scope,input,{...options,now:now+CARD_PROOF_MAX_AGE_MS+1}),blocked);
  await assertNetlinkPrepaymentProof(db,scope,input,{...options,now:now+CARD_PROOF_MAX_AGE_MS+1,maxAgeMs:CASH_PROOF_MAX_AGE_MS});
  await assert.rejects(assertNetlinkPrepaymentProof(db,scope,input,{...options,now:now-1}),blocked);
  await recordNetlinkPrepaymentProof(db,scope,input,now,false);
  await assert.rejects(assertNetlinkPrepaymentProof(db,scope,input,options),blocked);
  db.details.proof='tampered';
  await assert.rejects(assertNetlinkPrepaymentProof(db,scope,input,options),blocked);
  const count=db.queries;
  await assertNetlinkPrepaymentProof(db,scope,{...input,requestIds:[]},options);
  await assertNetlinkPrepaymentProof(db,scope,input,{...options,required:false});
  assert.equal(db.queries,count);
 }finally{if(previous===undefined)delete process.env.INTEGRATION_CREDENTIALS_KEY;else process.env.INTEGRATION_CREDENTIALS_KEY=previous}
});
