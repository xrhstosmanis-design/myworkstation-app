import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';

test('POS price checker notice asks rarely after a refusal and normally otherwise',async()=>{
 const built=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/store/PosPriceCheckerNotice.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',packages:'external',loader:{'.css':'empty'}});
 const m={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);const Notice=m.exports.default;
 const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'https://isolated.invalid',pretendToBeVisual:true});
 const keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'],old=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
 const realNow=Date.now;let clock=realNow(),tickers=new Set(),calls=0,answer;Date.now=()=>clock;
 dom.window.setInterval=(fn,ms)=>{assert.equal(ms,60000);tickers.add(fn);return fn};dom.window.clearInterval=fn=>tickers.delete(fn);
 const React=await import('react'),{act}=React,{createRoot}=await import('react-dom/client'),root=createRoot(document.getElementById('root'));
 const api=async()=>{calls++;return answer()},refuse=status=>()=>{throw Object.assign(Error(String(status)),{status})};
 const data=()=>({storeId:'a',reprint:2,placement:0,review:0,catalog:0,fridges:0,fridgeReview:0,catalogReady:true,catalogHasMore:false});
 const minutes=async n=>{for(let i=0;i<n;i++){clock+=60000;await act(async()=>{for(const fn of tickers)fn()})}};
 const show=id=>act(async()=>root.render(React.createElement(Notice,{key:id,api,storeId:id})));
 try{
  for(const status of [403,404]){
   calls=0;answer=refuse(status);await show(`denied${status}`);assert.equal(calls,1);
   await minutes(29);await act(async()=>document.dispatchEvent(new dom.window.Event('visibilitychange')));
   assert.equal(calls,1);assert.equal(document.querySelector('button'),null);
   await minutes(1);assert.equal(calls,2);
  }
  // Module enabled later: the notice appears at the next check.
  answer=refuse(403);await show('later');calls=0;answer=()=>({...data(),storeId:'later'});await minutes(30);
  assert.equal(calls,1);assert.match(document.body.textContent,/Price Checker/);
  // A store that uses it keeps the one-minute refresh, also through temporary failures.
  calls=0;answer=data;await show('a');assert.match(document.body.textContent,/Price Checker 2/);
  await minutes(3);assert.equal(calls,4);
  answer=refuse(503);await minutes(2);assert.equal(calls,6);assert.match(document.body.textContent,/δεν είναι προσωρινά διαθέσιμος/);
  answer=refuse(401);await minutes(2);assert.equal(calls,8);
 }finally{
  await act(async()=>root.unmount());assert.equal(tickers.size,0);Date.now=realNow;
  for(const[k,d]of old)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];
  dom.window.close();
 }
});
