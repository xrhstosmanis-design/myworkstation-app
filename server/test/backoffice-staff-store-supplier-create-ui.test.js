import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {transformSync} from 'esbuild';
import {JSDOM} from 'jsdom';
import {staffStoreMenu} from '../../client/src/components/backoffice/staff-store-menu.mjs';

function compile(name,dependencies={}){
 const source=readFileSync(new URL('../../client/src/components/backoffice/'+name,import.meta.url),'utf8');
 const component={exports:{}};
 new Function('require','module','exports',transformSync(source,{loader:'jsx',format:'cjs'}).code)(
  dependency=>dependency==='react'?React:dependencies[dependency],component,component.exports
 );
 return component.exports.default;
}
const Panel=compile('StoreSupplierCreatePanel.jsx',{'./SupplierCreateForm.jsx':compile('SupplierCreateForm.jsx')});
const grantedStore={id:'lab',capabilities:['store-suppliers.create','invoices.supplier-lookup-official']};
const registryResult={valid:true,taxId:'123456789',source:'AADE_BASIC_REGISTRY',name:'Synthetic company',city:'Athens',address:'Sample Street 1'};

async function mount(t,props={}){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://fixture.invalid'});
 const previous={window:globalThis.window,document:globalThis.document,FormData:globalThis.FormData,IS_REACT_ACT_ENVIRONMENT:globalThis.IS_REACT_ACT_ENVIRONMENT};
 globalThis.window=dom.window;globalThis.document=dom.window.document;
 globalThis.FormData=dom.window.FormData;globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const root=createRoot(document.querySelector('#root'));
 const render=async next=>act(async()=>root.render(React.createElement(Panel,{
  companyId:'company',authorityKey:1,store:grantedStore,...props,...next
 })));
 t.after(async()=>{await act(async()=>root.unmount());dom.window.close();Object.assign(globalThis,previous)});
 await render();
 const change=(input,value)=>{
  Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,value);
  input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
 };
 return {document:dom.window.document,form:dom.window.document.querySelector('form'),render,change,
  submit:form=>form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}))};
}

test('store menu and panel require explicit supplier creation independently of invoice rights',async t=>{
 const existing=['invoices.supplier-create','invoices.supplier-lookup-official'];
 assert.ok(!staffStoreMenu(existing).flatMap(group=>group.items).some(item=>item.view==='supplier-create'));
 assert.deepEqual(staffStoreMenu(['store-suppliers.create'])[0].items,[{key:'store-suppliers.create',group:'invoices',view:'supplier-create',label:'Νέος προμηθευτής'}]);
 const ui=await mount(t,{store:{id:'lab',capabilities:existing}});
 assert.equal(ui.document.querySelector('form'),null);
 await ui.render({store:{id:'lab',capabilities:['store-suppliers.create']}});
 assert.equal(ui.document.querySelector('form button[type=button]'),null);
 assert.ok(ui.document.querySelector('button[type=submit]'));
 const workspace=readFileSync(new URL('../../client/src/components/BackofficeStaffWorkspace.jsx',import.meta.url),'utf8');
 assert.match(workspace,/<StoreSupplierCreatePanel api=\{scoped\} companyId=\{identity\.companyId\} store=\{selected\}/);
 assert.match(workspace,/'x-backoffice-store-id':storeId/);
});

test('lookup uses the selected store and saves editable fields through the same store scope',async t=>{
 const calls=[];
 const ui=await mount(t,{api:async(path,options)=>{
  calls.push({path,options});
  return options.method==='POST'?{ok:true,companyId:'company',supplierId:'new'}:registryResult;
 }});
 const {form}=ui;
 form.elements.taxId.value='EL 123456789';form.elements.email.value='manual@example.test';
 await act(async()=>form.querySelector('[type=button]').click());
 assert.equal(calls[0].path,'/api/commerce/vat-lookup?taxId=123456789&storeId=lab&official=1');
 assert.equal(form.elements.name.value,registryResult.name);
 assert.equal(form.elements.address.value,registryResult.address);
 assert.equal(form.elements.city.value,registryResult.city);
 assert.equal(form.elements.email.value,'manual@example.test');
 form.elements.name.value='Edited name';
 await act(async()=>ui.submit(form));
 assert.equal(calls[1].path,'/api/backoffice-staff/stores/lab/suppliers');
 const body=JSON.parse(calls[1].options.body);
 assert.equal(body.name,'Edited name');
 assert.equal(body.email,'manual@example.test');
 assert.match(body.requestId,/^[0-9a-f-]{36}$/);
 assert.equal(body.storeId,undefined);
 assert.match(ui.document.querySelector('[role=status]').textContent,/Edited name/);
});

test('changing the store aborts a pending AFM result without populating the next draft',async t=>{
 let finishLookup,lookupSignal;
 const ui=await mount(t,{api:(_path,{signal})=>new Promise(resolve=>{finishLookup=resolve;lookupSignal=signal})});
 const {form}=ui;
 await act(async()=>{form.elements.taxId.value='123456789';form.querySelector('[type=button]').click()});
 await ui.render({store:{...grantedStore,id:'lab-2'}});
 assert.equal(lookupSignal.aborted,true);
 await act(async()=>finishLookup(registryResult));
 assert.equal(ui.document.querySelector('form').elements.name.value,'');
});

test('an existing supplier blocks the same VAT and a new VAT discards untouched registry fields',async t=>{
 let result={...registryResult,existingSupplier:{id:'matching'}};
 const ui=await mount(t,{api:async()=>result});
 const {form}=ui,lookup=form.querySelector('[type=button]');
 await act(async()=>{form.elements.taxId.value='123456789';lookup.click()});
 assert.equal(form.querySelector('[type=submit]').disabled,true);
 assert.match(ui.document.querySelector('[role=alert]').textContent,/Υπάρχει ήδη καρτέλα/);
 await act(async()=>ui.change(form.elements.taxId,'123456788'));
 assert.equal(form.querySelector('[type=submit]').disabled,false);
 result={...registryResult,taxId:'123456788'};
 await act(async()=>lookup.click());
 assert.equal(form.elements.name.value,registryResult.name);
 form.elements.name.value='Operator edit';
 await act(async()=>ui.change(form.elements.taxId,'123456787'));
 assert.equal(form.elements.name.value,'Operator edit');
 assert.equal(form.elements.address.value,'');
});
