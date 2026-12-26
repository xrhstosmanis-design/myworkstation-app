import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {Readable} from 'node:stream';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import express from 'express';
import {createMailboxConnections,invoiceMime,listMessages,readAttachment,readMessage,withMailbox} from '../src/services/store-mailbox.js';
import {createStoreEmailRouter} from '../src/routes/store-email.js';
import {staffRequestCapability,validStaffCapabilities,staffProfiles} from '../../shared/backoffice-staff.mjs';

const PDF=Buffer.concat([Buffer.from('%PDF-1.7\n'),Buffer.alloc(200,65)]);
const box={exists:20,uidValidity:7n};
const structure={type:'multipart/mixed',childNodes:[{type:'multipart/alternative',childNodes:[{type:'text/plain',part:'1.1'},{type:'text/html',part:'1.2'}]},
  {type:'application/octet-stream',part:'2',encoding:'base64',size:1000,disposition:'attachment',dispositionParameters:{filename:'ΤΔΑ/12.pdf'}}]};
function client(overrides={}){
  const calls=[],row=uid=>({uid:Number(uid),envelope:{subject:'Θέμα '+uid,from:[{name:'Προμηθευτής',address:'a@b.gr'}]},internalDate:new Date('2026-12-25T10:00:00Z'),flags:new Set(),bodyStructure:structure});
  return {calls,on(){},close(){calls.push('close')},async connect(){calls.push('connect')},async mailboxOpen(name,options){calls.push([name,options]);return box},
    async search(query){calls.push(query);return Array.from({length:20},(_,i)=>i+1)},async fetchAll(range){return range.split(',').map(row)},async fetchOne(uid){return Number(uid)<=20?row(uid):false},
    async download(uid,part){calls.push([uid,part]);return {content:Readable.from([part==='2'?PDF:Buffer.from('Κείμενο '+part)])}},...overrides};
}

test('mailbox is opened read only, pages do not overlap and attachments keep their bytes',async()=>{
  const c=client(),run=work=>withMailbox({address:'s@gmail.com',password:'x'},work,{connect:()=>c});
  const first=await run((m,b)=>listMessages(m,b)),second=await run((m,b)=>listMessages(m,b,{before:first.before}));
  assert.deepEqual(c.calls.find(Array.isArray),['INBOX',{readOnly:true}]);
  assert.equal(first.messages.length,15);assert.deepEqual(second.messages.map(m=>m.id),['7-5','7-4','7-3','7-2','7-1']);assert.equal(second.before,null);
  assert.deepEqual([first.messages[0].from,first.messages[0].attachments,first.messages[0].unread],['Προμηθευτής <a@b.gr>',1,true]);
  await run((m,b)=>listMessages(m,b,{onlyFiles:true}));assert.deepEqual(c.calls.filter(x=>x.gmraw),[{gmraw:'has:attachment'}]);
  const message=await run((m,b)=>readMessage(m,b,'7-3'));assert.equal(message.text,'Κείμενο 1.1');assert.equal(message.html,'');assert.deepEqual(message.attachments,[{index:0,name:'ΤΔΑ_12.pdf',size:730}]);
  assert.ok((await run((m,b)=>readAttachment(m,b,'7-3',0))).bytes.equals(PDF));
  for(const id of ['8-3','7-99','x','7-3;1'])await assert.rejects(run((m,b)=>readMessage(m,b,id)),{status:404});
  await assert.rejects(run((m,b)=>readAttachment(m,b,'7-3',4)),{status:404});
  assert.equal(c.calls.filter(x=>x==='connect').length,c.calls.filter(x=>x==='close').length);
});

test('provider errors never leak and a stuck mailbox is closed',async()=>{
  const secret='imap says s@gmail.com abcdefghijklmnop',go=(over,options)=>withMailbox({address:'e@gmail.com',password:'p'},()=>new Promise(()=>{}),{connect:()=>client(over),...options});
  await assert.rejects(go({async connect(){throw Object.assign(new Error(secret),{authenticationFailed:true})}}),e=>e.status===409&&!e.message.includes('imap'));
  await assert.rejects(go({async connect(){throw new Error(secret)}}),e=>e.status===502&&!e.message.includes('imap'));
  await assert.rejects(go({},{totalMs:20}),{status:502});
  assert.equal(invoiceMime(PDF),'application/pdf');assert.throws(()=>invoiceMime(Buffer.from('MZ executable')),{status:400});
});

const users={
  owner:{tokenType:'BACKOFFICE_USER',sessionId:'s',id:'owner',role:'OWNER',companyId:'c',email:'o@x.gr',fullName:'Ιδιοκτήτης'},
  stranger:{tokenType:'BACKOFFICE_USER',sessionId:'s',id:'stranger',role:'OWNER',companyId:'other'},
  support:{tokenType:'BACKOFFICE_USER',sessionId:'s',id:'owner',role:'OWNER',companyId:'c',supportContext:{}},
  admin:{tokenType:'BACKOFFICE_USER',sessionId:'s',id:'admin',role:'SUPER_ADMIN',companyId:'platform',isSuperAdmin:true},
  staff:{tokenType:'BACKOFFICE_USER',sessionId:'s',id:'staff',staffAccess:true,companyId:'c',role:'EMPLOYEE'},
  pos:{tokenType:'STORE_OPERATOR',operatorSessionId:'p',id:'op',operatorId:'op',companyId:'c',storeId:'store',fullName:'Χειριστής'},
  elsewhere:{tokenType:'STORE_OPERATOR',operatorSessionId:'p',id:'op',operatorId:'op',companyId:'c',storeId:'other'},
  chat:{tokenType:'STORE_CHAT_OPERATOR',id:'op',companyId:'c',storeId:'store'}
};
test('live permissions, connection only by owner or Super Admin, and one path to the invoice inbox',async t=>{
  let posAllowed=true,staffAllowed=true;const saved=[],uploads=[],opened=[];
  const db={$queryRaw:async(strings,...values)=>{const sql=strings.join('?');
    if(sql.includes('FROM "Store" s'))return values[0]==='store'?[{id:'store',companyId:'c'}]:[];
    if(sql.includes('"StoreOperatorCredential"'))return [{allowed:posAllowed}];
    if(sql.includes('FROM "User" u'))return [{role:values.at(-1)==='admin'?'SUPER_ADMIN':'OWNER',owns:values.at(-1)==='owner'}];
    throw new Error('unexpected sql')}};
  const connections={address:async()=>'store@gmail.com',credentials:async scope=>({address:'store@gmail.com',scope}),save:async(scope,value)=>saved.push([scope.actorId,value]),remove:async scope=>saved.push([scope.actorId,null])};
  const app=express();app.use(express.json(),(req,res,next)=>{req.user=users[req.get('actor')];req.staffGrant={capability:'invoices.upload-original'};next()});
  app.use('/e',createStoreEmailRouter({db,connections,staffGrant:async()=>{if(!staffAllowed)throw Object.assign(new Error('Δεν υπάρχει δικαίωμα.'),{status:403})},
    mailbox:async(credentials,work)=>{opened.push(credentials);return work(client(),box)},upload:async(_,req)=>{uploads.push(req);return {id:'inbox',status:'RECEIVED'}}}));
  const server=app.listen(0,'127.0.0.1');t.after(()=>server.close());await once(server,'listening');
  const call=async(actor,path,method='GET',body)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}/e/${path}`,{method,headers:{actor,'content-type':'application/json'},body:body&&JSON.stringify(body)});return {status:r.status,cache:r.headers.get('cache-control'),body:await r.json()}};
  for(const [actor,manage] of [['owner',true],['admin',true],['staff',false],['pos',false]]){const r=await call(actor,'store/status');assert.deepEqual([r.status,r.body,r.cache],[200,{address:'store@gmail.com',canManage:manage},'private, no-store'],actor)}
  for(const actor of ['stranger','support','elsewhere','chat','nobody'])for(const path of ['store/status','store/messages','store/messages/7-3/attachments/0'])assert.equal((await call(actor,path)).status,403,actor+path);
  assert.equal((await call('owner','missing/status')).status,403);assert.equal(opened.length,0);
  const good={address:' Store@Gmail.com ',password:'abcd efgh ijkl mnop'};
  for(const actor of ['staff','pos','stranger']){assert.equal((await call(actor,'store/connection','PUT',good)).status,403);assert.equal((await call(actor,'store/connection','DELETE')).status,403)}
  for(const bad of [{...good,password:'my-normal-password'},{...good,address:'x'},{...good,host:'evil.example'}])assert.equal((await call('owner','store/connection','PUT',bad)).status,400);
  assert.equal(saved.length,0);assert.equal(opened.length,0);
  const connected=await call('owner','store/connection','PUT',good);assert.deepEqual(connected.body,{address:'store@gmail.com',canManage:true});
  assert.deepEqual(saved,[['owner',{address:'store@gmail.com',password:'abcdefghijklmnop'}]]);assert.equal(opened.length,1,'tested before it is stored');
  assert.equal((await call('pos','store/messages')).body.messages.length,15);
  assert.equal(Buffer.from((await call('pos','store/messages/7-3/attachments/0')).body.data,'base64').equals(PDF),true);
  for(const actor of ['owner','staff','pos'])assert.equal((await call(actor,'store/messages/7-3/attachments/0/inbox','POST',{})).status,200);
  assert.deepEqual(uploads.map(u=>[u.user.id,u.user.staffAccess===true,u.body.storeId,u.body.responsibleName]),[['owner',false,'store','Ιδιοκτήτης'],['staff',true,'store',undefined],[null,false,'store','Χειριστής']]);
  assert.ok(uploads.every(u=>u.body.file.dataUrl.startsWith('data:application/pdf;base64,')&&u.body.note==='Από email: Θέμα 3'));
  posAllowed=false;staffAllowed=false;for(const actor of ['pos','staff'])assert.equal((await call(actor,'store/messages')).status,403);
});

test('staff permission is explicit, read only and separate from the invoice upload permission',()=>{
  assert.equal(staffRequestCapability('GET','/api/store-email/s/messages/7-3/attachments/0'),'store-email.read');
  assert.equal(staffRequestCapability('GET','/api/store-email/s/status'),'store-email.read');
  assert.equal(staffRequestCapability('POST','/api/store-email/s/messages/7-3/attachments/0/inbox'),'invoices.upload-original');
  for(const [method,path] of [['PUT','/api/store-email/s/connection'],['DELETE','/api/store-email/s/connection'],['GET','/api/store-email/s/other']])assert.equal(staffRequestCapability(method,path),null);
  assert.equal(validStaffCapabilities(['invoices.read','store-email.read']),true);
  for(const profile of Object.values(staffProfiles))assert.equal(profile.capabilities.includes('store-email.read'),false);
});

test('stored connection: real SQL, encrypted password, replace and erase',{skip:!(process.env.CI==='true'&&/@localhost:5432\/myworkstation_test/.test(process.env.DATABASE_URL||''))},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{STORE_INTEGRATION_KIND_CONSTRAINT_SQL}=await import('../src/store-integration-bootstrap.js');
  assert.match(STORE_INTEGRATION_KIND_CONSTRAINT_SQL,/'EMAIL'/);
  const prisma=new PrismaClient(),key=process.env.INTEGRATION_CREDENTIALS_KEY;process.env.INTEGRATION_CREDENTIALS_KEY='synthetic-key';
  try{await prisma.$transaction(async tx=>{
    for(const sql of ['CREATE TEMP TABLE "StoreIntegrationCredential" ("id" TEXT PRIMARY KEY,"companyId" TEXT,"storeId" TEXT,"kind" TEXT,"providerName" TEXT,"environment" TEXT,"credentialsEnc" TEXT,"accountHint" TEXT,"enabled" BOOLEAN,"updatedBy" TEXT,"updatedAt" TIMESTAMPTZ DEFAULT NOW(),UNIQUE("storeId","kind")) ON COMMIT DROP',
      'CREATE TEMP TABLE "Company" ("id" TEXT,"active" BOOLEAN) ON COMMIT DROP','CREATE TEMP TABLE "Store" ("id" TEXT,"companyId" TEXT,"active" BOOLEAN) ON COMMIT DROP',
      'CREATE TEMP TABLE "User" ("id" TEXT,"companyId" TEXT,"role" TEXT) ON COMMIT DROP','CREATE TEMP TABLE "OwnerCompanyAccess" ("ownerId" TEXT,"companyId" TEXT) ON COMMIT DROP',
      'CREATE TEMP TABLE "StoreOperatorCredential" ("id" TEXT,"companyId" TEXT,"storeId" TEXT,"employeeId" TEXT,"active" BOOLEAN) ON COMMIT DROP','CREATE TEMP TABLE "StoreOperatorProfile" ("companyId" TEXT,"storeId" TEXT,"employeeId" TEXT,"permissions" JSONB,"posAccess" BOOLEAN) ON COMMIT DROP',
      `INSERT INTO "Company" VALUES ('c',true),('platform',true)`,`INSERT INTO "Store" VALUES ('store','c',true)`,`INSERT INTO "User" VALUES ('owner','home','OWNER'),('stranger','other','OWNER'),('admin','platform','SUPER_ADMIN')`,`INSERT INTO "OwnerCompanyAccess" VALUES ('owner','c')`,
      `INSERT INTO "StoreOperatorCredential" VALUES ('op','c','store','e',true)`,`INSERT INTO "StoreOperatorProfile" VALUES ('c','store','e','{"storeEmailRead":true}',true)`])await tx.$executeRawUnsafe(sql);
    const events=[],db={$queryRaw:(...a)=>tx.$queryRaw(...a),$executeRaw:(...a)=>tx.$executeRaw(...a),$transaction:work=>work(db),authAudit:{create:async({data})=>events.push(data.event)}};
    const store=createMailboxConnections(db),scope={companyId:'c',storeId:'store',actorId:'owner'};
    assert.equal(await store.address(scope),null);await assert.rejects(store.credentials(scope),{status:409});
    await store.save(scope,{address:'a@gmail.com',password:'first'});await store.save(scope,{address:'b@gmail.com',password:'second'});
    assert.equal(await store.address(scope),'b@gmail.com');assert.deepEqual(await store.credentials(scope),{address:'b@gmail.com',password:'second'});assert.equal(await store.address({...scope,companyId:'other'}),null);
    const rows=await tx.$queryRaw`SELECT "credentialsEnc" FROM "StoreIntegrationCredential"`;assert.equal(rows.length,1);assert.doesNotMatch(rows[0].credentialsEnc,/second/);
    const app=express();app.use((req,res,next)=>{req.user=users[req.get('actor')];next()});app.use('/e',createStoreEmailRouter({db}));
    const server=app.listen(0,'127.0.0.1');await once(server,'listening');
    try{for(const [actor,status] of [['owner',200],['admin',200],['pos',200],['stranger',403],['elsewhere',403]])assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/e/store/status`,{headers:{actor}})).status,status,actor)}finally{server.close()}
    await store.remove(scope);assert.equal((await tx.$queryRaw`SELECT 1 FROM "StoreIntegrationCredential"`).length,0);
    assert.deepEqual(events,['STORE_EMAIL_CONNECTED:c:store','STORE_EMAIL_CONNECTED:c:store','STORE_EMAIL_DISCONNECTED:c:store']);
  },{timeout:20000})}finally{await prisma.$disconnect();key===undefined?delete process.env.INTEGRATION_CREDENTIALS_KEY:process.env.INTEGRATION_CREDENTIALS_KEY=key}
});

test('mounted window: connect, list, safe text, archive, denied and no settings for staff',async()=>{
  const {build}=await import('esbuild'),{JSDOM}=await import('jsdom');
  const bundle=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/store/StoreEmail.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom'],loader:{'.css':'empty'}});
  const m={exports:{}};new Function('require','module','exports',bundle.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);
  const dom=new JSDOM('<div id="root"></div>',{url:'https://synthetic.invalid'}),keys=['window','document','navigator','HTMLElement','Event','FormData','IS_REACT_ACT_ENVIRONMENT'],prior=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
  const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React,root=createRoot(document.getElementById('root')),calls=[];
  let status={address:null,canManage:true},fail=null;
  const api=async(path,options={})=>{calls.push([options.method||'GET',path,options.body]);if(fail)throw new Error(fail);
    if(path.endsWith('/status'))return status;if(path.endsWith('/connection'))return status={address:'store@gmail.com',canManage:true};
    if(path.endsWith('/inbox'))return {id:'x'};if(path.includes('/messages?'))return {messages:[{id:'7-3',subject:'Τιμολόγιο',from:'Προμηθευτής',date:'2026-12-25T10:00:00Z',unread:true,attachments:1}],before:path.includes('before')?null:3};
    return {id:'7-3',subject:'Τιμολόγιο',from:'Προμηθευτής',date:'2026-12-25T10:00:00Z',text:'',html:'<p>Καλημέρα</p><img src=x onerror="window.hacked=1"><script>window.hacked=1</script>',attachments:[{index:0,name:'t.pdf',size:2048}]}};
  const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(text)),click=text=>act(async()=>{button(text).click();await new Promise(r=>setTimeout(r,5))});
  const render=props=>act(async()=>root.render(React.createElement(m.exports.default,{api,storeId:'store',storeName:'Ψυχικό',...props})));
  try{
    await render();assert.equal(calls.length,0);await click('Email καταστήματος');assert.match(document.body.textContent,/Σύνδεση Gmail του καταστήματος/);
    document.querySelector('[name=address]').value='store@gmail.com';document.querySelector('[name=password]').value='abcd efgh ijkl mnop';
    await act(async()=>{document.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,5))});
    assert.deepEqual(calls.find(c=>c[0]==='PUT').slice(1),['/api/store-email/store/connection',JSON.stringify({address:'store@gmail.com',password:'abcd efgh ijkl mnop'})]);
    assert.match(document.body.textContent,/store@gmail\.com[\s\S]*Τιμολόγιο[\s\S]*12:00/);
    await click('Με συνημμένα');assert.match(calls.at(-1)[1],/attachments=1/);await click('Παλιότερα');assert.match(calls.at(-1)[1],/before=3/);await click('Νεότερα');
    await click('Προμηθευτής');assert.match(document.querySelector('pre').textContent,/^Καλημέρα$/);assert.equal(document.querySelector('.store-email img'),null);assert.equal(dom.window.hacked,undefined);
    await click('Στη θυρίδα τιμολογίων');assert.deepEqual(calls.at(-1).slice(0,2),['POST','/api/store-email/store/messages/7-3/attachments/0/inbox']);assert.match(document.querySelector('.good').textContent,/μπήκε στη θυρίδα/);
    await click('Κλείσιμο');assert.equal(document.querySelector('[role=dialog]'),null);
    status={address:'store@gmail.com',canManage:false};await render({canArchive:false});await click('Email καταστήματος');assert.equal(button('Σύνδεση email'),undefined);await click('Προμηθευτής');assert.equal(button('Στη θυρίδα τιμολογίων'),undefined);assert.ok(button('Λήψη'));await click('Κλείσιμο');
    status={address:null,canManage:false};await click('Email καταστήματος');assert.match(document.body.textContent,/Τη σύνδεση την κάνει ο ιδιοκτήτης/);await click('Κλείσιμο');
    fail='Δεν έχετε δικαίωμα για αυτή τη λειτουργία.';await click('Email καταστήματος');assert.match(document.querySelector('[role=alert]').textContent,/Δεν έχετε δικαίωμα/);
  }finally{await act(async()=>root.unmount());dom.window.close();for(const[k,d]of prior)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]}
});

test('26/12: store without Gmail sees only mail addressed to its MyWorkStation address in the central mailbox',async()=>{
  const box={uidValidity:7,exists:3},env=(to,cc=[])=>({envelope:{to:to.map(address=>({address})),cc:cc.map(address=>({address})),from:[{address:'sup@x.gr'}],subject:'Καρτέλα'},internalDate:new Date('2026-12-26T10:00:00Z'),flags:new Set(),bodyStructure:{type:'text/plain',part:'1'}});
  const mail={1:env(['diadoxou@myworkstation.gr']),2:env(['kat@myworkstation.gr']),3:env(['other@x.gr'],['Diadoxou@myworkstation.gr'])},searches=[];
  const c={async search(q){searches.push(q);return [1,2,3]},async fetchAll(list){return list.split(',').map(Number).map(uid=>({uid,...mail[uid]}))},async fetchOne(uid){return mail[uid]?{uid:Number(uid),...mail[uid]}:null},
    async download(){return {content:(async function*(){yield Buffer.from('κείμενο')})()}}};
  const list=await listMessages(c,box,{onlyTo:'diadoxou@myworkstation.gr'});
  assert.deepEqual(searches[0],{or:[{to:'diadoxou@myworkstation.gr'},{cc:'diadoxou@myworkstation.gr'}]});
  assert.deepEqual(list.messages.map(m=>m.id),['7-3','7-1']);
  assert.equal((await readMessage(c,box,'7-1','diadoxou@myworkstation.gr')).text,'κείμενο');
  await assert.rejects(readMessage(c,box,'7-2','diadoxou@myworkstation.gr'),{status:404});
  await assert.rejects(readAttachment(c,box,'7-2',0,'diadoxou@myworkstation.gr'),{status:404});
  const db={async $queryRaw(){return []}},prev=process.env.MAIL_FROM;
  const envVars={MAIL_FROM:'support@myworkstation.gr',SMTP_HOST:'smtp.mail.gr',SMTP_USER:'support@myworkstation.gr',SMTP_PASSWORD:'p',IMAP_HOST:'imap.mail.gr'};
  const conns=createMailboxConnections(db,{env:envVars}),scope={companyId:'c',storeId:'cmulmjjoc000qqlbf2bn2ifj0'};
  assert.deepEqual(await conns.source(scope),{address:'diadoxou@myworkstation.gr',source:'MYWORKSTATION'});
  const cred=await conns.credentials(scope);
  assert.equal(cred.central,true);assert.equal(cred.onlyTo,'diadoxou@myworkstation.gr');assert.equal(cred.host,'imap.mail.gr');
  assert.deepEqual(await conns.source({companyId:'c',storeId:'unknown'}),{address:null,source:null});
  await assert.rejects(conns.credentials({companyId:'c',storeId:'unknown'}),{status:409});
  assert.equal(prev,process.env.MAIL_FROM);
});
