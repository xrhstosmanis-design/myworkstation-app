import test from 'node:test';
import assert from 'node:assert/strict';
import {createCashPaperReader} from '../src/services/cash-paper-reader.js';
import {createCashPaperRepository} from '../src/services/cash-paper-repository.js';
import {CASH_PAPER_ENTITY,paperKey,intentId,completionId} from '../src/services/cash-paper-contract.js';

const raw={dateText:'19/12/2026',documentDate:'2026-12-19',operatorText:'Test',shiftText:'Morning',notes:[],lines:[{kind:'CASHBOX',label:'Cashbox',amountText:'10',quantityText:null,timeText:null,uncertain:false}]};
const scope={companyId:'c',storeId:'s',generation:'0'},owner={id:'o',role:'OWNER'},staff={id:'x',role:'STAFF'};
const photo={messageId:'pos-cash-paper:p1',checksum:'a'.repeat(64),confirmCharge:true};

function fakeReader({providerAccount,retryModel=null,fail=null}){
  let state={status:'NOT_READ'},calls=0,models=[],completed=[];
  const repository={generation:async()=>'0',source:async()=>({bytes:Buffer.from('x')}),
    get:async()=>state,
    retryInfo:async()=>state.reason==='READING_UNCERTAIN'&&!state.retryUsed?(providerAccount?{status:'READY',providerAccount:true}:{status:'MODEL_REQUIRED'}):null,
    claim:async(_s,_a,_m,_c,reread)=>{if(reread==='retry'){if(state.retryUsed)return {claimed:false,state};state={...state,retryUsed:true,status:'PENDING'};return {claimed:true,state};}
      if(state.status!=='NOT_READ')return {claimed:false,state};state={status:'PENDING'};return {claimed:true,state};},
    complete:async(_s,_a,_m,_c,result,reread)=>{completed.push(result);state=result.status==='EXTRACTED_UNVERIFIED'?{...result,retryUsed:reread==='retry'}:{status:'REQUIRES_REVIEW',reason:'READING_UNCERTAIN',...(reread==='retry'?{retryUsed:true}:{})};return state;}};
  const provider={configuration(){},prepare:async()=>[],retryModel:()=>retryModel,
    read:async(_s,_c,model)=>{calls++;models.push(model);if(fail&&calls===1)throw fail;return raw;}};
  return {reader:createCashPaperReader({repository,provider}),get calls(){return calls},models,completed};
}

test('a reading that failed because the platform AI account had no credit is recorded as such',async()=>{
  const f=fakeReader({fail:Object.assign(new Error('quota'),{code:'AI_WALLET_USAGE_REVIEW',providerAccount:true})});
  await f.reader.read(scope,owner,photo);
  assert.deepEqual(f.completed[0],{status:'REQUIRES_REVIEW',failure:'PROVIDER_ACCOUNT'});
  const g=fakeReader({fail:Object.assign(new Error('unreadable'),{code:'CASH_PAPER_READING_UNCERTAIN'})});
  await g.reader.read(scope,owner,photo);
  assert.deepEqual(g.completed[0],{status:'REQUIRES_REVIEW'});
});

test('provider-account failure allows exactly one retry with the normal model, only for owner with consent',async()=>{
  const f=fakeReader({providerAccount:true,fail:Object.assign(new Error('quota'),{providerAccount:true})});
  await f.reader.read(scope,owner,photo);
  await assert.rejects(f.reader.retry(scope,staff,photo),/RETRY_UNAVAILABLE/);
  await assert.rejects(f.reader.retry(scope,owner,{...photo,confirmCharge:false}),/RETRY_UNAVAILABLE/);
  assert.equal(f.calls,1);
  const second=await f.reader.retry(scope,owner,photo);
  assert.equal(second.status,'EXTRACTED_UNVERIFIED');
  assert.equal(f.calls,2);
  assert.equal(f.models[1],undefined);
  assert.equal((await f.reader.retry(scope,owner,photo)).reused,true);
  assert.equal(f.calls,2);
});

test('an ordinary uncertain reading still needs the separately configured retry model',async()=>{
  const f=fakeReader({providerAccount:false,fail:new Error('x')});
  await f.reader.read(scope,owner,photo);
  await assert.rejects(f.reader.retry(scope,owner,photo),/RETRY_UNAVAILABLE/);
  assert.equal(f.calls,1);
});

test('repository: only a completion recorded with PROVIDER_ACCOUNT for the same POS photo is eligible',async()=>{
  const key=paperKey(scope,photo.checksum);
  const row=(id,action,extra)=>({id,companyId:'c',storeId:'s',entityType:CASH_PAPER_ENTITY,entityId:key,action,createdAt:new Date(),
    afterJson:{version:1,generation:'0',checksum:photo.checksum,messageId:photo.messageId,...extra}});
  const make=extra=>{const rows=[row(intentId(key),'CASH_PAPER_REQUESTED',{status:'PENDING'}),row(completionId(key),'CASH_PAPER_COMPLETED',{status:'REQUIRES_REVIEW',reason:'READING_UNCERTAIN',...extra})];
    return createCashPaperRepository({$queryRaw:async()=>rows});};
  assert.deepEqual(await make({failure:'PROVIDER_ACCOUNT'}).retryInfo(scope,owner,photo.messageId,photo.checksum,null),{status:'READY',providerAccount:true});
  assert.equal(await make({failure:'PROVIDER_ACCOUNT'}).retryInfo(scope,staff,photo.messageId,photo.checksum,null),null);
  assert.equal(await make({failure:'PROVIDER_ACCOUNT'}).retryInfo(scope,owner,'pos-cash-paper:other',photo.checksum,null),null);
  assert.equal(await make({}).retryInfo(scope,owner,photo.messageId,photo.checksum,null),null);
});
