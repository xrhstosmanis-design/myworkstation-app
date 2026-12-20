import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {createAttendedRemote,attendedRemoteGate} from '../src/lib/attended-remote.js';
import {createRemoteTransfers,remoteFileName,REMOTE_CHUNK_BYTES} from '../src/lib/attended-remote-transfers.js';
const actor={id:'admin',sessionId:'session',sessionVersion:1,fullName:'Support'};
const op={id:'op',operatorSessionId:'opsession',employeeId:'employee',role:'EMPLOYEE'};
const scope=i=>({companyId:`company${i}`,storeId:`store${i}`,terminalId:`terminal${i}`});
test('silent SSE writes cannot keep access alive without received-packet acknowledgements',()=>{
 let time=0;const r=createAttendedRemote({now:()=>time}),j=r.invite(scope(0),actor),g=r.consent(j.id,scope(0),op),p=r.pair(g.grant);
 for(let i=0;i<60;i++){time+=1000;r.sessions.view(r.sessions.controller(j.id,actor.id),{touch:false});r.sessions.frame(r.sessions.device(j.id,p.token),{});}
 time+=1000;r.sessions.view(r.sessions.controller(j.id,actor.id),{touch:false});
 assert.throws(()=>r.sessions.frame(r.sessions.device(j.id,p.token),{}),{status:410});assert.throws(()=>r.get(j.id),{status:404});
});
test('attended mode is default closed and never widens the original trial implicitly',()=>{for(const env of [{},{REMOTE_AGENT_ENABLED:'true'},{REMOTE_SUPPORT_ENABLED:'true'},{REMOTE_SUPPORT_ENABLED:'false',REMOTE_SUPPORT_TERMINALS:'t'}])assert.equal(attendedRemoteGate(env)('t'),false);const allow=attendedRemoteGate({REMOTE_SUPPORT_ENABLED:'true',REMOTE_SUPPORT_TERMINALS:'t,other'});assert.equal(allow('t'),true);assert.equal(allow('foreign'),false);});
test('three isolated stores, exact creator/session, explicit one-use local consent, STOP per store',()=>{const r=createAttendedRemote();const jobs=[0,1,2].map(i=>r.invite(scope(i),actor));assert.throws(()=>r.invite(scope(3),actor),{status:409});assert.throws(()=>r.consent(jobs[0].id,scope(1),op),{status:409});assert.throws(()=>r.controller(jobs[0].id,{...actor,sessionId:'different'}),{status:403});assert.throws(()=>r.pair('missing'),{status:410});const g=r.consent(jobs[0].id,scope(0),op);assert.deepEqual(r.consent(jobs[0].id,scope(0),op),g);const paired=r.pair(g.grant);assert.equal(paired.expiresAt,null);assert.throws(()=>r.pair(g.grant),{status:410});assert.throws(()=>r.sessions.device(jobs[1].id,paired.token),{status:404});r.stop(jobs[0].id);assert.equal(r.pending(scope(1)).id,jobs[1].id);assert.throws(()=>r.sessions.device(jobs[0].id,paired.token),{status:404});assert.equal(r.list(actor.id).length,2);});
test('no fixed session timeout with active endpoints; disconnect still closes and clears files',()=>{let time=0;const r=createAttendedRemote({now:()=>time});const j=r.invite(scope(0),actor),g=r.consent(j.id,scope(0),op),p=r.pair(g.grant);for(let i=0;i<9000;i++){time+=1000;r.sessions.view(r.sessions.controller(j.id,actor.id));r.sessions.frame(r.sessions.device(j.id,p.token),{});}assert.equal(r.sessions.view(r.sessions.controller(j.id,actor.id)).expiresAt,null);time+=16000;r.sweep();assert.equal(r.get(j.id).state,'ACTIVE');time+=30000;r.sweep();assert.throws(()=>r.get(j.id),{status:404});assert.equal(r.files.memory().reserved,0);});
test('short transport handoff expiry is not a session timer and old revoked invitations cannot start',()=>{let time=0;const r=createAttendedRemote({now:()=>time});let j=r.invite(scope(0),actor),g=r.consent(j.id,scope(0),op);time=60001;assert.throws(()=>r.pair(g.grant),{status:410});r.stop(j.id);j=r.invite(scope(0),actor);g=r.consent(j.id,scope(0),op);r.reject(j.id,scope(0));assert.throws(()=>r.pair(g.grant),{status:410});});
test('file transfer validates basename, direction, tenant-session, ordering and full hash',()=>{for(const name of ['../x','x/y','x\\y','CON.txt','a:stream','x\u0000',' x','x.'])assert.throws(()=>remoteFileName(name),{status:400});assert.equal(remoteFileName('Οδηγός ταμειακής.zip'),'Οδηγός ταμειακής.zip');const r=createRemoteTransfers(),bytes=crypto.randomBytes(REMOTE_CHUNK_BYTES+3),sha256=crypto.createHash('sha256').update(bytes).digest('hex');const f=r.create('a','TO_DEVICE',{name:'driver.zip',size:bytes.length,sha256});assert.throws(()=>r.append('b',f.id,'TO_DEVICE',{offset:0,data:'YQ=='}),{status:404});assert.throws(()=>r.append('a',f.id,'TO_CONTROLLER',{offset:0,data:'YQ=='}),{status:403});assert.throws(()=>r.append('a',f.id,'TO_DEVICE',{offset:1,data:'YQ=='}),{status:409});for(let off=0;off<bytes.length;off+=REMOTE_CHUNK_BYTES)r.append('a',f.id,'TO_DEVICE',{offset:off,data:bytes.subarray(off,off+REMOTE_CHUNK_BYTES).toString('base64')});const out=Buffer.concat([0,REMOTE_CHUNK_BYTES].map(offset=>Buffer.from(r.chunk('a',f.id,'TO_CONTROLLER',offset).data,'base64')));assert.deepEqual(out,bytes);assert.throws(()=>r.chunk('a',f.id,'TO_DEVICE',0),{status:403});r.stop('a');assert.equal(r.memory().reserved,0);});
test('corruption, oversized allocation, abandoned transfer, cancellation and global memory bound',()=>{let time=0;const r=createRemoteTransfers({now:()=>time,maxBytes:5,ttl:10}),sha=crypto.createHash('sha256').update('abc').digest('hex');assert.throws(()=>r.create('a','TO_DEVICE',{name:'x',size:6,sha256:sha}),{status:429});const f=r.create('a','TO_DEVICE',{name:'x',size:3,sha256:sha});assert.throws(()=>r.append('a',f.id,'TO_DEVICE',{offset:0,data:Buffer.from('bad').toString('base64')}),{status:422});assert.equal(r.memory().reserved,0);r.create('b','TO_CONTROLLER',{name:'x',size:3,sha256:sha});time=11;r.sweep();assert.equal(r.memory().reserved,0);});


test('stop reasons distinguish device loss, controller loss and local STOP without payload content',()=>{
 let time=0;const stops=[],r=createAttendedRemote({now:()=>time,onStop:(j,reason)=>stops.push({id:j.id,reason})});
 const start=()=>{const j=r.invite(scope(0),actor);const p=r.pair(r.consent(j.id,scope(0),op).grant);return {j,p};};
 let {j,p}=start();time+=16000;r.sweep();assert.equal(stops.length,0,'a 16s network gap no longer ends an attended session');time+=30000;r.sweep();assert.equal(stops.at(-1).reason,'DEVICE_IDLE');
 ({j,p}=start());const current=r.sessions.device(j.id,p.token);time+=16000;r.sessions.frame(current,{});assert.equal(stops.length,1,'a controller may be away 16s (phone app switch)');time+=45000;assert.throws(()=>r.sessions.frame(current,{}),{status:410});assert.equal(stops.at(-1).reason,'CONTROLLER_IDLE');
 ({j,p}=start());r.stop(j.id,'OPERATOR_STOP');r.stop(j.id,'untrusted text');assert.equal(stops.at(-1).reason,'OPERATOR_STOP');assert.equal(stops.length,3);
});
test('controller absence is also detected by the sweep, and the device-loss reason is allow-listed',()=>{
 let time=0;const stops=[],r=createAttendedRemote({now:()=>time,onStop:(j,reason)=>stops.push(reason)});
 const j=r.invite(scope(0),actor);const p=r.pair(r.consent(j.id,scope(0),op).grant);const s=r.sessions.device(j.id,p.token);
 for(let i=0;i<6;i++){time+=9000;r.sessions.frame(s,{});r.sweep();}
 assert.deepEqual(stops,[]);time+=7000;r.sweep();
 assert.deepEqual(stops,['CONTROLLER_IDLE']);
 const k=r.invite(scope(0),actor);r.pair(r.consent(k.id,scope(0),op).grant);r.stop(k.id,'DEVICE_NETWORK_LOST');assert.equal(stops.at(-1),'DEVICE_NETWORK_LOST');
});
test('fresh-frame notifications stay scoped and unsubscribe on STOP',()=>{
 const r=createAttendedRemote(),j0=r.invite(scope(0),actor),j1=r.invite(scope(1),actor);let a=0,b=0;
 const remove=r.onFrame(j0.id,()=>a++);r.onFrame(j1.id,()=>b++);r.frameAvailable(j0.id);assert.equal(a,1);assert.equal(b,0);remove();r.frameAvailable(j0.id);assert.equal(a,1);r.stop(j1.id);r.frameAvailable(j1.id);assert.equal(b,0);
});

test('all-enrolled eligibility requires explicit master and mode; malformed IDs never qualify',()=>{
 for(const env of [{REMOTE_SUPPORT_ALL_ENROLLED:'true'},{REMOTE_SUPPORT_ENABLED:'false',REMOTE_SUPPORT_ALL_ENROLLED:'true'},{REMOTE_SUPPORT_ENABLED:'true',REMOTE_SUPPORT_ALL_ENROLLED:'TRUE'}])assert.equal(attendedRemoteGate(env)('new-terminal'),false);
 const gate=attendedRemoteGate({REMOTE_SUPPORT_ENABLED:'true',REMOTE_SUPPORT_ALL_ENROLLED:'true'});assert.equal(gate('new-terminal'),true);
 for(const id of ['',null,undefined,{},'with space','x'.repeat(101)])assert.equal(gate(id),false);
});
