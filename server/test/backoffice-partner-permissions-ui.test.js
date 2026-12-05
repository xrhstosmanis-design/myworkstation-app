import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import {partnerCapabilities} from '../../shared/backoffice-partner.mjs';
import {staffPermissionSections} from '../../shared/backoffice-staff.mjs';

test('owner saves and reloads selected-store PARTNER writes and delegation ceilings; default preset stays unchanged',async()=>{
 const compiled=await build({entryPoints:[new URL('../../client/src/components/BackofficeStaffAdmin.jsx',import.meta.url).pathname],bundle:true,write:false,platform:'node',format:'cjs',external:['react','react-dom','react-dom/client','react/jsx-runtime','pdfjs-dist/build/pdf.worker.min.mjs?url','pdfjs-dist/build/pdf.mjs'],loader:{'.css':'empty'},logOverride:{'empty-import-meta':'silent'},logLevel:'silent'});
 const component={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),component,component.exports);
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','HTMLElement','Event','MutationObserver','FormData','localStorage','sessionStorage','IS_REACT_ACT_ENVIRONMENT'];
 const saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),root=createRoot(document.getElementById('root')),writes=[];
 const api=async(path,options={})=>{
  if(options.method==='POST'){writes.push(JSON.parse(options.body));return {id:'partner',revision:1}}
  return {canEditPosPermissionCeiling:true,canEditBackofficeReadDelegationCeiling:true,accounts:writes.map(row=>({id:'partner',revision:1,active:true,...row})),stores:[{id:'A',name:'A'},{id:'B',name:'B'}]};
 };
 const button=text=>[...document.querySelectorAll('button')].find(el=>el.textContent.trim()===text);
 const click=async el=>{assert.ok(el);await React.act(async()=>el.click())};
 const checkbox=key=>{
  const section=staffPermissionSections.find(section=>section.actions.some(action=>action.key===key)),action=section.actions.find(action=>action.key===key);
  return [...document.querySelectorAll('input[aria-label]')].find(input=>input.getAttribute('aria-label')===`A: ${section.label} — ${action.label}`);
 };
 try{
  await React.act(async()=>root.render(React.createElement(component.exports.default,{api})));
  await click(button('Νέος χειριστής'));await click(document.querySelector('.staff-grant input[type="checkbox"]'));
  await React.act(async()=>{const select=document.querySelector('.staff-grant select');select.value='PARTNER';select.dispatchEvent(new Event('change',{bubbles:true}))});
  assert.equal(checkbox('products.edit').checked,false);assert.equal(checkbox('products.edit').disabled,false);
  const form=document.querySelector('form');form.elements.fullName.value='Synthetic partner';form.elements.username.value='partner@example.invalid';form.elements.password.value='isolated-password-partner';
  assert.equal(form.elements.pin.required,false);
  for(const key of ['products.edit','staff-grants.manage-reads','operator-profiles.manage-permissions'])await click(checkbox(key));
  await click(document.querySelector('.staff-permission-ceiling input[type="checkbox"]'));
  const posCash=[...document.querySelectorAll('.staff-permission-ceiling fieldset label')].find(label=>label.textContent.includes('Μετρητά'))?.querySelector('input');
  assert.ok(posCash);await click(posCash);
  const delegated=[...document.querySelectorAll('details')].find(details=>details.textContent.includes('Προβολές που μπορεί να παραχωρεί'));
  const readCheckbox=[...delegated.querySelectorAll('label')].find(label=>label.textContent.trim()==='Είδη')?.querySelector('input')||delegated.querySelector('input:not(:disabled)');
  assert.ok(readCheckbox);await click(readCheckbox);
  await React.act(async()=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(writes.length,1);assert.equal(writes[0].grants.length,1);const grant=writes[0].grants[0];
  assert.equal(grant.profile,'PARTNER');assert.equal(grant.storeId,'A');assert.ok(grant.capabilities.includes('products.edit'));assert.ok(grant.capabilities.includes('staff-grants.manage-reads'));
  assert.ok(grant.posPermissionCeiling.length>0);assert.ok(grant.backofficeReadDelegationCeiling.length>0);assert.equal(writes[0].companyCapabilities,undefined);
  await click(button('Δικαιώματα / Απενεργοποίηση'));assert.equal(checkbox('products.edit').checked,true);assert.equal(checkbox('products.edit').disabled,false);
  assert.equal(document.querySelectorAll('.staff-grant>label input:checked').length,1);assert.equal(partnerCapabilities.includes('products.edit'),false);
 }finally{await React.act(async()=>root.unmount());dom.window.close();for(const [key,value]of saved)value?Object.defineProperty(globalThis,key,value):delete globalThis[key]}
});
