import test from 'node:test';
import assert from 'node:assert/strict';
import {POS_CASH_PAPER_PROFILE_SUFFIX,assertPosCashPaperLifecycleProfile,posCashPaperSchemaStartupMode} from '../src/services/pos-cash-paper-lifecycle-profile.js';
import {reviewLifecycleGuardDefinitions} from '../src/services/store-lifecycle-executor.js';
import {selectedStoreLifecycleManifest} from '../src/services/store-lifecycle-manifest.js';

const select=profile=>selectedStoreLifecycleManifest({MWS_STORE_LIFECYCLE_PROFILE:profile});
const submission='CashPaperPosSubmission';
const photo='CashPaperPosPhoto';

test('POS cash photos use reviewed store and FK ownership without modifying the existing manifest',()=>{
  const base=select('BASE');
  assert(!base.knownTables.includes(submission));
  assert(!base.knownTables.includes(photo));
  const result=select('BASE'+POS_CASH_PAPER_PROFILE_SUFFIX);
  assert.deepEqual(result.tables.slice(-2),[
    {name:submission,owner:{kind:'DIRECT'},reset:'REMOVE'},
    {name:photo,owner:{kind:'CHILD',parent:submission,columns:[['submissionId','id']]},reset:'REMOVE'}
  ]);
  assert.deepEqual(result.knownColumns[photo].at(-1),['data','bytea',true]);
  assert(result.reviewedColumns.includes(photo+'.data'));
  assert.deepEqual(assertPosCashPaperLifecycleProfile(result),base);
  const tampered=structuredClone(result);
  tampered.tables.at(-1).owner.columns=[['id','id']];
  assert.throws(()=>assertPosCashPaperLifecycleProfile(tampered),{code:'POS_CASH_PAPER_PROFILE_CHANGED'});
  assert.deepEqual(select('BASE'),base);
});

test('the POS extension preserves existing execution locks and rejects company read-only or duplicated extensions',()=>{
  const key='MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V3';
  const base=select(key);
  assert.equal(base.executionDisabled,true);
  const result=select(key+POS_CASH_PAPER_PROFILE_SUFFIX);
  assert.equal(result.executionDisabled,true);
  assert.deepEqual(assertPosCashPaperLifecycleProfile(result),base);
  assert.throws(()=>select('BASE'+POS_CASH_PAPER_PROFILE_SUFFIX.repeat(2)),{code:'POS_CASH_PAPER_PROFILE_CHANGED'});
});


test('startup provisions only with an explicit install phase and verifies on the separate upload phase',()=>{
  const prod={NODE_ENV:'production'};
  const install={POS_CASH_PAPERS_SCHEMA_INSTALL:'true'};
  const enabled={POS_CASH_PAPERS_ENABLED:'true'};
  const profile={MWS_STORE_LIFECYCLE_PROFILE:'BASE'+POS_CASH_PAPER_PROFILE_SUFFIX};
  assert.equal(posCashPaperSchemaStartupMode(prod),'SKIP');
  assert.equal(posCashPaperSchemaStartupMode({...prod,...profile}),'SKIP');
  assert.equal(posCashPaperSchemaStartupMode({...install,...profile,NODE_ENV:'test'}),'SKIP');
  assert.equal(posCashPaperSchemaStartupMode({...prod,...install,...profile}),'INSTALL');
  assert.equal(posCashPaperSchemaStartupMode({...prod,...enabled,...profile}),'VERIFY');
  assert.throws(()=>posCashPaperSchemaStartupMode({...prod,...install}),/matching lifecycle profile/);
  assert.throws(()=>posCashPaperSchemaStartupMode({...prod,...enabled,MWS_STORE_LIFECYCLE_PROFILE:'BASE'}),/matching lifecycle profile/);
  assert.throws(()=>posCashPaperSchemaStartupMode({...prod,...install,...enabled,...profile}),/before enabling photo uploads/);
});

test('app executor generates the four additional guards without changing existing guard definitions',()=>{
  const config={schema:'public',foreignKeys:[{
    child:photo,parent:submission,local:['submissionId'],remote:['id'],childSchema:'public',parentSchema:'public'
  }]};
  const source='MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V6__EXISTING_EFOOD_LAB_V1__WEEKLY_STOCK_ALARM_V1';
  const base=reviewLifecycleGuardDefinitions(select(source),config);
  const extended=reviewLifecycleGuardDefinitions(select(source+POS_CASH_PAPER_PROFILE_SUFFIX),config);
  assert.deepEqual(extended.slice(0,base.length),base);
  assert.deepEqual(extended.slice(base.length).map(({table,mask})=>[table,mask]),[
    [submission,31],[submission,34],[photo,31],[photo,34]
  ]);
});

test('production reports-only catalogue preserves the six existing relations and exact DispatchNote extension',()=>{
  const key='MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V6__EXISTING_EFOOD_LAB_V1__WEEKLY_STOCK_ALARM_V1';
  const base=select(key);
  const extended=select(key+POS_CASH_PAPER_PROFILE_SUFFIX);
  const relations=['DispatchExchangeLink','DispatchStockPosting','EasExitAlarm','PriceCheckerDevice','SupplierDeposit','SupplierDepositActivity'];
  assert.equal(extended.executionDisabled,true);
  assert.deepEqual(extended.knownTables.slice(-8),[...relations,submission,photo]);
  assert.deepEqual(extended.knownColumns.DispatchNote,[...base.knownColumns.DispatchNote,['supplierId','text',false]]);
  assert(extended.tables.every(table=>!relations.includes(table.name)));
  assert.deepEqual(assertPosCashPaperLifecycleProfile(extended),base);
  const changed=structuredClone(extended);
  changed.knownColumns.SupplierDeposit[0][2]=false;
  assert.throws(()=>assertPosCashPaperLifecycleProfile(changed),{code:'POS_CASH_PAPER_PROFILE_CHANGED'});
});
