import test from 'node:test';
import assert from 'node:assert/strict';
import {installBackofficeDocumentBoundary,commitBackofficeDocumentContext,invalidateBackofficeDocument} from '../../client/src/utils/backofficeDocumentBoundary.mjs';
const claims={tokenType:'BACKOFFICE_USER',id:'owner',sessionId:'session-A',companyId:'company-A',role:'OWNER'};
const jwt=p=>`fixture.${Buffer.from(JSON.stringify(p)).toString('base64url')}.signature`;
function fixture(native=async()=>new Response('{"ok":true}')){
 const values=new Map([['token',jwt(claims)],['user','{"id":"owner"}']]);
 const storage={getItem:k=>values.get(k)??null};
 const win=new EventTarget();win.document=new EventTarget();win.location=new URL('https://fixture.invalid/?supportStore=LAB');win.localStorage=storage;
 const calls=[],notices=[],commits=[];win.fetch=(...args)=>{calls.push(args);return native(...args)};
 const original=win.fetch;
 const boundary=installBackofficeDocumentBoundary({window:win,onInvalidated:r=>notices.push(r),onCommitted:()=>commits.push(true)});
 return{values,win,calls,notices,commits,boundary,original};
}
const changed={code:'BACKOFFICE_SESSION_CHANGED'};
for(const key of ['token','user','supportContext'])test(`changed ${key} is refused synchronously before native fetch without events`,async t=>{
 const f=fixture();t.after(()=>f.boundary.dispose());f.values.set(key,'different');
 await assert.rejects(f.win.fetch('/api/purchase-orders/report?status=FINAL'),changed);
 assert.equal(f.calls.length,0);assert.deepEqual(f.notices,['context-changed']);
 await assert.rejects(f.win.fetch('/api/another'),changed);assert.equal(f.notices.length,1);
});
test('current requests preserve Request/options and response/body/clone semantics',async t=>{
 const f=fixture();t.after(()=>f.boundary.dispose());const request=new Request('https://fixture.invalid/api/test');const options={method:'POST',headers:{test:'fixture'}};
 const response=await f.win.fetch(request,options);assert.equal(f.calls[0][0],request);assert.equal(f.calls[0][1],options);
 assert.equal(response.status,200);assert.deepEqual(await response.clone().json(),{ok:true});assert.equal(await response.text(),'{"ok":true}');
});
test('non-api, lookalike path and foreign origin are not intercepted',async t=>{
 const f=fixture();t.after(()=>f.boundary.dispose());f.values.clear();
 for(const path of ['/assets/a','/apiary','https://foreign.invalid/api/test'])assert.equal((await f.win.fetch(path)).status,200);
 assert.equal(f.calls.length,3);assert.equal(f.notices.length,0);
});
test('initial anonymous login is guarded and explicit commit retires old document',async t=>{
 const f=fixture();f.boundary.dispose();f.values.clear();let committed=0;
 const boundary=installBackofficeDocumentBoundary({window:f.win,onCommitted:()=>committed++});t.after(()=>boundary.dispose());
 assert.deepEqual(await(await f.win.fetch('/api/auth/login')).json(),{ok:true});
 assert.equal(commitBackofficeDocumentContext(()=>f.values.set('token',jwt(claims))),true);
 assert.equal(committed,1);await assert.rejects(f.win.fetch('/api/stores'),changed);
});
test('same-session renewal remains allowed without explicit commit',async t=>{
 const f=fixture();t.after(()=>f.boundary.dispose());f.values.set('token',jwt({...claims,iat:50,exp:100,mustChangePassword:false}));
 assert.deepEqual(await(await f.win.fetch('/api/stores')).json(),{ok:true});assert.equal(f.notices.length,0);
});
for(const failure of [false,true])test(`context change fences delayed native ${failure?'failure':'response'}`,async t=>{
 let settle;const f=fixture(()=>new Promise((resolve,reject)=>{settle=failure?reject:resolve}));t.after(()=>f.boundary.dispose());
 const pending=f.win.fetch('/api/stores');f.values.set('token','changed');settle(failure?new Error('network'):new Response('{}'));
 await assert.rejects(pending,changed);assert.equal(f.notices.length,1);
});
test('already returned response, clone and captured body method remain fenced',async t=>{
 const f=fixture();t.after(()=>f.boundary.dispose());const response=await f.win.fetch('/api/report');const clone=response.clone(),json=response.json;
 f.values.set('token','changed');await assert.rejects(json(),changed);assert.throws(()=>clone.status,changed);assert.throws(()=>response.clone(),changed);
});
test('context change while body decoding is pending suppresses decoded data',async t=>{
 let deliver;const body=new ReadableStream({start(controller){deliver=()=>{controller.enqueue(new TextEncoder().encode('{"private":true}'));controller.close()}}});
 const f=fixture(async()=>new Response(body));t.after(()=>f.boundary.dispose());const response=await f.win.fetch('/api/report');const pending=response.json();
 f.values.set('supportContext','changed');deliver();await assert.rejects(pending,changed);
});
test('stream reader cannot return late private bytes',async t=>{
 let deliver;const body=new ReadableStream({start(controller){deliver=()=>{controller.enqueue(new Uint8Array([1]));controller.close()}}});
 const f=fixture(async()=>new Response(body));t.after(()=>f.boundary.dispose());const reader=(await f.win.fetch('/api/report')).body.getReader(),pending=reader.read();
 f.values.clear();deliver();await assert.rejects(pending,changed);
});
test('legitimate commit fences old pending response and all later legacy requests',async t=>{
 let deliver;const f=fixture(()=>new Promise(resolve=>{deliver=resolve}));t.after(()=>f.boundary.dispose());const pending=f.win.fetch('/api/report');
 assert.equal(commitBackofficeDocumentContext(()=>f.values.set('user','{"id":"new"}')),true);deliver(new Response('{}'));
 await assert.rejects(pending,changed);await assert.rejects(f.win.fetch('/api/stores'),changed);assert.equal(f.calls.length,1);assert.equal(f.commits.length,1);assert.equal(f.notices.length,0);
});
test('explicit commit refuses changed external credentials without running callback',t=>{
 const f=fixture();t.after(()=>f.boundary.dispose());f.values.clear();let called=false;
 assert.throws(()=>commitBackofficeDocumentContext(()=>{called=true}),changed);assert.equal(called,false);
});
test('partial failed commit retires the document',async t=>{
 const f=fixture();t.after(()=>f.boundary.dispose());assert.throws(()=>f.boundary.commit(()=>{f.values.clear();throw new Error('partial')}),/partial/);
 await assert.rejects(f.win.fetch('/api/stores'),changed);assert.deepEqual(f.notices,['context-commit-failed']);
});
test('main invalidation bridge retires fetch once, with no credential mutations',async t=>{
 const f=fixture();t.after(()=>f.boundary.dispose());const before=[...f.values];invalidateBackofficeDocument('unauthorized');invalidateBackofficeDocument('again');
 await assert.rejects(f.win.fetch('/api/stores'),changed);assert.deepEqual(f.notices,['unauthorized']);assert.deepEqual([...f.values],before);
});
test('watcher detects missed storage change and dispose restores native fetch',()=>{
 const f=fixture();f.values.clear();f.win.dispatchEvent(new Event('focus'));assert.deepEqual(f.notices,['context-changed']);f.boundary.dispose();assert.equal(f.win.fetch,f.original);
 let executed=false;assert.equal(commitBackofficeDocumentContext(()=>{executed=true}),false);assert.equal(executed,true);
});

test('cross-realm URL href and Request url objects cannot bypass the gate',async t=>{
 const f=fixture();t.after(()=>f.boundary.dispose());f.values.clear();
 for(const input of [{href:'https://fixture.invalid/api/report'},{url:'https://fixture.invalid/api/report'}])await assert.rejects(f.win.fetch(input),changed);
 assert.equal(f.calls.length,0);
});
