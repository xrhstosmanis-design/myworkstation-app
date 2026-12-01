import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
test('actual Financial Reports entry: calendar filters, full safe print, distinct email and stale-store suppression',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),w=dom.window,keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'],old=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:w[k]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React;
 const out=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/cloud/StoreFinancialReports.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',loader:{'.css':'empty'},external:['react','react-dom','react-dom/client','react/jsx-runtime']});const m={exports:{}};new Function('require','module','exports',out.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);const Component=m.exports.default,root=createRoot(document.getElementById('root'));
 const calls=[];let printed='',pendingA=false,release,allowEmail=true;w.confirm=()=>true;w.open=()=>({document:{write:html=>printed=html,close(){}},focus(){},print(){}});
 const api=async(path,options)=>{calls.push({path,options});if(options?.method==='POST')return {status:'SENT'};const q=new URL(path,'https://fixture.invalid').searchParams,id=q.get('storeId');const result={storeId:id,storeName:id,from:q.get('from'),to:q.get('to'),maxSold:Number(q.get('maxSold')),asOf:'2026-12-01T06:00:00.000Z',reportHash:'a'.repeat(64),canEmail:allowEmail,excluded:0,rows:Array.from({length:51},(_,i)=>({productId:id+i,name:id+'<img src=x>'+i,sku:'P'+i,unit:'PIECE',lastPurchaseDate:i===0?'2026-12-01':null,stock:10,sold:1,returned:0,net:1}))};if(pendingA&&id==='A')return new Promise(r=>release=()=>r(result));return result};
 const render=async id=>{await act(async()=>root.render(React.createElement(Component,{api,store:{id,name:id},allowedModes:['slow-stock']})));await act(async()=>{await new Promise(r=>setTimeout(r,310))})};const button=t=>[...document.querySelectorAll('button')].find(x=>x.textContent===t);const click=el=>act(async()=>{el.click();await new Promise(r=>setTimeout(r,10))});
 try{
  await render('A');assert.ok(button('Υψηλό απόθεμα / χαμηλές πωλήσεις'));assert.equal(document.querySelector('img'),null);assert.match(document.body.textContent,/P49/);assert.match(document.body.textContent,/Τελευταία αγορά/);assert.match(document.body.textContent,/01\/12\/2026/);assert.doesNotMatch(document.body.textContent,/P50/);assert.ok(calls.every(c=>c.path.includes('/slow-stock?')));
  await click(button('Εκτύπωση'));assert.match(printed,/P50/);assert.match(printed,/01\/12\/2026/);assert.doesNotMatch(printed,/<img/);assert.match(printed,/&lt;img/);
  const field=document.querySelector('input[placeholder="Διαχωρισμός με κόμμα"]');await act(async()=>{Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(field,'owner@example.invalid');field.dispatchEvent(new w.Event('input',{bubbles:true}))});
  await click(button('Αποστολή με email'));assert.equal(calls.filter(c=>c.options?.method==='POST').length,1);const body=JSON.parse(calls.find(c=>c.options?.method==='POST').options.body);assert.equal(body.storeId,'A');assert.deepEqual(body.recipients,['owner@example.invalid']);assert.match(document.body.textContent,/δέχτηκε την αναφορά/);
  pendingA=true;await render('B');allowEmail=false;await render('A');await render('C');await act(async()=>release?.());assert.match(document.body.textContent,/C<img/);assert.ok(!document.body.textContent.includes('A<img'));assert.equal(button('Αποστολή με email'),undefined);
 }finally{await act(async()=>root.unmount());w.close();for(const[k,v]of old){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k]}}
});
