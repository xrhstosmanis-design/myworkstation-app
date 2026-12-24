import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import express,{Router} from 'express';
import {z} from 'zod';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
import {POS_PERMISSIONS} from '../../shared/pos-operator-permissions.mjs';
import {validPosPermissionCeiling,encodeStoredStaffCapabilities,decodeStoredStaffCapabilities} from '../src/services/staff-pos-permission-ceiling.js';

const permission='createInvoiceSupplier';
const label='Δημιουργία προμηθευτή από πρόχειρο τιμολογίου (PoS)';

test('the distinct supplier grant is available in the shared operator catalog and explicit delegated ceilings',()=>{
  assert.deepEqual(POS_PERMISSIONS.filter(([key])=>key===permission),[[permission,label]]);
  assert.equal(validPosPermissionCeiling([permission]),true);
  const capabilities=['operator-profiles.manage-permissions'];
  const stored=encodeStoredStaffCapabilities(capabilities,[permission]);
  assert.deepEqual(decodeStoredStaffCapabilities(stored).posPermissionCeiling,[permission]);
  assert.deepEqual(decodeStoredStaffCapabilities(encodeStoredStaffCapabilities(capabilities,['cash'])).posPermissionCeiling,['cash']);
});

async function withAccess(run){
  const state={permissions:{},posAccess:true,credentialActive:true,storeActive:true,reads:0,writes:0};
  const actor={tokenType:'STORE_OPERATOR',id:'operator-A',operatorId:'operator-A',companyId:'company-A',storeId:'A',role:'EMPLOYEE'};
  const prisma={store:{findFirst:async({where})=>state.storeActive&&where.id==='A'&&where.companyId==='company-A'?{id:'A',name:'Synthetic store',companyId:'company-A'}:null},$queryRaw:async(parts,...values)=>{
    const sql=parts.join('?');
    if(sql.includes('ManagementParameters'))return [];
    assert.match(sql,/StoreOperatorCredential/);assert.match(sql,/c\."active"=TRUE/);
    assert.ok(values.includes('operator-A')&&values.includes('A')&&values.includes('company-A'));
    state.reads++;
    return state.credentialActive?[{permissions:state.permissions,backofficeMenu:{orders:true},posAccess:state.posAccess}]:[];
  },$executeRaw:async()=>{state.writes++;throw Error('Business writes forbidden')},$executeRawUnsafe:async()=>{state.writes++;throw Error('DDL forbidden')}};
  const source=fs.readFileSync(new URL('../src/routes/store-pos-catalog.js',import.meta.url),'utf8')
    .replace(/^import[^\n]*\n/gm,'').replace('export default router;','return router;').replace(/^export (?=(?:async )?function )/gm,'');
  // Exercise the real registered access route and persisted-profile query. Only
  // unrelated route registration and the database adapter are isolated.
  const router=new Function('registerPosTableServiceStatusRoute','Router','prisma','crypto','z','registerPermanentPriceRoutes','registerPosNewProductRoutes','posNewProductAllowed','touchPosTerminal',source)(()=>{},Router,prisma,crypto,z,()=>{},()=>{},()=>false,async()=>0);
  const app=express();
  app.use('/api/store-pos',(req,_res,next)=>{req.user={...actor};next()},router);
  app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:error.message}));
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const request=async(store='A')=>{const response=await fetch(`http://127.0.0.1:${server.address().port}/api/store-pos/stores/${store}/access`);return {status:response.status,body:await response.json()}};
  try{await run({state,actor,request})}finally{await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()))}
}

test('current POS access defaults to false for both operator roles and observes grant/revocation in the same session',()=>withAccess(async({state,actor,request})=>{
  for(const role of ['EMPLOYEE','MANAGER']){
    actor.role=role;
    for(const value of [undefined,false,null,0,1,'true','false',{},[]]){
      state.permissions={supplierPayment:true,postPurchaseInvoice:true,inventoryPos:true,createInvoiceSupplier:value};
      const result=await request();assert.equal(result.status,200);assert.equal(result.body.access.purchaseOrders,true);assert.equal(result.body.access.createInvoiceSupplier,false);
    }
    state.permissions={createInvoiceSupplier:true};
    let result=await request();assert.equal(result.body.access.createInvoiceSupplier,true);assert.equal(result.body.access.supplierPayment,false);assert.equal(result.body.access.postPurchaseInvoice,false);
    state.permissions={createInvoiceSupplier:false};
    result=await request();assert.equal(result.body.access.createInvoiceSupplier,false);
  }
  assert.ok(state.reads>20);assert.equal(state.writes,0);
}));

test('a configured supplier grant does not bypass store or active-profile guards or open the ordinary POS action for BackOffice',()=>withAccess(async({state,actor,request})=>{
  state.permissions={createInvoiceSupplier:true};
  assert.equal((await request('B')).status,403);
  state.posAccess=false;assert.equal((await request()).status,403);state.posAccess=true;
  state.credentialActive=false;assert.equal((await request()).status,403);state.credentialActive=true;
  state.storeActive=false;assert.equal((await request()).status,404);state.storeActive=true;
  actor.companyId='company-B';assert.equal((await request()).status,404);actor.companyId='company-A';
  delete actor.tokenType;actor.role='OWNER';
  const result=await request();assert.equal(result.status,200);assert.equal(result.body.access.createInvoiceSupplier,false);assert.equal(result.body.access.purchaseOrders,true);assert.equal(state.writes,0);
}));

test('the actual operator editor offers the new unchecked grant for employee and manager and preserves other flags when saving',async()=>{
  const compiled=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/commerce/OperatorManagementPanel.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom','react-dom/client','react/jsx-runtime'],loader:{'.css':'empty'},logLevel:'silent'});
  const component={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),component,component.exports);
  const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'});
  const keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'],saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
  const React=await import('react'),{createRoot}=await import('react-dom/client'),root=createRoot(document.querySelector('#root'));
  const operators=['EMPLOYEE','MANAGER'].map((role,index)=>({employeeId:`employee-${index}`,displayName:`Synthetic ${role}`,active:true,posAccess:true,role,permissions:{cash:true,cards:false,supplierPayment:false},backofficeMenu:{orders:true}}));
  const writes=[];
  const api=async(path,options={})=>{if(options.method==='PATCH'){writes.push({path,body:JSON.parse(options.body)});return {ok:true}}return {operators}};
  const click=async(element)=>{assert.ok(element);await React.act(async()=>element.click())};
  try{
    await React.act(async()=>root.render(React.createElement(component.exports.default,{api,store:{id:'A',name:'Synthetic'},onClose:()=>{}})));
    for(let index=0;index<operators.length;index++){
      await click(document.querySelectorAll('i[title="Διόρθωση"]')[index]);
      const field=[...document.querySelectorAll('.om-check-grid label')].find(item=>item.textContent===label)?.querySelector('input');
      assert.ok(field);assert.equal(field.checked,false);assert.equal(field.disabled,false);
      await click(field);assert.equal(field.checked,true);
      await click(document.querySelector('.om-modal-actions button.primary'));
      assert.equal(writes[index].path,`/api/operator-management/stores/A/operators/employee-${index}`);
      assert.deepEqual(writes[index].body.permissions,{cash:true,cards:false,supplierPayment:false,createInvoiceSupplier:true});
      assert.deepEqual(writes[index].body.backofficeMenu,{orders:true});assert.equal(writes[index].body.role,operators[index].role);
    }
    assert.equal(writes.length,2);
  }finally{
    await React.act(async()=>root.unmount());dom.window.close();
    for(const [key,descriptor] of saved)descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key];
  }
});
