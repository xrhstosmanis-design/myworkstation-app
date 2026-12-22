import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

test('actual App support-store and Super Admin entry expose the negative-margin report without enabling unrelated sales reports',async()=>{
 const filename=fileURLToPath(new URL('../../client/src/main.jsx',import.meta.url));
 const source=fs.readFileSync(filename,'utf8').replace('createRoot(document.getElementById("root")).render(<App/>);','export {App};');
 const real=new Set(['StoreCloudPage.jsx','StoreFront.jsx','StoreFinancialReports.jsx','NegativeMarginReport.jsx','BackofficeShell.jsx']);
 const bundle=await build({stdin:{contents:source,resolveDir:path.dirname(filename),loader:'jsx'},bundle:true,write:false,platform:'node',format:'cjs',external:['react','react-dom','react-dom/client'],loader:{'.css':'empty'},plugins:[{name:'unrelated-panels',setup(b){b.onLoad({filter:/\.jsx$/},({path:p})=>real.has(path.basename(p))?undefined:{contents:'import React from "react"; export default function Unrelated(){return null}',loader:'jsx'})}}]});
 const dom=new JSDOM('<div id="root"></div>',{url:'https://fixture.invalid/?supportPage=stores&supportStore=store-a'}),w=dom.window;
 const keys=['window','document','navigator','localStorage','sessionStorage','fetch','IS_REACT_ACT_ENVIRONMENT'],old=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:w[k]});
 const React=await import('react'),{act}=React,{createRoot}=await import('react-dom/client'),m={exports:{}};
 new Function('require','module','exports',bundle.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);
 const calls=[],store={id:'store-a',name:'Selected store'};
 globalThis.fetch=async(url,options={})=>{
  calls.push({url,method:options.method||'GET'});
  const query=new URL(url,'https://fixture.invalid'),scoped=query.searchParams.get('storeId');
  let data={};
  if(url==='/api/stores')data=[store];
  else if(['/api/employees','/api/leaves'].includes(url))data=[];
  else if(url==='/api/auth/owner-companies')data={companies:[]};
  else if(query.pathname.endsWith('/financial-reports/negative-margin'))data={storeId:scoped,total:1,page:1,pages:1,items:[{productId:'p',name:'Negative product',sku:'N',netCost:2,netRetail:1,unitDifference:-1,margin:-100}]};
  else if(query.pathname.includes('/financial-reports'))data={storeId:scoped,rows:[]};
  return {ok:true,status:200,json:async()=>data};
 };
 const button=name=>[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===name);
 let root;
 try{
  for(const actor of [{role:'OWNER',support:true},{role:'SUPER_ADMIN',support:false},{role:'OWNER',support:false}]){
   localStorage.clear();localStorage.setItem('token','fixture-token');localStorage.setItem('user',JSON.stringify({id:'user-a',role:actor.role,company:{id:'company-a',name:'Company'}}));
   if(actor.support)localStorage.setItem('supportContext',JSON.stringify({companyId:'company-a',storeId:store.id,companyName:'Company'}));
   root=createRoot(document.getElementById('root'));
   await act(async()=>{root.render(React.createElement(m.exports.App));await new Promise(r=>setTimeout(r,30))});
   await act(async()=>{assert.ok(button('Οικονομικές αναφορές'));button('Οικονομικές αναφορές').click();await new Promise(r=>setTimeout(r,20))});
   assert.ok(button('Είδη με αρνητικό margin'),JSON.stringify(actor));
   assert.ok(button('Καταστροφές'));assert.ok(button('Ιδιοκατανάλωση'));
   const values=[...document.querySelectorAll('.store-financial-filters select option')].map(x=>x.value);
   if(actor.support||actor.role==='SUPER_ADMIN')assert.ok(!values.includes('monthly'),'existing support sales restriction remains');
   await act(async()=>{button('Είδη με αρνητικό margin').click();await new Promise(r=>setTimeout(r,20))});
   assert.match(document.body.textContent,/Negative product/);
   assert.ok(calls.some(x=>x.url.includes('/financial-reports/negative-margin?storeId=store-a')));
   await act(async()=>root.unmount());root=null;
  }
  assert.ok(calls.every(x=>x.method==='GET'),'entry and report perform no writes');
 }finally{if(root)await act(async()=>root.unmount());w.close();for(const[k,v]of old){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k]}}
});
