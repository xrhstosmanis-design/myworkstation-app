import test from 'node:test';
import assert from 'node:assert/strict';
import {paperZeroReview} from '../src/services/cash-paper-zero-review.js';
import {paperKey} from '../src/services/cash-paper-contract.js';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const scope={companyId:'c',storeId:'s',generation:'0'},checksum='a'.repeat(64);
const sourceKey=paperKey(scope,checksum);
const row={id:'entry',storeId:'s',generation:'0',model:'test',checksum,sourceKey,reservedMicros:'477085',
  storeName:'Test',cashDay:'2026-12-12',createdAt:'2026-12-13T04:26:24Z'};
const check=(rows,company='c')=>paperZeroReview({$queryRaw:async()=>rows},company,'entry');

test('only one directly linked scoped photo produces an exact settlement reference',async()=>{
  for(const rows of [[],[row,row],[{...row,id:'other'}],[{...row,generation:'1'}],[{...row,storeId:'other'}],[{...row,checksum:'b'.repeat(64)}]])
    assert.equal(await check(rows),null);
  assert.equal(await check([row],'other'),null);
  const preview=await check([row]);
  assert.equal(preview.resolutionReference,'POS404:'+sourceKey);
  assert.equal(preview.checksum,undefined);
});

test('zero-cost review checks scope and requires fresh confirmation per entry',async()=>{
  const dom=new JSDOM('<div id="root"></div>'),saved=new Map();
  for(const key of ['window','document','navigator','HTMLElement','Node','Event','IS_REACT_ACT_ENVIRONMENT']){
    saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
  }
  const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React;
  const root=createRoot(document.querySelector('#root'));
  try{
    const built=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/platform/CashPaperZeroReview.jsx',import.meta.url))],
      bundle:true,write:false,format:'cjs',platform:'node',external:['react','react/jsx-runtime']});
    const mod={exports:{}};
    new Function('require','module','exports',built.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);
    const calls=[],entry={...row,feature:'CASH_PAPER_READING',status:'REVIEW'};
    let companyId='other';
    const api=async()=>({companyId,preview:await check([row])});
    await act(async()=>root.render(React.createElement(mod.exports.default,{companyId:'c',api,path:'/test',entries:[entry,{...entry,id:'other',feature:'INVOICE_OPENAI'}],onResolve:(...args)=>calls.push(args)})));
    const click=selector=>act(async()=>document.querySelector(selector).click());
    assert.equal(document.querySelectorAll('button').length,1);
    await click('button');assert.equal(document.querySelector('fieldset'),null);
    companyId='c';await click('button');assert.ok(document.querySelector('fieldset button').disabled);
    await click('input');await click('button');assert.ok(document.querySelector('fieldset button').disabled);
    assert.deepEqual(calls,[]);
    await click('input');await click('fieldset button');
    assert.deepEqual(calls,[['entry','POS404:'+sourceKey]]);
    assert.equal(document.querySelector('fieldset'),null);
  }finally{
    await act(async()=>root.unmount());dom.window.close();
    for(const [key,d] of saved)d?Object.defineProperty(globalThis,key,d):delete globalThis[key];
  }
});
