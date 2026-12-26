import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {isFixedRbsStore} from '../src/rbs-capdriver-v1.js';

test('stores that already print keep their reviewed profile; every other store needs its own confirmation',()=>{
 const own=(companyId,storeId)=>({companyId,storeId,storeCompanyId:companyId});
 for(const scope of [own('pilot-company','kat-store'),own('cmulmjjoa000oqlbfyi0h53ju','cmulmjjoc000qqlbf2bn2ifj0'),own('cmw0pwyvl000sokg2fnbt5xnk','cmw0pwyvo000uokg2jrjm1p0c'),own('cmwqvuxru001gs8g43mop69tt','cmwqvuxrx001is8g4uqlyzwg2'),own('cmwxd35ec000oq8frt6gckxi4','cmwxd35fi000qq8frsb1jl3cq')])assert.equal(isFixedRbsStore(scope),true,scope.storeId);
 for(const scope of [own('cmvgtyt64000vh7gt7vfad3h5','cmvgtyt6d000zh7gtbsp1en3p'),own('new','new'),{},undefined])assert.equal(isFixedRbsStore(scope),false);
});
test('checkout passes the confirmed departments and a rename never expires them',async()=>{
 const pos=await readFile(new URL('../src/routes/store-pos.js',import.meta.url),'utf8'),vat=await readFile(new URL('../src/routes/management-vat-departments.js',import.meta.url),'utf8'),staff=await readFile(new URL('../src/services/backoffice-staff-company-vat.js',import.meta.url),'utf8');
 assert.match(pos,/confirmedRbsDepartments\(tx,\{companyId:req\.user\.companyId,storeId:store\.id,storeCompanyId:store\.companyId,settings\}\)/);
 assert.match(pos,/confirmedDepartments:settings\?\.confirmedDepartments/);
 assert.match(vat,/THEN "updatedAt" ELSE clock_timestamp\(\) END/);
 assert.match(staff,/SET "description"=\$\{body\.description\} WHERE/);
});
test('settings screen: number, new department, confirmation, stale warning and fixed store',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'];
 const previous=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
 try{
  const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React,root=createRoot(document.querySelector('#root'));
  const compiled=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/platform/RbsInstallationSetup.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom'],loader:{'.css':'empty'}});
  const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);
  const rows=[{id:'a',number:null,name:'ΕΙΔΗ 13',vatRate:13,products:4,otherVat:1,confirmed:false}],settings={cashCode:'1',cardCode:'2',deliveryCode:null,workFolder:'C:\\capture'};
  const view=extra=>({fixed:false,sharedWith:null,rows,productsWithoutDepartment:2,confirmed:false,...extra});
  let loaded={settings:null,connectorAllowed:true,departments:view()},sent=null;
  const request=async(path,options)=>{if(!options)return loaded;sent=JSON.parse(options.body);return {settings,departments:view({confirmed:true,rows:[{...rows[0],number:5,confirmed:true},{id:'n',number:3,name:'ΚΑΡΤΕΣ',vatRate:0,products:0,otherVat:0,confirmed:true}]})}};
  const show=async key=>{await act(async()=>root.render(React.createElement(m.exports.default,{key,company:{id:'c'},store:{id:'s'},terminals:[{terminalPos:'POS'}],request})));await act(async()=>{await new Promise(r=>setTimeout(r,5))})};
  const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(text)),field=label=>document.querySelector(`[aria-label="${label}"]`);
  const type=(node,value)=>act(async()=>{const proto=node.tagName==='SELECT'?dom.window.HTMLSelectElement:dom.window.HTMLInputElement;Object.getOwnPropertyDescriptor(proto.prototype,'value').set.call(node,value);node.dispatchEvent(new dom.window.Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}))});
  await show('new');assert.match(document.body.textContent,/1 με άλλο ΦΠΑ/);assert.match(document.body.textContent,/2 ενεργά είδη δεν έχουν Τμήμα ΦΠΑ/);assert.equal(button('Λήψη εύκολης').disabled,true);
  const checks=()=>[...document.querySelectorAll('input[type=checkbox]')];
  await act(async()=>checks()[0].click());assert.equal(checks()[0].checked,true);
  await type(field('Αριθμός τμήματος ΕΙΔΗ 13'),'5');assert.equal(checks()[0].checked,false,'an edit clears the confirmation');
  await act(async()=>button('+ Τμήμα').click());await type(field('Αριθμός τμήματος νέο'),'3x');await type(field('Όνομα νέου τμήματος'),'ΚΑΡΤΕΣ');await type(field('ΦΠΑ νέου τμήματος'),'0');
  await act(async()=>checks()[0].click());await act(async()=>checks()[1].click());
  await act(async()=>{document.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,5))});
  assert.deepEqual(sent.departments,{confirmed:true,rows:[{id:'a',number:5,vatRate:13}],added:[{number:3,name:'ΚΑΡΤΕΣ',vatRate:0}]});
  assert.equal(button('Λήψη εύκολης').disabled,false);
  loaded={settings,connectorAllowed:true,departments:view()};await show('stale');assert.match(document.body.textContent,/άλλαξαν μετά την επιβεβαίωση/);assert.equal(button('Λήψη εύκολης').disabled,true);
  loaded={settings,connectorAllowed:true,departments:view({sharedWith:'Άλλο'})};await show('shared');assert.equal(field('Αριθμός τμήματος ΕΙΔΗ 13').disabled,true);assert.equal(button('+ Τμήμα'),undefined);
  loaded={settings,connectorAllowed:true,departments:view({fixed:true,confirmed:true})};await show('fixed');assert.match(document.body.textContent,/ήδη ρυθμισμένα/);assert.equal(button('Λήψη εύκολης').disabled,false);assert.equal(checks().length,1);
  sent=null;await act(async()=>{document.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,5))});assert.equal('departments' in sent,false);
  await act(async()=>root.unmount());
 }finally{dom.window.close();for(const [k,d] of previous)d?Object.defineProperty(globalThis,k,d):delete globalThis[k]}
});
