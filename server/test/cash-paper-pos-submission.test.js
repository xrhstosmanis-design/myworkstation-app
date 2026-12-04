import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePosCashPapers,discoverPosCashPapers} from '../src/services/cash-paper-pos-submission.js';

const scope={companyId:'company',storeId:'store',generation:'3'};
const cashDay='2026-12-02';
const jpeg={filename:'notebook.jpg',mimeType:'image/jpeg',data:'/9j/2Q=='};
const input={cashDay,generation:'3',photos:[jpeg]};
const enable={env:{POS_CASH_PAPERS_ENABLED:'true',POS_CASH_PAPERS_STORE_IDS:'store'}};

test('accepts only scoped canonical image inputs for the selected cash day',()=>{
  const parsed=parsePosCashPapers(scope,input,cashDay);
  assert.equal(parsed.cashDay,cashDay);
  assert.equal(parsed.generation,'3');
  assert.equal(parsed.attachments[0].mimeType,'image/jpeg');
  assert.equal(parsed.attachments[0].bytes.toString('base64'),jpeg.data);
  assert.match(parsed.attachments[0].messageId,/^pos-cash-paper:/);
  assert.throws(()=>parsePosCashPapers(scope,input,'2026-12-03'),{code:'CASH_PAPER_DAY_CHANGED'});
  assert.throws(()=>parsePosCashPapers(scope,{...input,photos:[jpeg,jpeg]},cashDay),{code:'CASH_PAPER_DUPLICATE_PHOTO'});
  assert.throws(()=>parsePosCashPapers(scope,{...input,photos:[{...jpeg,data:'/9j/2Q'}]},cashDay),{code:'CASH_PAPER_UNSUPPORTED'});
  assert.throws(()=>parsePosCashPapers(scope,{...input,photos:[{...jpeg,mimeType:'image/png'}]},cashDay),{code:'CASH_PAPER_UNSUPPORTED'});
  assert.throws(()=>parsePosCashPapers(scope,{...input,photos:[{...jpeg,mimeType:'application/pdf'}]},cashDay),{code:'CASH_PAPER_INVALID_REQUEST'});
});

test('exposes finalized POS metadata only for the selected generation, date and cutoff',async()=>{
  let reads=0;
  const createdAt=new Date('2026-12-03T05:30:00Z');
  const db={$queryRaw(strings,...args){
    reads++;
    assert.deepEqual(args,['company','store','3','2026-12-02']);
    return [{id:'submission',createdAt,messageId:'pos-cash-paper:one',filename:'notebook.jpg',mimeType:'image/jpeg',checksum:'a'.repeat(64),sizeBytes:4}];
  }};
  assert.equal(await discoverPosCashPapers(db,scope,cashDay,{env:{}}),null);
  assert.equal(await discoverPosCashPapers(db,scope,cashDay,{env:{POS_CASH_PAPERS_ENABLED:'true'}}),null);
  assert.equal(await discoverPosCashPapers(db,{...scope,storeId:'another-store'},cashDay,enable),null);
  assert.equal(reads,0);
  assert.equal(await discoverPosCashPapers(db,scope,cashDay,{...enable,before:createdAt}),null);
  const discovered=await discoverPosCashPapers(db,scope,cashDay,{...enable,before:new Date('2026-12-03T06:00:00Z')});
  assert.equal(discovered.discoveryScope,'POS_DAILY_SUBMISSION');
  assert.equal(discovered.sources[0].references[0].declaredCashDay,cashDay);
  assert.equal(discovered.sources[0].mimeType,'image/jpeg');
  assert.equal('data' in discovered.sources[0],false);
});
