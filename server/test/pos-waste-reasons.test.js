import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';

test('mounted POS waste submits directly without destruction reasons, posts once and preserves cart on failure or stale permission',{timeout:30000},async()=>{
 const compiled=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/store/StorePosPanel.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom','react-dom/client','react/jsx-runtime','pdfjs-dist/build/pdf.worker.min.mjs?url','pdfjs-dist/build/pdf.mjs'],loader:{'.css':'empty'},logOverride:{'empty-import-meta':'silent'},logLevel:'silent'});
 const module={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'});
 const keys=['window','document','navigator','HTMLElement','localStorage','sessionStorage','Event','MutationObserver','fetch','IS_REACT_ACT_ENVIRONMENT'],saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:key==='fetch'?async()=>({ok:true}):dom.window[key]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),root=createRoot(document.getElementById('root'));
 const calls=[],product={id:'p',sku:'1',name:'Synthetic coffee',salePrice:2,barcodes:[]};let rejectNext=false;
 const api=async(path,options={})=>{
  calls.push({path,options});
  if(path.endsWith('/waste')){if(rejectNext){rejectNext=false;throw Error('rejected synthetic waste')}return {total:2}}
  if(path.endsWith('/ftext-cash/capability'))return {storeId:path.split('/')[4],configured:false};
  if(path==='/api/store-pos/stores/A')return {products:[product],layoutVersion:11,layout:{quickKeys:[{id:'p',label:product.name,productQuery:'1',visible:true}],categories:[]},access:{closeWithoutPrint:true}};
  if(path.endsWith('/table-service')||path==='/api/netlink/status')throw Error('disabled');
  if(path.endsWith('/online-radio'))return {stations:[],state:{}};
  return {rows:[],items:[],offers:[],requests:[]};
 };
 const actor={id:'actor',fullName:'Synthetic'},store={id:'A',name:'A'};
 const render=async allowed=>React.act(async()=>root.render(React.createElement(module.exports.default,{api,store,operator:actor,runtimeAccess:{cash:true,cards:true,closeWithoutPrint:allowed}})));
 const button=text=>[...document.querySelectorAll('button')].find(el=>el.textContent===text);
 const click=async el=>{assert.ok(el);await React.act(async()=>el.click())};
 const writes=()=>calls.filter(call=>call.path.endsWith('/waste'));
 const add=()=>click(document.querySelector('.standard-quick button:not(:disabled)'));
 try{
  await render(true);await add();
  const initial=button('Φύρα');assert.ok(initial);assert.ok(button('Κλείσιμο χωρίς Εκτύπωση'));
  await React.act(async()=>{initial.click();initial.click()});
  assert.equal(writes().length,1);
  assert.deepEqual(JSON.parse(writes()[0].options.body),{items:[{productId:'p',quantity:1}],note:null,kind:'WASTE'});
  assert.equal(document.querySelectorAll('.standard-line').length,0);
  assert.equal(document.querySelector('[aria-label="Αιτία φύρας"]'),null);
  for(const reason of ['Λήξη','Φθορά','Λάθος παρασκευή'])assert.equal(button(reason),undefined,'Destruction reasons must not be offered by waste');
  await add();rejectNext=true;await click(button('Φύρα'));
  assert.equal(writes().length,2);assert.equal(document.querySelectorAll('.standard-line').length,1);assert.match(document.querySelector('.store-pos-alert.error').textContent,/rejected/);
  assert.deepEqual(JSON.parse(writes()[1].options.body),{items:[{productId:'p',quantity:1}],note:null,kind:'WASTE'});
  const old=button('Φύρα'),oldHandler=old[Object.keys(old).find(key=>key.startsWith('__reactProps$'))].onClick;
  await render(false);assert.equal(button('Φύρα'),undefined);await React.act(async()=>oldHandler());assert.equal(writes().length,2);
  await render(true);await React.act(async()=>oldHandler());assert.equal(writes().length,2);
  assert.equal(document.querySelectorAll('.standard-line').length,1);await click(button('Φύρα'));assert.equal(writes().length,3);assert.equal(document.querySelectorAll('.standard-line').length,0);
  assert.equal(calls.some(call=>/\/consumption$|\/checkout$|rbs-capdriver-v1$/.test(call.path)&&call.options.method==='POST'),false);
 }finally{await React.act(async()=>root.unmount());dom.window.close();for(const [key,value]of saved)value?Object.defineProperty(globalThis,key,value):delete globalThis[key]}
});
