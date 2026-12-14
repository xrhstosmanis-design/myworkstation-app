import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
async function component(){
 const r=await build({entryPoints:[new URL('../../client/src/components/commerce/TicketLedgerPanel.jsx',import.meta.url).pathname],bundle:true,write:false,platform:'node',format:'cjs',external:['react','react-dom','react-dom/client','react/jsx-runtime'],loader:{'.css':'empty'}});
 const mod={exports:{}};new Function('require','module','exports',r.outputFiles[0].text)(require,mod,mod.exports);return mod.exports.default;
}
async function mount(Component,props){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid/'}),keys=['window','document','navigator','HTMLElement','Event','CustomEvent','MutationObserver','localStorage','sessionStorage','IS_REACT_ACT_ENVIRONMENT'];
 const saved=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),root=createRoot(document.getElementById('root'));
 const render=async next=>React.act(async()=>root.render(React.createElement(Component,next)));
 await render(props);
 return {dom,act:React.act,render,async close(){await React.act(async()=>root.unmount());dom.window.close();for(const k of keys){const d=saved.get(k);if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]}}};
}
const fixture=(storeId='a',canManage=true)=>({companyId:'company',storeId,actorId:'u',lifecycleGeneration:'0',store:{id:storeId,name:`Store ${storeId}`},canManage,snapshot:{initialized:true,baseline:'2020-01-01T10:00Z',salesBalance:276,openingValue:0,funding:300,salesWarnings:[],machineBalance:180,printedFaceValue:96,soldQuantity:20,receipts:24,warnings:[],products:[{productId:'p1',name:'Ticket <script>bad()</script>',faceCents:120,quantity:0,receipts:24,printedQuantity:80,soldQuantity:20,refundQuantity:0}],events:[]}});
const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(text));
async function change(m,selector,value){await m.act(async()=>{const el=document.querySelector(selector);const proto=el.tagName==='SELECT'?window.HTMLSelectElement.prototype:window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);el.dispatchEvent(new window.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))})}
async function previewAdjustment(m){
 await change(m,'form select','ADJUST');
 await change(m,'input[name="machineDelta"]','12');await change(m,'input[name="note"]','Synthetic correction');
 await m.act(async()=>document.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true})));
}
test('ticket panel has no writes for read-only access and treats product names as text',async()=>{
 const Panel=await component(),calls=[],api=async(path,opts)=>{calls.push({path,opts});return fixture('a',false)},m=await mount(Panel,{api,storeId:'a'});
 try{assert.equal(calls.length,1);assert.equal(document.querySelector('form'),null);assert.match(document.body.textContent,/276,00/);assert.match(document.body.textContent,/Ticket <script>/);assert.equal(document.querySelector('script'),null)}finally{await m.close()}
});
test('store/API changes discard pending responses and wrong-store payloads cannot render balances',async()=>{
 const Panel=await component();let resolveA;const api=path=>path.endsWith('/a')?new Promise(r=>resolveA=r):Promise.resolve(fixture('wrong'));
 const m=await mount(Panel,{api,storeId:'a'});
 try{await m.render({api,storeId:'b'});await m.act(async()=>resolveA(fixture('a')));assert.equal(document.querySelector('table'),null);assert.match(document.querySelector('[role="alert"]').textContent,/επιβεβαιώθηκε/);assert.ok(!document.body.textContent.includes('276,00'))}finally{await m.close()}
});
test('network uncertainty freezes the exact operation, persists its key and retries it once',async()=>{
 const Panel=await component(),writes=[];let fail=true;
 const api=async(path,opts)=>{if(opts?.method==='POST'){writes.push(JSON.parse(opts.body));if(fail)throw new TypeError('Network interrupted');return {id:'event-one',storeId:'a'}}return fixture()};
 const m=await mount(Panel,{api,storeId:'a'});
 try{
  await previewAdjustment(m);assert.ok(document.querySelector('.ticket-confirm'));
  await m.act(async()=>button('Επιβεβαίωση και καταχώριση').click());assert.equal(writes.length,1);assert.ok(document.querySelector('fieldset').disabled);assert.equal(button('Επιστροφή στη φόρμα'),undefined);
  const saved=JSON.parse(sessionStorage.getItem('mws-ticket-pending:company:a:u:0'));assert.equal(saved.payload.idempotencyKey,writes[0].idempotencyKey);assert.equal(saved.attempted,true);
  await m.render({api,storeId:'a',key:'remount'});assert.ok(document.querySelector('.ticket-confirm'));fail=false;
  await m.act(async()=>button('Επιβεβαίωση και καταχώριση').click());assert.deepEqual(writes[1],writes[0]);assert.equal(sessionStorage.getItem('mws-ticket-pending:company:a:u:0'),null);assert.match(document.body.textContent,/καταχωρίστηκε/);
 }finally{await m.close()}
});
test('a definitive server rejection permits correction without a second successful action',async()=>{
 const Panel=await component(),api=async(path,opts)=>{if(opts?.method==='POST')throw Object.assign(Error('Insufficient balance'),{status:409});return fixture()};
 const m=await mount(Panel,{api,storeId:'a'});
 try{await previewAdjustment(m);await m.act(async()=>button('Επιβεβαίωση και καταχώριση').click());assert.ok(button('Επιστροφή στη φόρμα'));await m.act(async()=>button('Επιστροφή στη φόρμα').click());assert.equal(document.querySelector('.ticket-confirm'),null);assert.equal(document.querySelector('fieldset').disabled,false)}finally{await m.close()}
});
test('opening inventory keeps an earlier denomination selected when searching for another',async()=>{
 const Panel=await component();let search=0;
 const api=async path=>path.includes('/products?')?{storeId:'a',products:[{id:++search===1?'p1':'p2',name:`Denomination ${search}`,sku:`${search}`}]}:{...fixture(),snapshot:{initialized:false,products:[],warnings:[]}};
 const m=await mount(Panel,{api,storeId:'a'});
 try{
  await m.act(async()=>button('Αναζήτηση ειδών').click());await change(m,'.ticket-opening-row select','p1');
  await change(m,'input[aria-label="Αναζήτηση υπάρχοντος είδους"]','another');await m.act(async()=>button('Αναζήτηση ειδών').click());
  assert.equal(document.querySelector('.ticket-opening-row select').value,'p1');assert.equal(document.querySelector('.ticket-opening-row select').options.length,3);
  await m.act(async()=>button('Προσθήκη είδους').click());assert.equal(document.querySelectorAll('.ticket-opening-row').length,2);
 }finally{await m.close()}
});

test('automatic balance refresh keeps a draft and has no print or quantity entry',async()=>{
 const Panel=await component();let calls=0;
 const api=async(path,opts)=>{assert.ok(!opts?.method);const d=fixture();if(calls++)d.snapshot.salesBalance=270;return d};
 const m=await mount(Panel,{api,storeId:'a'});
 try{
  assert.equal(document.querySelector('option[value="PRINT"]'),null);
  await change(m,'form select','ADJUST');
  assert.equal(document.querySelector('input[name="quantityDelta"]'),null);
  await change(m,'input[name="machineDelta"]','7');
  Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});
  await m.act(async()=>document.dispatchEvent(new window.Event('visibilitychange')));
  assert.equal(calls,2);assert.match(document.querySelector('.ticket-cards strong').textContent,/270,00/);
  assert.equal(document.querySelector('input[name="machineDelta"]').value,'7');
 }finally{await m.close()}
});
