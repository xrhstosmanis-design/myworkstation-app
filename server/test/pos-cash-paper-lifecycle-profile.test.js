import test from 'node:test';
import assert from 'node:assert/strict';
import {POS_CASH_PAPER_PROFILE_SUFFIX,assertPosCashPaperLifecycleProfile} from '../src/services/pos-cash-paper-lifecycle-profile.js';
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
