import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createAlertClock,nextAlert} from '../../client/src/components/store/pos-alert-sounds.js';

test('each job rings at once, repeats at its own rhythm and stops at zero',()=>{
  const clock=createAlertClock(),at=(now,counts,extra)=>nextAlert(clock,counts,{now,...extra}),min=60_000,t=1e9;
  assert.equal(at(t,{chat:1,barcode:2,labels:3}),'chat');
  assert.equal(at(t+1,{chat:1,barcode:2,labels:3}),'barcode');
  assert.equal(at(t+2,{chat:1,barcode:2,labels:3}),'labels');
  assert.equal(at(t+3,{chat:1,barcode:2,labels:3}),null);
  assert.equal(at(t+min,{chat:1,barcode:2,labels:3}),'chat');
  assert.equal(at(t+2*min,{chat:0,barcode:2,labels:3}),null);
  assert.equal(at(t+15*min+1,{chat:0,barcode:1,labels:3}),'barcode');
  assert.equal(at(t+60*min,{chat:0,barcode:0,labels:0}),null);
  assert.equal(at(t+61*min,{chat:0,barcode:1,labels:0}),'barcode');
});
test('unknown counts, mute and open windows stay silent without losing the job',()=>{
  const clock=createAlertClock(),t=1e9,barcode=2;
  assert.equal(nextAlert(clock,{barcode},{now:t,muted:true}),null);
  assert.equal(nextAlert(clock,{barcode},{now:t,blocked:{barcode:true}}),null);
  assert.equal(nextAlert(clock,{barcode},{now:t}),'barcode');
  assert.equal(nextAlert(clock,{barcode:null},{now:t+1000}),null);
  assert.equal(nextAlert(clock,{barcode},{now:t+2000}),null,'an offline minute does not ring again');
  const chat=createAlertClock(),open={chat:'repeat'};
  assert.equal(nextAlert(chat,{chat:1},{now:t,blocked:open}),'chat');
  assert.equal(nextAlert(chat,{chat:1},{now:t+9e6,blocked:open}),null);
  assert.equal(nextAlert(chat,{chat:2},{now:t+9e6,blocked:open}),'chat');
});
test('mounted till control polls its own store, rings, mutes for an hour and disappears when done',async()=>{
  const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','localStorage','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT','setInterval'];
  const previous=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)])),ticks=new Set();
  for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:k==='setInterval'?fn=>{ticks.add(fn);return setTimeout(()=>{},0)}:dom.window[k]});
  const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React,root=createRoot(document.querySelector('#root'));
  try{
    const compiled=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/store/PosAlertSounds.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react'],loader:{'.css':'empty'}});
    const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);
    let unread=1,ready=false;const rung=[],paths=[],api=async path=>{paths.push(path);return{storeId:'A',count:unread}},play=kind=>rung.push(kind),isReady=()=>ready;
    const render=async props=>act(async()=>{root.render(React.createElement(m.exports.default,{api,storeId:'A',play,ready:isReady,barcodeCount:0,labelCount:0,...props}));await new Promise(r=>setTimeout(r,5))});
    const tick=async()=>act(async()=>{[...ticks].at(-1)()});
    await render({});assert.deepEqual(paths,['/api/store-chat/stores/A/unread']);
    await tick();assert.deepEqual(rung,[],'silent until the browser allows sound');
    ready=true;await tick();await tick();assert.deepEqual(rung,['chat']);
    await act(async()=>{document.querySelector('button').dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true}))});
    assert.equal(document.querySelector('button').getAttribute('aria-pressed'),'true');
    await render({labelCount:4});await tick();assert.deepEqual(rung,['chat']);
    await act(async()=>{document.querySelector('button').dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true}))});
    await tick();assert.deepEqual(rung,['chat','labels']);
    unread=0;await render({chatSignal:{}});await tick();assert.equal(document.querySelector('button'),null);
  }finally{await act(async()=>root.unmount());for(const[k,d]of previous)d?Object.defineProperty(globalThis,k,d):delete globalThis[k];dom.window.close()}
});
