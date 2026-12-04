import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import React from 'react';
import {createRoot} from 'react-dom/client';
import {act} from 'react';
const result=await build({entryPoints:[new URL('../../client/src/components/commerce/DispatchExchangePanel.jsx',import.meta.url).pathname],bundle:true,platform:'node',format:'cjs',write:false,external:['react']});
const mod={exports:{}};new Function('require','module','exports',result.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);const Panel=mod.exports.default;
test('mounted exchange panel displays separate goods, scopes link and never issues provider/stock',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),previous={window:globalThis.window,document:globalThis.document,IS_REACT_ACT_ENVIRONMENT:globalThis.IS_REACT_ACT_ENVIRONMENT};Object.assign(globalThis,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true});
 const calls=[],view={outgoing:[{id:'d',description:'Returned item',quantity:2,unit:'PIECE'}],received:[],candidates:[{id:'l',invoiceNumber:'INV1',description:'Different received item',quantity:4}],stockPosted:false,providerMessage:'Provider unavailable'};
 const api=async(path,options)=>{calls.push({path,options});if(options){view.received=[{lineId:'l',invoiceNumber:'INV1',description:'Different received item',quantity:4}];return {ok:true}}return structuredClone(view)};
 const host=document.getElementById('root'),root=createRoot(host);
 try{
 await act(async()=>root.render(React.createElement(Panel,{api,note:{id:'n',supplierId:'supplier',status:'FINALIZED_LOCAL'},storeId:'s'})));
 assert.match(calls[0].path,/storeId=s/);assert.match(host.textContent,/Returned item/);assert.match(host.textContent,/Different received item/);
 const stockButton=[...host.querySelectorAll('button')].find(x=>x.textContent.includes('Οριστικοποίηση'));assert.equal(stockButton.disabled,true);
 await act(async()=>host.querySelector('input[type=checkbox]').click());
 await act(async()=>[...host.querySelectorAll('button')].find(x=>x.textContent.includes('Σύνδεση χωρίς')).click());
 const writes=calls.filter(x=>x.options);assert.equal(writes.length,1);assert.deepEqual(JSON.parse(writes[0].options.body),{storeId:'s',lineIds:['l']});assert.match(writes[0].path,/exchange$/);assert.match(host.textContent,/Δεν δημιουργήθηκε δεύτερη/);assert.equal(host.querySelectorAll('input[type=checkbox]').length,0);
 }finally{await act(async()=>root.unmount());dom.window.close();for(const [k,v] of Object.entries(previous)){if(v===undefined)delete globalThis[k];else globalThis[k]=v}}
});
