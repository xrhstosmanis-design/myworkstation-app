import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {installBackofficeDocumentBoundary,commitBackofficeDocumentContext,invalidateBackofficeDocument} from '../../client/src/utils/backofficeDocumentBoundary.mjs';
import {createBackofficeDocumentSurface} from '../../client/src/utils/backofficeDocumentSurface.mjs';

const token=(session,companyId='company-A')=>`fixture.${Buffer.from(JSON.stringify({id:'owner',companyId,sessionId:session,tokenType:'BACKOFFICE_USER'})).toString('base64url')}.fixture`;
async function fixture(run,{afterTeardown=()=>{}}={}){
 const dom=new JSDOM('<div id="root"></div><div id="commerce-root"></div><aside id="old-overlay"><button>Old dialog action</button></aside>',{url:'https://isolated.invalid/'});
 const keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'],saved=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
 const roots=[createRoot(document.getElementById('root')),createRoot(document.getElementById('commerce-root'))];
 let boundary,retireCalls=0,nativeCalls=0,oldActions=0,release;
 const oldToken=token('old');localStorageSeed();
 function localStorageSeed(){dom.window.localStorage.setItem('token',oldToken);dom.window.localStorage.setItem('user',JSON.stringify({id:'owner',company:{id:'company-A'}}))}
 dom.window.fetch=async path=>{nativeCalls++;return path==='/api/delayed'?new Promise(resolve=>{release=resolve}):{ok:true,status:200,json:async()=>({secret:'old-body'})}};
 const retire=createBackofficeDocumentSurface({window:dom.window,document:dom.window.document,onRetire:()=>{retireCalls++;roots[1].unmount();afterTeardown()}});
 boundary=installBackofficeDocumentBoundary({window:dom.window,onInvalidated:retire,onCommitted:()=>retire('context-committed')});
 try{
  await act(async()=>{roots[0].render(React.createElement('button',{onClick:()=>oldActions++},'Old app action'));roots[1].render(React.createElement('div',null,'Sensitive legacy commerce'))});
  document.querySelector('#old-overlay button').addEventListener('click',()=>oldActions++);
  await run({dom,boundary,retire,release:()=>release,counts:()=>({retireCalls,nativeCalls,oldActions}),oldToken});
 }finally{
  boundary.dispose();await act(async()=>{roots[0].unmount();roots[1].unmount()});dom.window.close();
  for(const [key,value]of saved)value?Object.defineProperty(globalThis,key,value):delete globalThis[key];
 }
}

test('mounted document withdraws both roots and existing/late dialogs without repainting delayed data or using newer credentials',async()=>fixture(async({dom,boundary,release,counts})=>{
 const pending=dom.window.fetch('/api/delayed');
 const response=await dom.window.fetch('/api/ready');
 const newer=token('other-tab');dom.window.localStorage.setItem('token',newer);
 await act(async()=>dom.window.dispatchEvent(new dom.window.StorageEvent('storage',{key:'token'})));
 assert.equal(document.documentElement.hasAttribute('data-backoffice-document-retired'),true);
 assert.equal(document.querySelector('#commerce-root').textContent,'');
 assert.equal(dom.window.getComputedStyle(document.getElementById('root')).display,'none');
 assert.equal(dom.window.getComputedStyle(document.getElementById('old-overlay')).display,'none');
 assert.equal(document.getElementById('root').inert,true);
 assert.equal(document.querySelectorAll('[data-backoffice-session-fence]').length,1);
 assert.match(document.querySelector('[role="alert"]').textContent,/Τα δεδομένα της προηγούμενης προβολής αποσύρθηκαν/);
 document.querySelector('#root button').click();document.querySelector('#old-overlay button').click();
 const late=document.createElement('aside');late.innerHTML='<button>Late imperative action</button>';document.body.appendChild(late);late.firstChild.addEventListener('click',()=>assert.fail('late old action escaped fence'));
 assert.equal(dom.window.getComputedStyle(late).display,'none');late.firstChild.click();
 assert.equal(counts().oldActions,0);
 const calls=counts().nativeCalls;await assert.rejects(dom.window.fetch('/api/poll'),{code:'BACKOFFICE_SESSION_CHANGED'});assert.equal(counts().nativeCalls,calls);
 await assert.rejects(async()=>response.json(),{code:'BACKOFFICE_SESSION_CHANGED'});
 release()({ok:true,json:async()=>({secret:'late-old-company'})});await assert.rejects(pending,{code:'BACKOFFICE_SESSION_CHANGED'});
 assert.equal(document.body.textContent.includes('late-old-company'),false);assert.equal(dom.window.localStorage.getItem('token'),newer);
 await act(async()=>boundary.check());assert.equal(counts().retireCalls,1);
}));

for(const transition of ['login','company-switch','logout'])test(`mounted explicit ${transition} commits credentials once and retires old document until navigation`,async()=>fixture(async({dom,counts})=>{
 const expected=transition==='logout'?null:token(transition);
 const response=await dom.window.fetch('/api/ready');
 let installed;
 await act(async()=>{installed=commitBackofficeDocumentContext(()=>{if(expected)dom.window.localStorage.setItem('token',expected);else{dom.window.localStorage.removeItem('token');dom.window.localStorage.removeItem('user')}})});
 assert.equal(installed,true);assert.equal(dom.window.localStorage.getItem('token'),expected);
 assert.match(document.querySelector('[role="alert"]').textContent,/Άνοιγμα της νέας προβολής/);
 assert.equal(document.querySelector('#commerce-root').textContent,'');
 await assert.rejects(async()=>response.json(),{code:'BACKOFFICE_SESSION_CHANGED'});
 const calls=counts().nativeCalls;await assert.rejects(dom.window.fetch('/api/old-owner-write',{method:'POST'}),{code:'BACKOFFICE_SESSION_CHANGED'});assert.equal(counts().nativeCalls,calls);
 assert.throws(()=>commitBackofficeDocumentContext(()=>assert.fail('retired callback must not execute')),{code:'BACKOFFICE_SESSION_CHANGED'});
 assert.equal(dom.window.localStorage.getItem('token'),expected);assert.equal(counts().retireCalls,1);
}));

test('mounted unauthorized withdrawal preserves credentials and blocks old actions',async()=>fixture(async({dom,counts,oldToken})=>{
 await act(async()=>invalidateBackofficeDocument('unauthorized'));
 assert.match(document.querySelector('[role="alert"]').textContent,/Η συνεδρία δεν είναι πλέον ενεργή/);
 document.querySelector('#root button').click();assert.equal(counts().oldActions,0);
 assert.equal(dom.window.localStorage.getItem('token'),oldToken);
}));

test('mounted document keeps same-session ordinary renewal live',async()=>fixture(async({dom,boundary,counts,oldToken})=>{
 const payload=JSON.parse(Buffer.from(oldToken.split('.')[1],'base64url'));
 const renewed=`fixture.${Buffer.from(JSON.stringify({...payload,iat:123,exp:456})).toString('base64url')}.renewed`;
 dom.window.localStorage.setItem('token',renewed);
 await act(async()=>dom.window.dispatchEvent(new dom.window.StorageEvent('storage',{key:'token'})));
 assert.equal(boundary.check(),true);assert.equal(counts().retireCalls,0);
 assert.equal(document.querySelector('[data-backoffice-session-fence]'),null);
 assert.equal(document.querySelector('#commerce-root').textContent,'Sensitive legacy commerce');
 assert.deepEqual(await (await dom.window.fetch('/api/renewed-read')).json(),{secret:'old-body'});
 assert.equal(dom.window.localStorage.getItem('token'),renewed);
 assert.equal(counts().retireCalls,0);
}));


test('actual entry route decisions limit the document fence to default Backoffice',()=>{
 const entry=readFileSync(new URL('../../client/src/entry.jsx',import.meta.url),'utf8');
 const start=entry.indexOf('const chatMatch='),end=entry.indexOf(';',entry.indexOf('const defaultBackoffice=',start))+1;
 assert.ok(start>=0&&end>start,'actual entry routing block must exist');
 const isDefault=new Function('window',entry.slice(start,end)+';return defaultBackoffice');
 for(const pathname of ['/','/unknown-default'])assert.equal(isDefault({location:{pathname}}),true,pathname);
 for(const pathname of ['/platform-admin','/platform-admin/','/platform-admin/kat-test','/platform-admin/n40-audit','/chat','/chat/store-A','/pos/store-A','/store/store-A','/pos-inspection/store-A','/inventory/stocktake-A','/remote-assist/job-A'])assert.equal(isDefault({location:{pathname}}),false,pathname);
 assert.match(entry,/if\(defaultBackoffice\)installBackofficeDocumentBoundary\(/);
});

test('actual mounted App Login commits through installed document boundary before any new-context request',async()=>{
 const {build}=await import('esbuild'),{createRequire}=await import('node:module'),{fileURLToPath}=await import('node:url'),path=await import('node:path');
 const filename=fileURLToPath(new URL('../../client/src/main.jsx',import.meta.url));
 const source=readFileSync(filename,'utf8').replace('createRoot(document.getElementById("root")).render(<App/>);','export {App}; export {installBackofficeDocumentBoundary} from "./utils/backofficeDocumentBoundary.mjs";');
 const compiled=await build({stdin:{contents:source,resolveDir:path.dirname(filename),loader:'jsx'},bundle:true,write:false,platform:'node',format:'cjs',external:['react','react-dom','react-dom/client','react/jsx-runtime'],loader:{'.css':'empty'},plugins:[{name:'unrelated-leaf-panels',setup(b){b.onLoad({filter:/\.jsx$/},()=>({contents:'export default function Panel(){return null}',loader:'jsx'}))}}]});
 const mod={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);
 const dom=new JSDOM('<div id="root"></div><div id="commerce-root">Old commerce surface</div>',{url:'https://isolated.invalid/'});
 // Navigation is intentionally not implemented by JSDOM; the synchronous
 // credentials/fence/no-new-request assertions run before that browser handoff.
 dom.virtualConsole.removeAllListeners('jsdomError');
 const keys=['window','document','navigator','HTMLElement','Event','CustomEvent','MutationObserver','localStorage','sessionStorage','fetch','IS_REACT_ACT_ENVIRONMENT'],saved=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
 const root=createRoot(document.getElementById('root')),calls=[],finalUser={id:'owner',role:'OWNER',company:{id:'company-B',name:'New company'}};
 dom.window.fetch=async(url,options={})=>{calls.push({url,method:options.method||'GET',authorization:options.headers?.Authorization});return {ok:true,status:200,json:async()=>({token:token('accepted-login','company-B'),user:finalUser})}};
 const retire=createBackofficeDocumentSurface({window:dom.window,document:dom.window.document});
 const boundary=mod.exports.installBackofficeDocumentBoundary({window:dom.window,onInvalidated:retire,onCommitted:()=>retire('context-committed')});
 globalThis.fetch=(...args)=>dom.window.fetch(...args);
 try{
  await act(async()=>root.render(React.createElement(mod.exports.App)));
  assert.ok(document.querySelector('form.login-card'));
  await act(async()=>document.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(localStorage.getItem('token'),token('accepted-login','company-B'));assert.deepEqual(JSON.parse(localStorage.getItem('user')),finalUser);
  assert.deepEqual(calls.map(({url,method})=>({url,method})),[{url:'/api/auth/login',method:'POST'}]);
  assert.match(document.querySelector('[data-backoffice-session-fence]').textContent,/Άνοιγμα της νέας προβολής/);
  assert.equal(dom.window.getComputedStyle(document.getElementById('commerce-root')).display,'none');
  await assert.rejects(dom.window.fetch('/api/new-context-read'),{code:'BACKOFFICE_SESSION_CHANGED'});assert.equal(calls.length,1);
 }finally{boundary.dispose();await act(async()=>root.unmount());dom.window.close();for(const [key,value]of saved)value?Object.defineProperty(globalThis,key,value):delete globalThis[key]}
});


test('retirement withdraws open native dialogs and focuses keyboard recovery after root teardown',async()=>fixture(async({dom,retire})=>{
 const oldButton=document.querySelector('#root button');
 oldButton.focus();assert.equal(document.activeElement,oldButton);
 const dialog=document.createElement('dialog');dialog.setAttribute('open','');dialog.innerHTML='<button>Old native modal action</button>';document.body.appendChild(dialog);
 // DOM withdrawal is asserted directly: JSDOM does not implement a browser's
 // native modal top layer or inert focus navigation.
 const nativeClose=document.createElement('dialog');nativeClose.setAttribute('open','');let closes=0;nativeClose.close=()=>{closes++;nativeClose.removeAttribute('open')};document.body.appendChild(nativeClose);
 await act(async()=>retire('context-changed'));
 assert.equal(closes,1);assert.equal(nativeClose.isConnected,true);assert.equal(nativeClose.hasAttribute('open'),false);
 assert.equal(dialog.isConnected,false);assert.equal(document.querySelector('dialog[open]'),null);
 const recovery=document.querySelector('[data-backoffice-session-fence] button');
 assert.equal(document.activeElement,recovery);
 const insideTab=new dom.window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});recovery.dispatchEvent(insideTab);assert.equal(insideTab.defaultPrevented,false);
 const outsideTab=new dom.window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});oldButton.dispatchEvent(outsideTab);assert.equal(outsideTab.defaultPrevented,true);
 assert.equal(document.activeElement,recovery);
},{afterTeardown:()=>document.querySelector('#root button').focus()}));
