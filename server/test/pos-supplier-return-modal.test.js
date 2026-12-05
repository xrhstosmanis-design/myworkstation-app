import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import React,{act} from 'react';
const bundle=await build({entryPoints:[new URL('../../client/src/components/store/StoreSupplierReturnModal.jsx',import.meta.url).pathname],bundle:true,write:false,platform:'node',format:'cjs',external:['react'],loader:{'.css':'empty'}}),module={exports:{}};
new Function('require','module','exports',bundle.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);const Modal=module.exports.default;
const flush=fn=>act(async()=>{await fn?.();await new Promise(resolve=>setTimeout(resolve,0))});
async function fixture(run){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','sessionStorage','IS_REACT_ACT_ENVIRONMENT'],previous=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
 const {createRoot}=await import('react-dom/client');
 const root=createRoot(document.getElementById('root')),host=document.getElementById('root');
 try{await run({dom,root,host,render:props=>flush(()=>root.render(React.createElement(Modal,props))),click:text=>flush(()=>{const button=[...host.querySelectorAll('button')].find(row=>row.textContent===text);assert.ok(button,text);assert.equal(button.disabled,false,text);button.click()}),fill:(selector,value)=>flush(()=>{const node=host.querySelector(selector);assert.ok(node,selector);const type=node.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement:node.tagName==='SELECT'?dom.window.HTMLSelectElement:dom.window.HTMLInputElement;Object.getOwnPropertyDescriptor(type.prototype,'value').set.call(node,value);node.dispatchEvent(new dom.window.Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}))})});}finally{await act(async()=>root.unmount());dom.window.close();for(const key of keys){const value=previous.get(key);if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key]}}
}
const item={productId:'product',description:'Επιστρεφόμενο',quantity:2,unit:'PIECE'},note={id:'note',storeId:'store',documentNumber:'SERVER-DA-1',supplierId:'supplier',recipientName:'Supplier',status:'FINALIZED_LOCAL'};
const view={storeId:'store',noteId:'note',outgoing:[{id:'out',description:'Επιστρεφόμενο',quantity:2,unit:'PIECE'}],received:[],candidates:[{id:'zero-line',orderId:'invoice',invoiceNumber:'INV1',description:'Άλλο παραληφθέν είδος',quantity:3}],stockPosted:false,providerAvailable:false};
const props=api=>({api,store:{id:'store',name:'Synthetic Store'},actorId:'operator',allowed:true,items:[item],onClose(){}});
function reads(path){if(path.includes('/suppliers?'))return [{id:'supplier',name:'Supplier',address:'Synthetic address'}];if(path.includes('/exchange?'))return structuredClone(view);if(/supplier-return-drafts\?/.test(path))return {storeId:'store',items:[note]};if(path.includes('/note?'))return {storeId:'store',note,lines:[item]};throw Error('Unexpected read: '+path)}

test('POS supplier return hides all controls and performs no reads or writes without permission',()=>fixture(async({render,host})=>{
 let calls=0,closed=0;await render({...props(async()=>{calls++;throw Error('forbidden')}),allowed:false,onClose:()=>closed++});assert.equal(calls,0);assert.equal(closed,1);assert.equal(host.textContent,'');
}));

test('POS creation freezes request identity across lost response and remount, finalizes same note and reports server number',()=>fixture(async({render,host,click,fill,root})=>{
 const writes=[];let failures=1,completed=0;
 const api=async(path,options)=>{if(!options)return reads(path);const body=JSON.parse(options.body);writes.push({path,body});if(path.endsWith('/finalize'))return {storeId:'store',documentNumber:'SERVER-DA-1',stockChanged:false};if(failures-- >0)throw Error('network lost');return {storeId:'store',id:'note',documentNumber:'SERVER-DA-1'};};
 const p={...props(api),onFinalized:result=>{completed++;assert.deepEqual(result.lines,[item])}};
 await render(p);await fill('select','supplier');await fill('textarea','Επιστροφή χωρίς πιστωτικό');
 await click('Οριστικοποίηση δελτίου');assert.equal(writes.length,1,host.textContent);assert.equal(writes[0].body.documentNumber,undefined);assert.match(writes[0].body.requestId,/^[a-f0-9-]{36}$/);assert.equal(writes[0].body.storeId,'store');assert.deepEqual(writes[0].body.lines,[item]);assert.match(host.textContent,/network lost/);assert.equal(host.querySelector('fieldset').disabled,true);
 await flush(()=>root.render(null));await render(p);assert.match(host.textContent,/εκκρεμής επιβεβαίωση/);await click('Επανάληψη ελέγχου ίδιου δελτίου');
 assert.equal(writes.length,3);assert.deepEqual(writes[1].body,writes[0].body);assert.match(writes[2].path,/note\/finalize$/);assert.deepEqual(writes[2].body,{storeId:'store'});assert.equal(completed,1);assert.match(host.textContent,/SERVER-DA-1/);assert.match(host.textContent,/Δεν αφαιρέθηκε απόθεμα/);assert.equal(sessionStorage.length,0);
 assert.ok(writes.every(row=>!row.path.includes('issue-with-stock')));
}));

test('POS existing notes are available with empty cart and link different zero-priced replacement goods without stock issuance',()=>fixture(async({render,host,click,dom})=>{
 const writes=[];let linked=false;
 const api=async(path,options)=>{if(options){writes.push({path,body:JSON.parse(options.body)});linked=true;return {ok:true}}const value=reads(path);if(path.includes('/exchange?')&&linked)value.received=[{lineId:'zero-line',invoiceNumber:'INV1',description:'Άλλο παραληφθέν είδος',quantity:3}];return value};
 await render({...props(api),items:[]});await click('SERVER-DA-1 · Supplier · FINALIZED_LOCAL ');
 assert.match(host.textContent,/Επιστρεφόμενο/);assert.match(host.textContent,/Άλλο παραληφθέν είδος/);const issue=[...host.querySelectorAll('button')].find(button=>button.textContent==='Οριστικοποίηση και αφαίρεση χωρίς πιστωτικό');assert.equal(issue.disabled,true);
 await flush(()=>host.querySelector('input[type=checkbox]').click());await click('Σύνδεση χωρίς νέα κίνηση αποθήκης');assert.equal(writes.length,1);assert.equal(writes[0].path,'/api/logistics/store-pos/supplier-return-drafts/note/exchange');assert.deepEqual(writes[0].body,{storeId:'store',lineIds:['zero-line']});assert.match(host.textContent,/Δεν δημιουργήθηκε δεύτερη/);
}));

test('store/actor changes and revoked permission discard late creation results and never complete another cart',()=>fixture(async({render,host,click,fill})=>{
 let resolve,completed=0;
 const api=async(path,options)=>options?new Promise(done=>resolve=done):reads(path);
 const p={...props(api),onFinalized:()=>completed++};await render(p);await fill('select','supplier');await fill('textarea','Επιστροφή');await click('Οριστικοποίηση δελτίου');
 await render({...p,actorId:'other-operator',allowed:false});await flush(()=>resolve({id:'note',documentNumber:'OLD'}));assert.equal(host.textContent,'');assert.equal(completed,0);
 const waiting=[];const delayed=path=>new Promise(done=>waiting.push({path,done}));await render({...props(delayed),items:[]});await render({...props(delayed),store:{id:'other',name:'Other'},actorId:'other'});
 await flush(()=>waiting.slice(0,2).forEach(row=>row.done(row.path.includes('suppliers')?[{id:'old',name:'OLD PRIVATE SUPPLIER'}]:{storeId:'store',items:[note]})));assert.doesNotMatch(host.textContent,/SERVER-DA-1|OLD PRIVATE/);
}));

test('staff picker uses selected-store bounded products.read, validates stock quantity and creates with server number',()=>fixture(async({render,host,click,fill})=>{
 const requests=[],writes=[];
 const api=async(path,options)=>{requests.push(path);if(options){writes.push({path,body:JSON.parse(options.body)});return {storeId:'store',id:'note',documentNumber:'SERVER-DA-1'}}if(path.startsWith('/api/inventory-archive?'))return {store:{id:'store'},items:[{productId:'picked',name:'Selected-store product',unit:'PIECE',currentStock:5}],total:1};return reads(path)};
 await render({...props(api),staffMode:true,items:[]});await click('Νέο δελτίο');await fill('[aria-label="Αναζήτηση είδους επιστροφής"]','Selected');await click('Αναζήτηση ειδών');
 const query=new URL(requests.find(path=>path.startsWith('/api/inventory-archive')),'https://isolated.invalid').searchParams;assert.equal(query.get('storeId'),'store');assert.equal(query.get('pageSize'),'25');assert.equal(query.get('status'),'ACTIVE');assert.equal(query.get('q'),'Selected');
 await click('Προσθήκη Selected-store product');await fill('[aria-label="Ποσότητα Selected-store product"]','6');await fill('select','supplier');await fill('textarea','Staff return');
 await flush(()=>host.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true})));assert.equal(writes.length,0);assert.match(host.textContent,/διαθέσιμο απόθεμα/);
 await fill('[aria-label="Ποσότητα Selected-store product"]','2');await click('Αποθήκευση πρόχειρου');assert.equal(writes.length,1);assert.deepEqual(writes[0].body.lines,[{productId:'picked',description:'Selected-store product',quantity:2,unit:'PIECE'}]);assert.equal(writes[0].body.storeId,'store');assert.match(host.textContent,/SERVER-DA-1/);assert.ok(writes.every(row=>!row.path.includes('issue-with-stock')));
}));

test('staff picker refuses an otherwise valid product response belonging to another store',()=>fixture(async({render,host,click,fill})=>{
 const api=async(path,options)=>{assert.equal(options,undefined);if(path.startsWith('/api/inventory-archive'))return {store:{id:'other'},items:[{productId:'foreign',name:'FOREIGN PRODUCT',unit:'PIECE',currentStock:10}]};return reads(path)};
 await render({...props(api),staffMode:true,items:[]});await click('Νέο δελτίο');await fill('[aria-label="Αναζήτηση είδους επιστροφής"]','other');await click('Αναζήτηση ειδών');assert.match(host.textContent,/επιλεγμένο κατάστημα/);assert.doesNotMatch(host.textContent,/FOREIGN PRODUCT/);
}));

test('first confirmed rejected create permits correction with new identity and never retries a changed payload under old key',()=>fixture(async({render,host,click,fill})=>{
 const bodies=[];let first=true;
 const api=async(path,options)=>{if(!options)return reads(path);bodies.push(JSON.parse(options.body));if(first){first=false;throw Object.assign(Error('Το διαθέσιμο απόθεμα άλλαξε.'),{status:409})}return {storeId:'store',id:'note',documentNumber:'SERVER-DA-1'}};
 await render(props(api));await fill('select','supplier');await fill('textarea','Original reason');await click('Αποθήκευση πρόχειρου');assert.equal(bodies.length,1);assert.equal(host.querySelector('fieldset').disabled,false);assert.equal(sessionStorage.length,0);assert.match(host.textContent,/απόθεμα άλλαξε/);
 await fill('textarea','Corrected reason');await click('Αποθήκευση πρόχειρου');assert.equal(bodies.length,2);assert.notEqual(bodies[0].requestId,bodies[1].requestId);assert.equal(bodies[1].reason,'Corrected reason');assert.match(host.textContent,/SERVER-DA-1/);
}));

test('unknown response followed by definite rejection stays immutable until same request is confirmed',()=>fixture(async({render,host,click,fill})=>{
 const bodies=[];let attempt=0;
 const api=async(path,options)=>{if(!options)return reads(path);bodies.push(JSON.parse(options.body));attempt++;if(attempt===1)throw Error('network lost');if(attempt===2)throw Object.assign(Error('Εκκρεμεί έλεγχος.'),{status:409});return {storeId:'store',id:'note',documentNumber:'SERVER-DA-1'}};
 await render(props(api));await fill('select','supplier');await fill('textarea','Immutable reason');await click('Αποθήκευση πρόχειρου');assert.equal(host.querySelector('fieldset').disabled,true);await click('Επανάληψη ελέγχου ίδιου δελτίου');assert.equal(host.querySelector('fieldset').disabled,true);assert.equal(sessionStorage.length,1);assert.deepEqual(bodies[1],bodies[0]);await click('Επανάληψη ελέγχου ίδιου δελτίου');assert.equal(bodies.length,3);assert.deepEqual(bodies[2],bodies[0]);assert.equal(sessionStorage.length,0);
}));
