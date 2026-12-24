import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

async function load(file){
 const compiled=await build({entryPoints:[fileURLToPath(new URL(file,import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react'],loader:{'.css':'empty'}});
 const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);return m.exports;
}
async function withDom(run){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','localStorage','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'];
 const previous=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
 try{return await run(dom)}finally{dom.window.close();for(const [k,d] of previous)d?Object.defineProperty(globalThis,k,d):delete globalThis[k]}
}
test('one beep for new camera messages, none for a message already shown',()=>withDom(async()=>{
 const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React,root=createRoot(document.querySelector('#root'));
 const {default:CameraZoneAlerts}=await load('../../client/src/components/store/CameraZoneAlerts.jsx');
 const beeps=[];let alerts=[{id:'a',cameraName:'ΨΥΓΕΙΑ'},{id:'b',cameraName:'ΣΟΚΟΛΑΤΕΣ'}],polls=0;
 const api=async()=>{polls++;return {enabled:true,alerts}};
 try{
  await act(async()=>{root.render(React.createElement(CameraZoneAlerts,{api,storeId:'s',beep:id=>beeps.push(id)}));await new Promise(r=>setTimeout(r,20))});
  assert.match(document.body.textContent,/ΨΥΓΕΙΑ.*ΣΟΚΟΛΑΤΕΣ/);assert.deepEqual(beeps,['s']);
  await act(async()=>{await new Promise(r=>setTimeout(r,3100))});
  assert.equal(polls,2);assert.deepEqual(beeps,['s']);
 }finally{await act(async()=>root.unmount())}
}));
test('the beep follows the POS mute, waits for the first click and never throws',()=>withDom(async dom=>{
 const sounds=await load('../../client/src/components/store/pos-alert-sounds.js');
 assert.equal(sounds.playCameraBeep('s'),false,'no sound device');
 let started=0,state='suspended';const param={setValueAtTime(){},exponentialRampToValueAtTime(){}};
 dom.window.AudioContext=class{get state(){return state}currentTime=0;destination={};resume(){return Promise.resolve()}
  createOscillator(){return {frequency:{},connect(){},start(){started++},stop(){}}}createGain(){return {gain:param,connect(){}}}};
 assert.equal(sounds.playCameraBeep('s'),false,'before the first click');
 state='running';assert.equal(sounds.playCameraBeep('s'),true);assert.equal(started,1);
 sounds.setMuted('s',Date.now()+60_000);assert.equal(sounds.playCameraBeep('s'),false);assert.equal(started,1);
}));
