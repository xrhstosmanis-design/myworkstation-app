import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
test('actual POS and Financial Reports warnings escape names, honor Warehouse capability, preserve current store and unblock after empty refresh',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),w=dom.window,keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'],old=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:w[k]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React;
 async function compile(path){const out=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/'+path,import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',loader:{'.css':'empty'},external:['react','react-dom','react-dom/client','react/jsx-runtime']});const m={exports:{}};new Function('require','module','exports',out.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);return m.exports.default}
 const Pos=await compile('store/PosNegativeMarginNotice.jsx'),Financial=await compile('cloud/StoreFinancialReports.jsx'),root=createRoot(document.getElementById('root')),row={productId:'p',name:'<img src=x>',sku:'N',netCost:1.1,netRetail:1,unitDifference:-.1,margin:-10},calls=[],open=[],targets=[];let total=1,hold=false,release;
 const api=async path=>{calls.push(path);const id=new URL(path,'https://fixture.invalid').searchParams.get('storeId')||path.split('/')[4];if(hold)return new Promise(r=>release=()=>r({storeId:id,total:1,page:1,pages:1,items:[row]}));return {storeId:id,total,page:1,pages:1,items:total?[row]:[],basis:'Scoped basis'}};
 const render=async(Component,props)=>act(async()=>{root.render(React.createElement(Component,props));await new Promise(r=>setTimeout(r,20))}),button=t=>[...document.querySelectorAll('button')].find(x=>x.textContent===t),click=async el=>act(async()=>{assert.ok(el);el.click();await new Promise(r=>setTimeout(r,15))});
 try{
  const props={api,storeId:'A',actorId:'op',canInspect:true,onOpenChange:v=>open.push(v),onInspect:id=>targets.push(id)};
  await render(Pos,props);await click(button('Έλεγχος ειδών'));assert.equal(document.querySelector('img'),null);await click(button('Άνοιγμα στην Αποθήκη'));assert.deepEqual(targets,['p']);assert.equal(open.at(-1),false);
  await render(Pos,{...props,canInspect:false});await click(button('Έλεγχος ειδών'));assert.equal(button('Άνοιγμα στην Αποθήκη'),undefined);total=0;await click(button('Ανανέωση ελέγχου'));assert.equal(open.at(-1),false);assert.equal(document.querySelector('[role="dialog"]'),null);
  total=1;await render(Financial,{api,store:{id:'A',name:'A'},allowedModes:['negative-margin']});await click(button('Είδη με αρνητικό margin'));assert.match(document.body.textContent,/<img/);assert.equal(document.querySelector('img'),null);assert.ok(calls.some(p=>p.includes('/financial-reports/negative-margin?')));assert.ok(document.querySelector('.store-financial-filters').compareDocumentPosition(document.querySelector('.store-financial-table'))&w.Node.DOCUMENT_POSITION_FOLLOWING,'report controls stay above the result table');await click(button('Επιλογές είδους'));assert.ok(button('Καρτέλα είδους'));assert.ok(button('Αγορές είδους'));
  hold=true;await render(Financial,{api,store:{id:'B',name:'B'},allowedModes:['negative-margin']});await render(Financial,{api,store:{id:'C',name:'C'},allowedModes:[]});await act(async()=>release?.());assert.equal(button('Είδη με αρνητικό margin'),undefined);assert.ok(!document.body.textContent.includes('<img'));
 }finally{await act(async()=>root.unmount());w.close();for(const[k,v]of old){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k]}}
});
