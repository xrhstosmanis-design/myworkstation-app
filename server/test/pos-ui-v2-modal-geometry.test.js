import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm,access} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

const directory=new URL('../../client/src/components/store/',import.meta.url);
const css=(await Promise.all(['store-pos.css','store-pos-standard-modals.css','store-pos-payments-menu.css','store-pos-open-invoices.css','store-pos-new-invoice.css','store-pos-payroll.css','pos-dialog-frame.css','pos-sale-history-controls.css'].map(f=>readFile(new URL(f,directory),'utf8')))).join('\n').replace(/@import\s+[^;]+;/g,'');
const compiled=await build({entryPoints:[fileURLToPath(new URL('StorePosStandardModals.jsx',directory))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom','react-dom/client','react/jsx-runtime','pdfjs-dist/build/pdf.worker.min.mjs?url','pdfjs-dist/build/pdf.mjs'],loader:{'.css':'empty'},logOverride:{'empty-import-meta':'silent'}});
const module={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
async function mountedMarkup(mode){
 const dom=new JSDOM('<button id="background">Background checkout</button><div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','HTMLElement','MutationObserver','localStorage','fetch','IS_REACT_ACT_ENVIRONMENT'],saved=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:k==='fetch'?async()=>{throw Error('Network forbidden')}:dom.window[k]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React,root=createRoot(document.querySelector('#root'));let closes=0;const writes=[];
 const api=async(url,opts={})=>{if(opts.method&&opts.method!=='GET'){writes.push(url);throw Error('Writes forbidden')}
  if(url.endsWith('/overview'))return {openSession:{id:'session',openedAt:new Date().toISOString()},suppliers:[{id:'supplier',name:'ΔΟΚΙΜΑΣΤΙΚΟΣ ΠΡΟΜΗΘΕΥΤΗΣ'}]};
  if(url.endsWith('/access'))return {access:{supplierPayment:true,thirdPartyPayment:true,sameShiftPayments:true}};
  if(url.includes('/sales/recent?view=RETURN&history=1'))return {rows:[{id:'sale',source:'POS',sessionId:'session',total:33,fiscalStatus:'NON_FISCAL',lines:Array.from({length:15},(_,i)=>({id:'line'+i,description:'ΕΛΛΗΝΙΚΟ ΠΡΟΪΟΝ ΜΕ ΜΕΓΑΛΗ ΠΕΡΙΓΡΑΦΗ '+i,quantity:1,unitPrice:2.2,lineTotal:2.2}))}]};
  if(url.endsWith('/holds'))return {rows:Array.from({length:15},(_,i)=>({id:'hold'+i,total:33}))};
  if(url.includes('supplier-open-invoices'))return {items:[],advances:[]};
  if(url.includes('/capability'))throw Error('AI unavailable in isolated test');
  return {items:[],rows:[]};
 };
 try{
  await act(async()=>root.render(React.createElement(module.exports.default,{active:mode==='SUPPLIER'?'PAYMENTS':mode,api,store:{id:'fixture',name:'Isolated'},cart:[{id:'p',name:'ΠΡΟΪΟΝ',quantity:2}],total:33,onClose:()=>closes++,setMessage:()=>{},setError:()=>{},runtimeAccess:{supplierPayment:true,thirdPartyPayment:true,sameShiftPayments:true}})));
  if(mode==='SUPPLIER'){const b=[...document.querySelectorAll('button')].find(b=>b.textContent==='Πληρωμή προμηθευτή');assert.ok(b);await act(async()=>b.click())}
  const overlay=document.querySelector('.pos-standard-modal');assert.ok(overlay);const before=closes;
  await act(async()=>document.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  // Existing close callback is the only Escape action; no submissions occur.
  const keyboard={role:overlay.getAttribute('role'),ariaModal:overlay.getAttribute('aria-modal'),escapeCloses:closes>before};
  assert.deepEqual(writes,[]);assert.deepEqual(keyboard,{role:'dialog',ariaModal:'true',escapeCloses:true});return {html:document.body.innerHTML,keyboard};
 }finally{await act(async()=>root.unmount());dom.window.close();for(const [k,d] of saved)d?Object.defineProperty(globalThis,k,d):delete globalThis[k]}
}
let chrome=process.env.CHROME_BIN;for(const bin of ['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'])if(!chrome){try{await access(bin);chrome=bin}catch{}}
const verify=`try{const check=(v,m)=>{if(!v)throw Error(m)},R=e=>e.getBoundingClientRect(),overlay=document.querySelector('.pos-standard-modal'),panel=overlay.querySelector(':scope>section'),main=panel.querySelector(':scope>main'),header=panel.querySelector(':scope>header'),p=R(panel);check(p.left>=0&&p.right<=innerWidth+1&&p.top>=0&&p.bottom<=innerHeight+1,'panel inside viewport');check(main.clientWidth>=250,'usable modal width');check(main.scrollWidth<=main.clientWidth+1,'modal horizontal clipping '+main.scrollWidth+'/'+main.clientWidth);const close=header.querySelector('button'),c=R(close);check(c.width>=40&&c.height>=40,'close touch target');check(close.contains(document.elementFromPoint(c.x+c.width/2,c.y+c.height/2)),'close exposed');let checked=0;for(const el of main.querySelectorAll('button,input:not([type=hidden]),select,textarea')){if(getComputedStyle(el).display==='none'||!el.getClientRects().length)continue;el.scrollIntoView({block:'nearest',inline:'nearest'});const r=R(el),m=R(main);check(r.width>=20&&r.height>=20,'control measurable '+el.textContent);check(r.left>=m.left-1&&r.right<=m.right+1,'control width inside modal '+el.textContent);check(r.top>=m.top-1&&r.bottom<=m.bottom+1,'control vertically reachable '+el.textContent);check(el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),'control hit target '+el.textContent+' / actual '+document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.outerHTML.slice(0,100)+' rect '+JSON.stringify({el:[r.x,r.y,r.width,r.height],parent:el.parentElement.getBoundingClientRect().toJSON(),details:document.querySelector(".pos-return-details")?.getBoundingClientRect().toJSON()}));checked++}check(checked>0,'controls checked');document.body.dataset.result='PASS'}catch(e){document.body.dataset.result='FAIL:'+e.message}`;
for(const mode of ['CUSTOMER','HOLDS','MIXED','RETURN','SUPPLIER'])test(`actual ${mode} modal reachable at compact and zoom-equivalent viewports`,{skip:!chrome&&!process.env.CI,timeout:120000},async()=>{
 assert.ok(chrome,'Chromium required in CI');const {html}=await mountedMarkup(mode);
 for(const [width,height] of [[1024,768],[1366,768],[819,614],[683,512],...(mode==='RETURN'?[[390,844],[360,640]]:[])]){
  const temp=await mkdtemp(path.join(tmpdir(),'mws-pos-modal-'));try{const file=path.join(temp,'fixture.html');await writeFile(file,'<!doctype html><meta charset="utf-8"><style>body{margin:0}*{box-sizing:border-box}'+css+'</style>'+html+'<script>'+verify+'</script>');
   const result=await new Promise((resolve,reject)=>{const child=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu',`--window-size=${width},${height}`,'--user-data-dir='+path.join(temp,'profile'),'--virtual-time-budget=1000','--dump-dom','file://'+file],{timeout:25000,killSignal:'SIGKILL'});let out='',err='';child.stdout.on('data',v=>out+=v);child.stderr.on('data',v=>err+=v);child.on('error',reject);child.on('exit',code=>resolve({code,out,err}))});
   assert.equal(result.code,0,result.err.slice(-600));assert.equal(result.out.match(/<body[^>]*data-result="([^"]*)"/)?.[1],'PASS',`${mode} ${width}x${height}: ${result.out.match(/data-result="[^"]*"/)?.[0]||result.err.slice(-600)}`);
  }finally{await rm(temp,{recursive:true,force:true})}
 }
});

// The active-shift list can contain a full page of 50 sales. Its scrollable
// dialog must expose both the search at the top and the last sale on mobile.
async function mountedShiftMarkup(){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','HTMLElement','MutationObserver','localStorage','fetch','IS_REACT_ACT_ENVIRONMENT'],saved=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:k==='fetch'?async()=>{throw Error('Network forbidden')}:dom.window[k]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React,root=createRoot(document.querySelector('#root'));
 const compiled=await build({entryPoints:[fileURLToPath(new URL('StoreShiftTransactionsModal.jsx',directory))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom','react/jsx-runtime'],loader:{'.css':'empty'}});const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);
 const store={id:'fixture',name:'Isolated'},operator={id:'operator',employeeId:'employee'},openSession={id:'shift',openedAt:'2026-12-15T10:00:00Z',terminalPos:'MAIN'};
 const rows=Array.from({length:50},(_,i)=>({id:`virtual-${i}`,sessionId:'shift',operatorEmployeeId:'employee',source:'POS',total:i===49?16.50:7.25,receiptNumber:`VIRTUAL-${i}`,occurredAt:new Date(Date.UTC(2026,11,15,14,59-i)).toISOString(),lines:[{id:`line-${i}`,description:`VIRTUAL SALE ${i}`,quantity:1,unitPrice:7.25,lineTotal:7.25}],payments:[{method:'CASH',amount:7.25}]}));
 const api=async(path,opts)=>{assert.equal(opts?.method||'GET','GET');return path.includes('sales/recent')?{store,rows,pageInfo:{page:1,hasMore:true}}:{store,openSession,recent:[],myPayments:[]}};
 try{await act(async()=>{root.render(React.createElement(m.exports.default,{api,store,operator,onClose(){}}));await new Promise(r=>setTimeout(r,25))});assert.equal(document.querySelectorAll('.shift-timeline-list>article').length,50);return document.body.innerHTML}
 finally{await act(async()=>root.unmount());dom.window.close();for(const[k,d]of saved)d?Object.defineProperty(globalThis,k,d):delete globalThis[k]}
}
const shiftCss=(await Promise.all(['store-pos.css','store-shift-menu.css','pos-shift-transactions-readable.css','pos-sale-history-controls.css'].map(f=>readFile(new URL(f,directory),'utf8')))).join('\n').replace(/@import\s+[^;]+;/g,'');
const verifyShift=`try{const check=(v,m)=>{if(!v)throw Error(m)},modal=document.querySelector('.pos-shift-transactions-readable'),last=[...modal.querySelectorAll('.shift-timeline-list>article')].at(-1),input=modal.querySelector('[aria-label="Ποσό, ώρα ή αριθμός απόδειξης"]'),next=[...modal.querySelectorAll('.pos-sale-history-pages button')].at(-1);check(modal.scrollHeight>modal.clientHeight,'long list scrollable');function reachable(el){el.scrollIntoView({block:'center',inline:'nearest'});const r=el.getBoundingClientRect(),at=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);check(r.width>=20&&r.height>=20&&el.contains(at),'covered/unreachable '+el.textContent)}reachable(input);reachable(next);check(!next.disabled,'second page available');reachable(last.querySelector('.shift-timeline-title strong'));check(modal.scrollTop>0,'last row reached');reachable(input);document.body.dataset.result='PASS'}catch(e){document.body.dataset.result='FAIL:'+e.message}`;
test('active shift full first page and search are reachable in compact and mobile viewports',{skip:!chrome&&!process.env.CI,timeout:120000},async()=>{
 assert.ok(chrome,'Chromium required in CI');const html=await mountedShiftMarkup();for(const [width,height] of [[1024,768],[683,512],[390,844],[360,640]]){
  const temp=await mkdtemp(path.join(tmpdir(),'mws-shift-history-'));try{const file=path.join(temp,'fixture.html');await writeFile(file,'<!doctype html><meta charset="utf-8"><style>body{margin:0}*{box-sizing:border-box}'+shiftCss+'</style>'+html+'<script>'+verifyShift+'</script>');
   const result=await new Promise((resolve,reject)=>{const child=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu',`--window-size=${width},${height}`,'--user-data-dir='+path.join(temp,'profile'),'--virtual-time-budget=1000','--dump-dom','file://'+file],{timeout:25000,killSignal:'SIGKILL'});let out='',err='';child.stdout.on('data',v=>out+=v);child.stderr.on('data',v=>err+=v);child.on('error',reject);child.on('exit',code=>resolve({code,out,err}))});
   assert.equal(result.code,0,result.err.slice(-600));assert.equal(result.out.match(/<body[^>]*data-result="([^"]*)"/)?.[1],'PASS',`SHIFT ${width}x${height}: ${result.out.match(/data-result="[^"]*"/)?.[0]||result.err.slice(-600)}`);
  }finally{await rm(temp,{recursive:true,force:true})}
 }
});
