import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
test('actual standalone invoice approval cancels negative margin without stock POST and fences late store response',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),w=dom.window,keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'],before=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:w[k]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React;
 const out=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/commerce/AiReaderPanel.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',loader:{'.css':'empty'},external:['react','react-dom','react-dom/client','react/jsx-runtime']});
 const module={exports:{}};new Function('require','module','exports',out.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
 const calls=[],prompts=[],job={id:'job',filename:'invoice',status:'AWAITING_APPROVAL',canApproveStandaloneDraft:true,purchaseDocumentId:'doc'},warnings=[{name:'Νερό',sku:'N',margin:-10}];let allowed=false,wrong=false,hold=false,release;
 w.confirm=text=>{prompts.push(text);return text.includes('αρνητικό')?allowed:true};
 const api=async(path,opts={})=>{calls.push({path,...opts});if(path.includes('margin-warnings')){if(hold)return new Promise(r=>{release=r});return {documentId:'doc',storeId:wrong?'other':'s',marginWarnings:warnings}}if(path.endsWith('/approve'))return {ok:true};if(path.includes('ai-reader/jobs?'))return [job];return []};
 const root=createRoot(document.getElementById('root')),render=storeId=>act(async()=>{root.render(React.createElement(module.exports.default,{api,storeId,companyId:'c'}));await new Promise(r=>setTimeout(r,15))}),approve=()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Έγκριση αποθήκης'),click=()=>act(async()=>{assert.ok(approve());approve().click();await new Promise(r=>setTimeout(r,15))}),posts=()=>calls.filter(c=>c.method==='POST');
 try{
  await render('s');await click();assert.equal(posts().length,0);assert.ok(prompts.some(p=>p.includes('Νερό')));
  allowed=true;wrong=true;await click();assert.equal(posts().length,0);assert.match(document.querySelector('[role="alert"]').textContent,/Δεν επιβεβαιώθηκε/);
  wrong=false;await click();assert.equal(posts().length,1);assert.deepEqual(JSON.parse(posts()[0].body),{expectedStoreId:'s'});
  hold=true;await click();await render('other');await act(async()=>release({documentId:'doc',storeId:'s',marginWarnings:warnings}));assert.equal(posts().length,1);
 }finally{await act(async()=>root.unmount());w.close();for(const [key,value] of before){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key]}}
});
