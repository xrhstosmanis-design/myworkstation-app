import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

async function load(file){
 const compiled=await build({entryPoints:[fileURLToPath(new URL(file,import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom']});
 const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);return m.exports;
}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const popup=()=>{const dom=new JSDOM('',{url:'https://isolated.invalid'}),target={document:dom.window.document,closed:false,focused:0,focus(){this.focused++},close(){this.closed=true}};return target};
const labels=target=>[...target.document.querySelectorAll('figcaption')].map(x=>x.textContent);

test('the window opens on the other screen and up to nine cameras share it',async()=>{
 const {pickSecondScreen,screenFeatures,gridColumns,openSecondScreen}=await load('../../client/src/components/store/live-camera-screen.js');
 const first={left:0,top:0,width:1920,height:1080,isPrimary:true},second={left:1920,top:0,width:1280,height:1024,availHeight:984,isPrimary:false};
 assert.equal(pickSecondScreen([first,second],{left:100,top:100}),second);assert.equal(pickSecondScreen([first,second],{left:2000,top:10}),first);assert.equal(pickSecondScreen([first],{left:5,top:5}),null);
 assert.equal(screenFeatures(second),'popup,left=1920,top=0,width=1280,height=984');
 assert.deepEqual([1,2,3,4,5,6,9].map(gridColumns),[1,2,2,2,3,3,3]);
 const opened=[],win={screenX:0,screenY:0,getScreenDetails:async()=>({screens:[first,second]}),open:(...args)=>{opened.push(args);return 'w'}};
 assert.equal(await openSecondScreen(win),'w');assert.match(opened[0][2],/left=1920/);
 win.getScreenDetails=async()=>{throw Error('denied')};await openSecondScreen(win);assert.equal(opened[1][2],'popup,width=960,height=600');
});

test('cameras with movement open together, leave when it ends and nothing stays after sign-out',async()=>{
 const {createLiveScreen}=await load('../../client/src/components/store/live-camera-screen.js');
 const target=popup(),made=[],gone=[],requests=[];let cameras=[],status=200,keys=0,frame=0;
 const fetcher=async(url,options)=>{requests.push([url,options.headers['X-MWS-Live']]);
  if(url.endsWith('/live'))return {status,ok:status===200,json:async()=>({cameras})};
  return {status:200,blob:async()=>({}),headers:{get:()=>String(++frame)}}};
 const screen=createLiveScreen({target,access:async()=>({ready:true,key:`k${++keys}`}),fetcher:async(...a)=>{await pause(3);return fetcher(...a)},urls:{createObjectURL:()=>{made.push(1);return `blob:${made.length}`},revokeObjectURL:url=>gone.push(url)},pollMs:10,retryMs:10});
 screen.start();await pause(60);assert.match(target.document.body.textContent,/Αναμονή για κίνηση/);
 cameras=[{key:'1',name:'ΠΑΓΩΤΑ'}];await pause(60);assert.deepEqual(labels(target),['ΠΑΓΩΤΑ']);assert.match(target.document.querySelector('img').src,/^blob:/);assert.doesNotMatch(target.document.body.textContent,/Αναμονή/);
 cameras=['1','2','3','4','5','6'].map(key=>({key,name:`Κ${key}`}));await pause(80);
 assert.equal(labels(target).length,6);assert.match(target.document.querySelector('main').style.gridTemplateColumns,/repeat\(3/);assert.ok([...target.document.querySelectorAll('img')].every(image=>image.src.startsWith('blob:')));
 cameras=[{key:'4',name:'Κ4'}];await pause(60);assert.deepEqual(labels(target),['Κ4']);assert.ok(gone.length>=5,'pictures are released');
 status=401;await pause(60);status=200;await pause(60);assert.ok(keys>=2,'a new day takes a new key');assert.ok(requests.every(([url])=>url.startsWith('http://127.0.0.1:17862/')));
 screen.stop();await pause(30);assert.equal(labels(target).length,0);assert.match(target.document.body.textContent,/Συνδέσου στο ταμείο/);
 const quiet=requests.length;await pause(50);assert.equal(requests.length,quiet,'no requests after sign-out');
 target.closed=true;assert.equal(screen.closed,true);
});

test('the camera program missing from this PC is said plainly and is asked again',async()=>{
 const {createLiveScreen}=await load('../../client/src/components/store/live-camera-screen.js');
 const target=popup();let tries=0;
 const screen=createLiveScreen({target,access:async()=>({ready:true,key:'k'}),fetcher:async()=>{tries++;throw TypeError('Failed to fetch')},pollMs:5,retryMs:10});
 screen.start();await pause(70);assert.match(target.document.body.textContent,/Δεν απαντά το πρόγραμμα καμερών σε αυτό το PC/);assert.ok(tries>1);screen.stop();
});

test('the button needs permission and a live store, and the window survives the next operator',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'];
 const previous=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
 try{
  const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React,root=createRoot(document.querySelector('#root'));
  const {default:PosLiveCameras}=await load('../../client/src/components/store/PosLiveCameras.jsx');
  const events=[],fake={closed:false,start:access=>events.push(access?'resume':'start'),stop:()=>events.push('stop'),focus:()=>events.push('focus'),close(){this.closed=true}};
  let answer=async()=>({ready:true}),opens=0,blocked=true;const wait=ms=>act(async()=>{await pause(ms)}),button=()=>document.querySelector('button');
  const show=async key=>{await act(async()=>root.render(React.createElement(PosLiveCameras,{key,api:async()=>answer(),storeId:'s',checkMs:10_000,open:async()=>{opens++;return blocked?null:{}},create:()=>fake})));await wait(10)};
  answer=async()=>{throw Object.assign(Error('Δεν έχετε δικαίωμα'),{status:403})};await show('a');assert.equal(button(),null);
  answer=async()=>({ready:false});await show('b');assert.equal(button(),null);
  answer=async()=>({ready:true});await show('c');assert.match(button().textContent,/Οθόνη καμερών/);
  await act(async()=>button().click());assert.match(document.querySelector('[role=alert]').textContent,/Πάτησέ το ξανά/);
  blocked=false;await act(async()=>button().click());assert.match(button().textContent,/ανοιχτή/);assert.deepEqual(events,['start']);
  await act(async()=>button().click());assert.equal(opens,2);assert.deepEqual(events,['start','focus']);
  await show('d');assert.deepEqual(events,['start','focus','stop','resume']);assert.match(button().textContent,/ανοιχτή/);
  fake.closed=true;await wait(1100);assert.doesNotMatch(button().textContent,/ανοιχτή/,'closed window can open again');
  await act(async()=>root.unmount());
 }finally{dom.window.close();for(const [k,d] of previous)d?Object.defineProperty(globalThis,k,d):delete globalThis[k]}
});

test('the day key belongs to one store and one PC, and both routes check the operator',async()=>{
 process.env.JWT_SECRET??='test-secret';
 const source=(await readFile(new URL('../src/services/camera-live.js',import.meta.url),'utf8')).replace(/^import .*$/gm,'').replace(/export /g,'');
 const crypto=(await import('node:crypto')).default,{cameraLiveKey}=new Function('crypto','prisma',source+';return {cameraLiveKey}')(crypto,null);
 const at={companyId:'c',storeId:'s',cloudDeviceId:'d'},now=new Date('2027-01-02T10:00:00Z'),options={now,secret:'x'},key=cameraLiveKey(at,options);
 assert.match(key,/^[a-f0-9]{64}$/);assert.equal(cameraLiveKey(at,{...options,now:new Date('2027-01-02T23:59:00Z')}),key);
 for(const other of [{...at,storeId:'t'},{...at,companyId:'z'},{...at,cloudDeviceId:'e'}])assert.notEqual(cameraLiveKey(other,options),key);
 assert.notEqual(cameraLiveKey(at,{...options,now:new Date('2027-01-03T00:00:01Z')}),key);assert.throws(()=>cameraLiveKey({...at,cloudDeviceId:null},options));
 const routes=(await readFile(new URL('../src/routes/store-pos.js',import.meta.url),'utf8')).split('\n').filter(line=>/^router\.\w+\("\/stores\/:storeId\/camera-live"/.test(line));
 assert.equal(routes.length,2);assert.ok(routes.every(line=>line.includes('await cameraClipScope(req)')));
});
