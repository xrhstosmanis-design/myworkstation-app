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

test('exchange freezes one invoice selection after uncertain submission, replays identical lines and ignores detached response',async()=>{
 const dom=new JSDOM('<div id="root"></div>'),saved={window:globalThis.window,document:globalThis.document,IS_REACT_ACT_ENVIRONMENT:globalThis.IS_REACT_ACT_ENVIRONMENT};Object.assign(globalThis,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true});
 let fail=true,finish;const writes=[];
 const view={storeId:'s',noteId:'n',outgoing:[],received:[],candidates:[{id:'one',orderId:'order1',invoiceNumber:'INV1',description:'Replacement one',quantity:1},{id:'two',orderId:'order2',invoiceNumber:'INV2',description:'Replacement two',quantity:2}],stockPosted:false};
 const api=async(path,options)=>{if(options){writes.push(JSON.parse(options.body));if(fail){fail=false;throw Error('network lost')}return new Promise(resolve=>finish=resolve)}return structuredClone(view)};
 const host=document.getElementById('root'),root=createRoot(host),props={api,note:{id:'n',supplierId:'supplier',status:'FINALIZED_LOCAL'},storeId:'s',endpointBase:'/api/logistics/store-pos/supplier-return-drafts',mayWrite:true};
 try{
 await act(async()=>root.render(React.createElement(Panel,props)));assert.equal(host.querySelectorAll('input[type=checkbox]').length,0);
 const invoice=host.querySelector('select');await act(async()=>{invoice.value='order1';invoice.dispatchEvent(new dom.window.Event('change',{bubbles:true}))});assert.equal(host.querySelectorAll('input[type=checkbox]').length,1);assert.doesNotMatch(host.textContent,/Replacement two/);
 await act(async()=>host.querySelector('input[type=checkbox]').click());let button=[...host.querySelectorAll('button')].find(node=>node.textContent==='Σύνδεση χωρίς νέα κίνηση αποθήκης');await act(async()=>{button.click();button.click()});assert.equal(writes.length,1);assert.deepEqual(writes[0],{storeId:'s',lineIds:['one']});assert.equal(host.querySelector('fieldset').disabled,true);
 button=[...host.querySelectorAll('button')].find(node=>node.textContent==='Επανάληψη ελέγχου ίδιας σύνδεσης');await act(async()=>button.click());assert.deepEqual(writes[1],writes[0]);
 await act(async()=>root.render(React.createElement(Panel,{...props,storeId:'other',note:{...props.note,id:'other'}})));await act(async()=>finish({ok:true}));assert.doesNotMatch(host.textContent,/Η σύνδεση αποθηκεύτηκε/);
 }finally{await act(async()=>root.unmount());dom.window.close();for(const[k,v]of Object.entries(saved)){if(v===undefined)delete globalThis[k];else globalThis[k]=v}}
});
