import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {checkAiCreditWarning} from '../src/workers/ai-credit-warnings.js';

function fakeDb(){
  const events=new Set();
  return {events,
    $executeRawUnsafe:async()=>0,
    $queryRaw:async(strings,...values)=>{
      const sql=strings.join('?');
      if(/INSERT INTO "PlatformAiCreditEvent"/.test(sql)){const id=values[0];if(events.has(id))return [];events.add(id);return [{id}];}
      if(/FROM "User"/.test(sql))return [{email:'admin@example.test'}];
      return [];
    }};
}
const monitor=status=>({status:async()=>status});
const base={baselineAt:'2026-12-19T08:58:14.645Z',warningUsd:5,criticalUsd:2};

test('emails once per level and baseline, never for OK or an unknown estimate',async()=>{
  const db=fakeDb(),sent=[],send=async m=>{sent.push(m)};
  assert.equal((await checkAiCreditWarning({db,monitor:monitor({...base,state:'OK',balanceUsd:30}),env:{},send})).sent,false);
  assert.equal((await checkAiCreditWarning({db,monitor:monitor({...base,state:'UNKNOWN',balanceUsd:null,baselineAt:null}),env:{},send})).sent,false);
  assert.equal((await checkAiCreditWarning({db,monitor:monitor({...base,state:'WARNING',balanceUsd:4.2}),env:{},send})).sent,true);
  assert.equal((await checkAiCreditWarning({db,monitor:monitor({...base,state:'WARNING',balanceUsd:3.9}),env:{},send})).sent,false);
  assert.equal((await checkAiCreditWarning({db,monitor:monitor({...base,state:'CRITICAL',balanceUsd:1.5}),env:{},send})).sent,true);
  assert.equal((await checkAiCreditWarning({db,monitor:monitor({...base,baselineAt:'2026-12-25T10:00:00.000Z',state:'WARNING',balanceUsd:4}),env:{},send})).sent,true);
  assert.equal(sent.length,3);
  assert.equal(sent[0].to,'admin@example.test');
  assert.match(sent[0].text,/4,20 \$/);
  assert.match(sent[1].text,/κρίσιμο όριο 2 \$/);
  assert.match(sent[0].text,/Έλεγχος AI/);
});

test('the page shows a provider report of no credit over a stale estimate',()=>{
  const route=fs.readFileSync(new URL('../src/routes/platform-ai-credits.js',import.meta.url),'utf8');
  assert.match(route,/"id" LIKE 'QUOTA:%' AND "createdAt">\$\{new Date\(status\.baselineAt\)\}/);
  assert.match(route,/PROVIDER_REPORTED_NO_CREDIT/);
  const alert=fs.readFileSync(new URL('../src/services/ai-provider-account-alert.js',import.meta.url),'utf8');
  assert.match(alert,/failure\.kind==='QUOTA'&&db\)await recordPlatformAiEvent\(db,`QUOTA:/);
  const index=fs.readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
  assert.match(index,/if\(process\.env\.NODE_ENV==='production'\)startAiCreditWarnings\(\{db:prisma\}\)/);
});
