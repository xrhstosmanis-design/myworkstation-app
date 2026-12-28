import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import express from 'express';
import {createWalletAccess} from '../src/services/ai-owner-wallet-access.js';

const operator={tokenType:'STORE_OPERATOR',operatorSessionId:'session',operatorId:'op',id:'op',companyId:'c',storeId:'s'};
const access=allowed=>createWalletAccess({$queryRaw:async()=>allowed===undefined?[]:[{allowed}]});

test('every operator of the store sees the amount; movements need the explicit permission',async()=>{
  const req=(user,storeId='s')=>({user,params:{storeId}});
  assert.deepEqual(await access(undefined).posBalance(req(operator)),{companyId:'c',storeId:'s',actorId:'op'});
  assert.deepEqual(await access(true).posDetails(req(operator)),{companyId:'c',storeId:'s',actorId:'op'});
  for(const allowed of [undefined,false,null])await assert.rejects(access(allowed).posDetails(req(operator)),{code:'AI_WALLET_POS_DENIED',status:403});
  for(const [user,storeId] of [[operator,'other'],[{...operator,operatorSessionId:null},'s'],[{...operator,tokenType:'BACKOFFICE_USER',role:'OWNER'},'s'],[{...operator,tokenType:'STORE_CHAT_OPERATOR'},'s'],[null,'s']]){
    await assert.rejects(access(true).posBalance(req(user,storeId)),{status:403});
    await assert.rejects(access(true).posDetails(req(user,storeId)),{status:403});
  }
});

test('the POS routes take the company from the session and hide account settings',async t=>{
  const {createAiOwnerWalletRoutes}=await import('../src/routes/ai-owner-wallet.js');
  let allowed=true;const reads=[];
  const repository={db:{},balance:async id=>{reads.push(['balance',id]);return {enabled:true,availableMicros:'1500000',state:'LOW'}},
    read:async(...scope)=>{reads.push(['read',...scope]);return {companyId:'c',storeId:'s',enabled:true,availableMicros:'1500000',notificationOwnerId:'owner',emailEnabled:true,customerPricing:{callFeeMicros:'1'},waiverCandidates:[{}],waiverCandidatesMore:true,entries:[{id:'e'}]}},
    history:async(...scope)=>{reads.push(['history',...scope]);return {companyId:'c',storeId:'s',entries:[],nextCursor:null}},invoicePolicy:async()=>false,readInvoicePolicy:async()=>false};
  const app=express();
  app.use(createAiOwnerWalletRoutes({db:{},repository:new Proxy(repository,{get:(o,k)=>o[k]??(async()=>false)}),enabled:()=>true,env:{},authenticate:(req,res,next)=>{req.user=operator;next()},access:createWalletAccess({$queryRaw:async()=>[{allowed}]})}));
  const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await once(server,'listening');
  const get=async path=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${path}`);return {status:r.status,cache:r.headers.get('cache-control'),body:await r.json()}};
  let r=await get('/pos/stores/s/balance');assert.deepEqual([r.status,r.cache,r.body],[200,'no-store',{enabled:true,availableMicros:'1500000',state:'LOW'}]);
  r=await get('/pos/stores/s');assert.equal(r.status,200);assert.equal(r.body.entries.length,1);
  for(const key of ['notificationOwnerId','emailEnabled','customerPricing','waiverCandidates','waiverCandidatesMore'])assert.equal(key in r.body,false,key);
  assert.equal((await get('/pos/stores/s/history')).status,200);
  assert.equal((await get('/pos/stores/other/balance')).status,403);
  assert.equal((await get('/stores/s')).status,401);
  allowed=false;const before=reads.length;
  for(const path of ['/pos/stores/s','/pos/stores/s/history']){r=await get(path);assert.equal(r.status,403);assert.match(r.body.error,/Δεν έχετε δικαίωμα/)}
  assert.equal(reads.length,before);assert.equal((await get('/pos/stores/s/balance')).status,200);
  assert.deepEqual(reads.filter(x=>x[0]!=='balance'),[['read','c','s'],['history','c','s',null]]);
});

test('mounted POS button: amount, state, denied window, details and no button without charging',async()=>{
  const {build}=await import('esbuild'),{JSDOM}=await import('jsdom');
  const bundle=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/store/PosAiBalance.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom'],loader:{'.css':'empty'}});
  const m={exports:{}};new Function('require','module','exports',bundle.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);
  const dom=new JSDOM('<div id="root"></div>',{url:'https://synthetic.invalid'}),keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'],prior=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
  const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React,root=createRoot(document.getElementById('root')),calls=[];
  let balance={enabled:true,availableMicros:'892225',state:'LOW'},denied=true;
  const respond=async path=>{calls.push(path);if(path.endsWith('/balance'))return balance;if(denied)throw Object.assign(new Error('Δεν έχετε δικαίωμα για αυτή τη λειτουργία.'),{status:403});return {runtimeEnabled:true,enabled:true,companyId:'c',storeId:'s',availableMicros:'892225',reservedMicros:'0',state:'LOW',entries:[],notices:[]}};
  // The POS passes a new api function on every render.
  const render=()=>act(async()=>root.render(React.createElement(m.exports.default,{key:JSON.stringify(balance),api:(...a)=>respond(...a),storeId:'s'})));
  const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(text));
  try{
    await render();assert.match(button('AI:').textContent,/0,89/);assert.equal(button('AI:').dataset.state,'LOW');assert.equal(calls.length,1);
    await act(async()=>button('AI:').click());assert.match(document.querySelector('[role=alert]').textContent,/Δεν έχετε δικαίωμα/);
    await render();await render();assert.equal(calls.filter(p=>!p.endsWith('/balance')).length,1);
    await act(async()=>button('Κλείσιμο').click());assert.equal(document.querySelector('[role=dialog]'),null);
    denied=false;await act(async()=>button('AI:').click());assert.match(document.querySelector('[role=dialog]').textContent,/Υπόλοιπο AI εταιρείας[\s\S]*Χρειάζεται ανανέωση/);
    assert.ok(calls.every(p=>p.startsWith('/api/ai-wallet/pos/stores/s')));
    await act(async()=>window.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape'})));assert.equal(document.querySelector('[role=dialog]'),null);
    balance={enabled:false};await render();assert.equal(button('AI:'),undefined);
  }finally{await act(async()=>root.unmount());dom.window.close();for(const[k,d]of prior)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]}
});

test('the real wallet repository exposes every read used by the POS routes and returns the light balance',async()=>{
  const {createAiOwnerWalletRepository}=await import('../src/services/ai-owner-wallet-repository.js');
  let row={companyId:'c',enabled:true,balanceMicros:1000000n,reservedMicros:200000n,lastCreditMicros:2000000n,version:1};
  const repository=createAiOwnerWalletRepository({$transaction:async()=>{},$queryRaw:async(_sql,id)=>{assert.equal(id,'c');return row?[row]:[]}});
  for(const name of ['balance','read','history'])assert.equal(typeof repository[name],'function',name);
  assert.deepEqual(await repository.balance('c'),{enabled:true,availableMicros:'800000',state:'OK'});
  row={...row,enabled:false};assert.deepEqual(await repository.balance('c'),{enabled:false});
  row=null;assert.deepEqual(await repository.balance('c'),{enabled:false});
});
