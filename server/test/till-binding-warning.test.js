import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {readTillBinding} from '../src/lib/till-binding.js';

const user=(extra={})=>({tokenType:'STORE_OPERATOR',companyId:'c',storeId:'s',terminalId:null,terminalPos:'MAIN',...extra});
const db=(tills,table='StoreFiscalDevice')=>({calls:0,async $queryRaw(strings,...values){this.calls++;if(strings.join('').includes('to_regclass'))return [{name:table}];assert.deepEqual(values,['c','s']);return tills.map(terminalPos=>({terminalPos}))}});
test('warns only when an unbound till would miss the store fiscal device',async()=>{
  assert.deepEqual(await readTillBinding(db(['PSYCHIKO-POS-01']),user()),{warn:true,terminalPos:'MAIN',expected:['PSYCHIKO-POS-01']});
  assert.equal((await readTillBinding(db(['POS-1']),user({terminalPos:null}))).warn,true);
  assert.equal((await readTillBinding(db(['MAIN']),user())).warn,false,'the device is on this very till');
  assert.equal((await readTillBinding(db(['POS-1']),user({terminalPos:'pos-1 '}))).warn,false);
  assert.equal((await readTillBinding(db([]),user())).warn,false,'a store without a fiscal device');
  assert.equal((await readTillBinding(db(['POS-1'],null),user())).warn,false);
  const bound=db(['POS-1']);assert.equal((await readTillBinding(bound,user({terminalId:'t',terminalPos:'POS-2'}))).warn,false,'an installed second till');assert.equal(bound.calls,0);
  assert.equal((await readTillBinding(db(['POS-1']),{tokenType:'BACKOFFICE_USER'})).warn,false);
});
async function mount(name){
  const out=await build({entryPoints:[fileURLToPath(new URL(`../../client/src/components/store/${name}.jsx`,import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom','react/jsx-runtime'],loader:{'.css':'empty'}}),m={exports:{}};
  new Function('require','module','exports',out.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);return m.exports.default;
}
test('till shows the warning, can dismiss it on the sales screen, and a failed check stays silent',async()=>{
  const Warning=await mount('TillBindingWarning'),dom=new JSDOM('<div id="root"></div>'),keys=['window','document','navigator','IS_REACT_ACT_ENVIRONMENT'],saved=keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]);
  for(const [key,value] of [['window',dom.window],['document',dom.window.document],['navigator',dom.window.navigator],['IS_REACT_ACT_ENVIRONMENT',true]])Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
  const React=(await import('react')).default,{createRoot}=await import('react-dom/client'),root=createRoot(document.getElementById('root'));
  const show=(api,props={})=>React.act(async()=>root.render(React.createElement(Warning,{api,storeId:'s',...props}))),alert=()=>document.querySelector('[role=alert]');
  const warned=async path=>{assert.equal(path,'/api/operators/terminal-binding');return {warn:true,terminalPos:'MAIN',expected:['POS-1']}};
  try{
    await show(warned);assert.match(alert().textContent,/δεν είναι συνδεδεμένος με ταμείο.*«MAIN».*«POS-1».*Κλείσε πρώτα τη βάρδια/);
    await React.act(async()=>alert().querySelector('button').click());assert.equal(alert(),null);
    await show(async path=>warned(path),{inline:true});assert.match(alert().textContent,/Μην ανοίξεις βάρδια εδώ/);assert.equal(alert().querySelector('button'),null);
    await show(async()=>({warn:false}));assert.equal(alert(),null);
    await show(async()=>{throw Error('offline')});assert.equal(alert(),null);
  }finally{await React.act(async()=>root.unmount());dom.window.close();for(const [key,value] of saved)value?Object.defineProperty(globalThis,key,value):delete globalThis[key]}
});
test('a refused till stops asking for remote support every 15 seconds',async()=>{
  const {readFile}=await import('node:fs/promises');
  const source=await readFile(new URL('../../client/src/components/store/PosRemoteSupport.jsx',import.meta.url),'utf8');
  assert.match(source,/e\?\.status===403\?300000:15000/);
});
