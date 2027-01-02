import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

test('POS camera clips: list, one request per tap, playback, offline and close',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'];
 const previous=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
 try{
  const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React,root=createRoot(document.querySelector('#root'));
  const compiled=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/store/PosCameraClips.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom'],loader:{'.css':'empty'}});
  const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);
  const calls=[],media=[];let denied=true,answers=[];
  const api=async(path,options={})=>{calls.push(`${options.method||'GET'} ${path}`);if(path.endsWith('/camera-clips')){if(denied)throw Object.assign(new Error('Δεν έχετε δικαίωμα για αυτή τη λειτουργία.'),{status:403});return {clips:[{id:'e1',eventAt:'2026-12-24T09:25:58Z',cameraName:'ΨΥΓΕΙΑ'}]}}return {state:answers.shift()}};
  const wait=ms=>act(async()=>{await new Promise(r=>setTimeout(r,ms))}),button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(text)),click=async text=>{await act(async()=>button(text).click());await wait(60)};
  const show=async key=>{await act(async()=>root.render(React.createElement(m.exports.default,{key,api,storeId:'s',pollMs:5,media:async path=>{media.push(path);return 'blob:clip'}})));await wait(10)};
  await show('pos');assert.equal(calls.length,0);await click('Κάμερες');
  assert.match(document.querySelector('[role=alert]').textContent,/Δεν έχετε δικαίωμα για αυτή τη λειτουργία/);assert.equal(document.querySelector('ul'),null);
  await click('Κλείσιμο');denied=false;await click('Κάμερες');assert.match(document.body.textContent,/11:25:58 ΨΥΓΕΙΑ/);
  calls.length=0;answers=['WAITING','WAITING','READY'];await click('ΨΥΓΕΙΑ');
  assert.equal(calls.filter(c=>c.startsWith('POST')).length,1);assert.deepEqual(media,['/api/store-pos/stores/s/camera-clips/e1/media']);
  assert.equal(document.querySelector('video').getAttribute('src'),'blob:clip');
  answers=['OFFLINE'];await click('ΨΥΓΕΙΑ');assert.match(document.body.textContent,/δεν είναι συνδεδεμένες/);assert.equal(document.querySelector('video'),null);
  answers=['FAILED'];await click('ΨΥΓΕΙΑ');assert.match(document.body.textContent,/Πάτησέ το ξανά/);
  await click('Κλείσιμο');assert.equal(document.querySelector('[role=dialog]'),null);
  await act(async()=>root.unmount());
 }finally{dom.window.close();for(const [k,d] of previous)d?Object.defineProperty(globalThis,k,d):delete globalThis[k]}
});
test('every POS clip route needs a store operator session and never trusts the request for its scope',async()=>{
 const source=await readFile(new URL('../src/routes/store-pos.js',import.meta.url),'utf8'),routes=source.split('\n').filter(line=>/^router\.\w+\("\/stores\/:storeId\/camera-clips/.test(line));
 assert.equal(routes.length,4);assert.equal((source.match(/await cameraClipScope\(req\)/g)||[]).length,6,'four clip routes and two live routes');
 assert.match(source,/tokenType!=="STORE_OPERATOR"[^\n]*\n\s*assertStore\(req,req\.params\.storeId\);\n\s*await requireCameraClipAccess\([^\n]*\n\s*return \{companyId:req\.user\.companyId/);
});
test('clips stay closed without the operator permission, the paid module or a valid licence',async()=>{
 const source=(await readFile(new URL('../src/services/camera-clip-access.js',import.meta.url),'utf8')).replace(/^import .*$/gm,'').replace(/export /g,'');
 const enabled=(company,store)=>store?.configured?store.active:company;
 const check=new Function('prisma','companyModuleState','storeModuleOverride','effectiveModuleEnabled',source+';return requireCameraClipAccess')(null,null,null,enabled);
 const run=(allowed,state,override={configured:false})=>check({companyId:'c',storeId:'s',operatorId:'o'},{db:{$queryRaw:async()=>allowed===undefined?[]:[{allowed}]},moduleState:async()=>state,override:async()=>override});
 const paid={licenseAllowed:true,activeModules:['VIDEO_EVENTS']};
 await run(true,paid);await run(true,{licenseAllowed:true,activeModules:[]},{configured:true,active:true});
 for(const [allowed,state,override] of [[undefined,paid],[false,paid],[null,paid],[true,null],[true,{licenseAllowed:false,activeModules:['VIDEO_EVENTS']}],[true,{licenseAllowed:true,activeModules:[]}],[true,paid,{configured:true,active:false}]])
  await assert.rejects(run(allowed,state,override),error=>error.status===403&&/Δεν έχετε δικαίωμα/.test(error.message));
});
