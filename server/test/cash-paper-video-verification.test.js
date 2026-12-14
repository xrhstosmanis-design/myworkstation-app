import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cashPaperVerificationPlan,reviewedVideoBody} from '../src/services/cash-paper-video-verification.js';

const source=readFileSync(new URL('../src/video-events-bootstrap.js',import.meta.url),'utf8');
const manifest=JSON.parse(readFileSync(new URL('../../ops/backup/lifecycle/manifest.json',import.meta.url),'utf8'));
const previous='2d7f0f4f7b0632d54eed07a3f03331ee895d07e2235dbc5c8be0c3966a6402fb';
const jumbo='e0d34157fffcbd112e06420f515c1c9981ad00a1db66cb77da6257cf8ae04cf3';
const delta=`      ELSIF TG_OP='INSERT' AND NEW."type"='POS_RETURN' AND NEW."storeId"='\${JUMBO_LAB_STORE_ID}' AND EXISTS (
        SELECT 1 FROM "CashShiftSession" shift
        WHERE shift."id"=NEW."sessionId" AND shift."companyId"=NEW."companyId" AND shift."storeId"=NEW."storeId"
          AND BTRIM(shift."terminalPos") ~* '\${JUMBO_LAB_POS1_PATTERN}'
      ) THEN mapped_type:='POS_RETURN';
`;
const oldSource=source.replace(delta,'');
const marker='      ELSIF TG_OP=\'INSERT\' AND NEW."type"=\'PERCENTAGES\'';
const newSource=oldSource.replace(marker,()=>delta+marker);
const plan={ordered:manifest.tables,executionDisabled:true,posCatalogue:{},planHash:'unchanged'};
test('reviewed camera revisions have distinct fixed SQL digests',()=>{
  assert.equal(reviewedVideoBody(oldSource),previous);
  assert.equal(reviewedVideoBody(newSource),jumbo);
  assert.equal(cashPaperVerificationPlan(plan,'public',oldSource),plan);
  assert.throws(()=>cashPaperVerificationPlan(plan,'public',newSource.replace('POS_RETURN','OTHER')),/Unreviewed/);
});
test('only the three expected video body digests change for installed reports verification',()=>{
  const result=cashPaperVerificationPlan(plan,'public',newSource);
  const changed=result.ordered.filter((row,i)=>row!==plan.ordered[i]);
  assert.deepEqual(changed.map(r=>r.name).sort(),['CashShiftSession','PosSaleActionAudit','StoreTransaction']);
  const expected=structuredClone(plan);
  for(const node of expected.ordered)for(const rule of node.existingTriggers||[]){
    if(rule.functionName==='captureVideoOperationalEvent'){
      assert.equal(rule.bodySha256,previous);
      rule.bodySha256=jumbo;
    }
  }
  assert.deepEqual(result,expected);
  for(const other of [{...plan,executionDisabled:false},{...plan,posCatalogue:null}]){
    assert.equal(cashPaperVerificationPlan(other,'public',newSource),other);
  }
  assert.equal(cashPaperVerificationPlan(plan,'other',newSource),plan);
  const bad=structuredClone(plan);
  bad.ordered.find(n=>n.name==='CashShiftSession').existingTriggers.find(t=>t.name==='CashShiftSession_video_event').bodySha256='0'.repeat(64);
  assert.throws(()=>cashPaperVerificationPlan(bad,'public',newSource),/Unexpected/);
});
