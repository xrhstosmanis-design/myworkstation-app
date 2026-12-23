import test from 'node:test';
import assert from 'node:assert/strict';
import {withMountedPos} from './helpers/pos-modern-fixture.mjs';

const queue=()=>JSON.parse(localStorage.getItem('myworkstation:offline-pos-sales:A')||'[]');
async function tryCash({rbsCapability,ftextConfigured=false,explicitWriterError=false,explicitOtherError=false,expectQueued=false}){
 return withMountedPos({rbsCapability,ftextConfigured,
  apiOverride:async(path)=>{
   if(path.endsWith('/checkout')){
    if(explicitWriterError)throw Object.assign(Error('Ο RBS CAP Driver Writer είναι εκτός σύνδεσης.'),{code:'RBS_CAPDRIVER_V1_WRITER_OFFLINE',status:503});
    if(explicitOtherError)throw Object.assign(Error('SYNTHETIC CHECKOUT REFUSED'),{code:'SYNTHETIC_REFUSED',status:409});
    throw Error('SYNTHETIC NETWORK FAILURE');
   }
  },
  run:async({click,dom,calls})=>{
   await click(document.querySelector('.standard-quick>div>button'));
   assert.equal(document.querySelectorAll('.standard-line').length,1);
   if(explicitWriterError||explicitOtherError)Object.defineProperty(dom.window.navigator,'onLine',{configurable:true,value:false});
   await click(document.querySelector('.pos-modern-primary-payments .cash'));
   const checkouts=calls.filter(c=>c.path.endsWith('/checkout'));
   assert.equal(checkouts.length,1,'no synthetic checkout retries');
   assert.equal(calls.some(c=>c.path.endsWith('/outcome')||c.path.endsWith('/finalize')||c.path.endsWith('/issue')),false,'no fiscal/provider continuations');
   assert.equal(queue().length,expectQueued?1:0,'local queue must never accept a checkout with configured or unverified fiscal binding');
   assert.equal(document.querySelectorAll('.standard-line').length,expectQueued?0:1,'unconfirmed sale must retain basket');
   if(expectQueued){assert.equal(queue()[0].request.paymentMethod,'CASH');assert.match(document.body.textContent,/OFFLINE: Η πώληση/);}
   else {
    assert.doesNotMatch(document.body.textContent,/OFFLINE: Η πώληση/);
    if(explicitWriterError){
     assert.match(document.body.textContent,/Writer είναι εκτός σύνδεσης/);
     const catalog=JSON.parse(localStorage.getItem('myworkstation:offline-pos-catalog:A')).data;
     assert.equal(catalog.rbsCapDriverV1Configured,true,'authoritative negative response supersedes stale no-fiscal evidence in cache');
     assert.equal(catalog.rbsCapDriverV1Active,false);
    } else if(explicitOtherError)assert.match(document.body.textContent,/SYNTHETIC CHECKOUT REFUSED/);
    else assert.match(document.body.textContent,/Η πώληση παραμένει στο καλάθι/);
   }
  }
 });
}
for(const [name,rbsCapability,ftextConfigured] of [
 ['configured writer offline',{rbsCapDriverV1Configured:true,rbsCapDriverV1Active:false},false],
 ['configured writer online',{rbsCapDriverV1Configured:true,rbsCapDriverV1Active:true},false],
 ['missing writer capability (legacy/cache)',{},false],
 ['malformed/unknown writer runtime',{rbsCapDriverV1Configured:false,rbsCapDriverV1Active:null},false],
 ['ftext enabled and no RBS',{rbsCapDriverV1Configured:false,rbsCapDriverV1Active:false},true],
])test(`native mounted checkout retains basket after network error: ${name}`,()=>tryCash({rbsCapability,ftextConfigured}));
test('native mounted checkout preserves authoritative 503 writer-offline and never queues even with stale unconfigured capability and concurrent disconnect',()=>tryCash({rbsCapability:{rbsCapDriverV1Configured:false,rbsCapDriverV1Active:false},explicitWriterError:true}));
test('native mounted never converts explicit HTTP refusal to offline sale even when the network then drops',()=>tryCash({rbsCapability:{rbsCapDriverV1Configured:false,rbsCapDriverV1Active:false},explicitOtherError:true}));
test('native mounted explicit no fiscal connector still permits synthetic offline CASH fallback',()=>tryCash({rbsCapability:{rbsCapDriverV1Configured:false,rbsCapDriverV1Active:false},expectQueued:true}));
