import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

test('mounted handover and baking expose only explicitly granted actions and remove them on revocation',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','HTMLElement','Event','FormData','MutationObserver','IS_REACT_ACT_ENVIRONMENT'],previous=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),root=createRoot(document.getElementById('root'));
 const compile=async name=>{const result=await build({entryPoints:[new URL(`../../client/src/components/store/${name}.jsx`,import.meta.url).pathname],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom'],loader:{'.css':'empty'}}),module={exports:{}};new Function('require','module','exports',result.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);return module.exports.default};
 const settle=fn=>React.act(async()=>{await fn();await new Promise(resolve=>setTimeout(resolve,5))});
 const fill=async(selector,value)=>settle(()=>{const input=document.querySelector(selector),proto=input.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}))});
 const calls=[],store={id:'s',name:'Selected'};
 try{
  const Handover=await compile('StoreHandoverPanel');
  const api=async(path,options)=>{if(!options)return [{id:'h',storeId:'s',status:'OPEN',message:'Visible handover'}];calls.push({path,...options});return {ok:true}};
  await settle(()=>root.render(React.createElement(Handover,{api,store,readOnly:true})));
  assert.equal(document.querySelector('form'),null);assert.doesNotMatch(document.body.textContent,/Επιβεβαίωση παραλαβής/);
  await settle(()=>root.render(React.createElement(Handover,{api,store,readOnly:true,canCreate:true,canAcknowledge:false})));
  await fill('textarea','Synthetic handover');await settle(()=>document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(calls.length,1);assert.equal(calls[0].path,'/api/commerce/handover');assert.equal(JSON.parse(calls[0].body).storeId,'s');
  await settle(()=>root.render(React.createElement(Handover,{api,store,readOnly:true,canCreate:false,canAcknowledge:true})));
  assert.equal(document.querySelector('form'),null);
  await settle(()=>[...document.querySelectorAll('button')].find(button=>button.textContent.includes('Επιβεβαίωση παραλαβής')).click());
  assert.equal(calls.length,2);assert.equal(calls[1].path,'/api/commerce/handover/h/ack');
  await settle(()=>root.render(React.createElement(Handover,{api,store,readOnly:true,canCreate:false,canAcknowledge:false})));
  assert.doesNotMatch(document.body.textContent,/Επιβεβαίωση παραλαβής/);
  const Baking=await compile('StoreBakingModal'),bakingApi=async(path,options)=>{if(!options)return {companyId:'c',storeId:'s',products:[{productId:'b',sourceProductId:'raw',name:'Baked',currentStock:0,sourceName:'Raw',sourceStock:10}],history:[]};calls.push({path,...options});return {quantity:2}};
  await settle(()=>root.render(React.createElement(Baking,{api:bakingApi,store,companyId:'c',readOnly:true,onClose:()=>{}})));
  assert.equal(document.querySelector('input[type="number"]'),null);
  await settle(()=>root.render(React.createElement(Baking,{api:bakingApi,store,companyId:'c',readOnly:true,canCreate:true,onClose:()=>{}})));
  await settle(()=>{const select=document.querySelector('select');select.value='b';select.dispatchEvent(new Event('change',{bubbles:true}))});
  await fill('input[type="number"]','2');await settle(()=>document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(calls.length,3);assert.equal(calls[2].path,'/api/store-pos/stores/s/baking');assert.equal(JSON.parse(calls[2].body).quantity,2);assert.ok(JSON.parse(calls[2].body).idempotencyKey);
  await settle(()=>root.render(React.createElement(Baking,{api:bakingApi,store,companyId:'c',readOnly:true,canCreate:false,onClose:()=>{}})));
  assert.equal(document.querySelector('input[type="number"]'),null);
 }finally{await React.act(async()=>root.unmount());dom.window.close();for(const key of keys){const descriptor=previous.get(key);if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}}
});
