import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyProviderFailure,createProviderAccountAlert} from '../src/services/ai-provider-account-alert.js';

test('classifies only platform account failures',()=>{
  assert.equal(classifyProviderFailure(429,{error:{code:'insufficient_quota'}}).kind,'QUOTA');
  assert.equal(classifyProviderFailure(401,{error:{code:'invalid_api_key'}}).kind,'AUTH');
  assert.equal(classifyProviderFailure(429,{error:{code:'rate_limit_exceeded'}}),null);
  assert.equal(classifyProviderFailure(500,{}),null);
  assert.equal(classifyProviderFailure(400,{error:{code:'invalid_image'}}),null);
});

test('mails Super Admin once per kind within the throttle window and never throws',async()=>{
  let clock=1_000_000;const sent=[],logs=[];
  const alert=createProviderAccountAlert({env:{PLATFORM_AI_ALERT_EMAILS:'admin@example.test'},now:()=>clock,log:(...a)=>logs.push(a),send:async m=>{sent.push(m);return {}}});
  const raw={error:{code:'insufficient_quota',message:'secret text never forwarded'}};
  assert.equal((await alert({httpStatus:429,raw,feature:'CASH_PAPER_READING'})).mailed,true);
  assert.equal((await alert({httpStatus:429,raw,feature:'INVOICE_OPENAI'})).mailed,false);
  assert.equal(sent.length,1);
  assert.equal(sent[0].to,'admin@example.test');
  assert.match(sent[0].text,/υπόλοιπο/);
  assert.doesNotMatch(sent[0].text,/secret text/);
  assert.equal(logs.length,2);
  clock+=3*60*60*1000+1;
  assert.equal((await alert({httpStatus:429,raw})).mailed,true);
  assert.equal(sent.length,2);
  const failing=createProviderAccountAlert({env:{PLATFORM_AI_ALERT_EMAILS:'a@b.c'},log:()=>{},send:async()=>{throw new Error('smtp down')}});
  assert.equal((await failing({httpStatus:401,raw:{}})).mailed,false);
  assert.equal(await failing({httpStatus:429,raw:{error:{code:'rate_limit_exceeded'}}}),null);
});

test('falls back to SUPER_ADMIN users when no alert address is configured',async()=>{
  const sent=[];
  const db={$queryRaw:async()=>[{email:'sa1@example.test'},{email:'sa2@example.test'}]};
  const alert=createProviderAccountAlert({db,env:{},log:()=>{},send:async m=>{sent.push(m)}});
  await alert({httpStatus:429,raw:{error:{code:'insufficient_quota'}}});
  assert.equal(sent[0].to,'sa1@example.test,sa2@example.test');
});

test('owner AI balance notices list the features that stop and what continues',async()=>{
  const {walletNoticeText,walletStoppedFeatures}=await import('../src/services/ai-owner-wallet-notifications.js');
  const empty=walletNoticeText({kind:'EMPTY',balanceMicros:'0'}).text;
  const low=walletNoticeText({kind:'LOW',balanceMicros:'1000000'}).text;
  for(const feature of walletStoppedFeatures){assert.ok(empty.includes(feature));assert.ok(low.includes(feature));}
  assert.match(empty,/έχουν διακοπεί/);
  assert.match(low,/θα διακοπούν/);
  assert.match(empty,/πωλήσεις, τα ταμεία/);
  const credit=walletNoticeText({kind:'CREDIT',amountMicros:'1000000',balanceMicros:'1000000'}).text;
  assert.doesNotMatch(credit,/διακοπ/);
});
