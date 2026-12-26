import test from 'node:test';import assert from 'node:assert/strict';import {once} from 'node:events';import vm from 'node:vm';import express from 'express';
import {readFile} from 'node:fs/promises';import {mount} from './helpers/store-chat-mount.mjs';import {ownerToolRequest} from '../../shared/backoffice-owner-tools.mjs';
import phone,{mobileUploads} from '../src/routes/mobile-invoice-upload.js';
const png='data:image/png;base64,'+Buffer.from('synthetic photo').toString('base64'),other='data:image/png;base64,'+Buffer.from('another photo').toString('base64');

// The two real chat handlers, with only the store lookup and settings replaced.
async function chatRoutes(state){
  const source=await readFile(new URL('../src/routes/store-chat.js',import.meta.url),'utf8');
  const from=source.indexOf('router.post("/stores/:storeId/photo-sessions"'),to=source.indexOf('router.post("/stores/:storeId/messages",async');assert.ok(from>0&&to>from);
  const router=express.Router(),crypto=await import('node:crypto');
  new Function('router','storeFor','chatSettings','mobileUploads','crypto',source.slice(from,to))(router,async(req,res)=>state.denied?(res.status(403).json({error:'x'}),null):{id:req.params.storeId,companyId:'c'},async()=>state.settings,mobileUploads,crypto.default);
  return router;
}
test('one photo goes from an unsigned phone only to the same person and store, once, and never sends a message',async t=>{
  const state={settings:{photosEnabled:true,pdfEnabled:true}},app=express();app.use(express.json({limit:'6mb'}));
  app.use('/mobile-invoice-upload',phone);app.use((req,res,next)=>{req.user={id:req.get('actor')};next()},await chatRoutes(state));
  const server=app.listen(0,'127.0.0.1');t.after(()=>{server.close();mobileUploads.clear()});await once(server,'listening');const root=`http://127.0.0.1:${server.address().port}`;
  const call=async(path,actor='a',method='GET',body)=>{const r=await fetch(root+path,{method,headers:{actor,'content-type':'application/json'},body:body&&JSON.stringify(body)});return {status:r.status,cache:r.headers.get('cache-control'),body:await r.json()}};
  const made=await call('/stores/s/photo-sessions','a','POST',{});assert.equal(made.status,201);const link=new URL(made.body.url).pathname,own=`/stores/s/photo-sessions/${made.body.id}`;
  assert.match(link,/^\/mobile-invoice-upload\/[0-9a-f-]{36}\/[\w-]{32}$/);assert.deepEqual((await call(own)).body,{status:'WAITING'});
  const page=await (await fetch(root+link)).text();assert.match(page,/Φωτογραφία για το Chat/);assert.doesNotMatch(page,/τιμολόγιο/i);
  new vm.Script(/<script>([\s\S]*)<\/script>/.exec(page)[1]);
  assert.equal((await call(link.replace(/.$/,'!'),'','POST',{dataUrl:png})).status,404);
  assert.equal((await call(link,'','POST',{dataUrl:'data:text/html;base64,PGI+'})).status,400);
  assert.equal((await call(link,'','POST',{dataUrl:png,filename:'f.png'})).status,200);assert.equal((await call(link,'','POST',{dataUrl:png,filename:'f.png'})).status,200,'a lost answer can be repeated');
  assert.equal((await call(link,'','POST',{dataUrl:other})).status,409);
  assert.equal((await call(own,'b')).status,404);assert.equal((await call(own.replace('/s/','/s2/'))).status,404);
  const got=await call(own);assert.deepEqual([got.body,got.cache],[{dataUrl:png,filename:'f.png',mimeType:'image/png'},'private, no-store']);
  mobileUploads.set('invoice',{companyId:'c',storeId:'s',ownerId:'a',token:'t',expires:Date.now()+1000,dataUrl:png});assert.equal((await call('/stores/s/photo-sessions/invoice')).status,404,'invoice sessions stay separate');
  mobileUploads.get(made.body.id).expires=0;assert.equal((await call(own)).status,404);assert.equal((await fetch(root+link)).status,404);
  state.settings={photosEnabled:true,pdfEnabled:false};const photos=await call('/stores/s/photo-sessions','a','POST',{});assert.equal((await call(new URL(photos.body.url).pathname,'','POST',{dataUrl:'data:application/pdf;base64,JVBERg=='})).status,400);
  state.settings={photosEnabled:false,pdfEnabled:true};assert.equal((await call('/stores/s/photo-sessions','a','POST',{})).status,403);
  state.denied=true;assert.equal((await call('/stores/s/photo-sessions','a','POST',{})).status,403);
});
test('the invoice page keeps its own text, limits and script',async t=>{
  const app=express();app.use('/m',phone);mobileUploads.set('i',{companyId:'c',storeId:'s',token:'t',maxFiles:5,expires:Date.now()+9999});
  const server=app.listen(0,'127.0.0.1');t.after(()=>{server.close();mobileUploads.clear()});await once(server,'listening');
  const page=await (await fetch(`http://127.0.0.1:${server.address().port}/m/i/t`)).text();
  assert.match(page,/Ανέβασε τιμολόγιο[\s\S]*Έως 5 φωτογραφίες ή ένα PDF[\s\S]*Αποστολή όλων/);assert.match(page,/if\(true&&Math\.max\(width,height\)<900\|\|true&&/);assert.match(page,/Math\.min\(1,3000\/Math/);assert.match(page,/timologio-kinito\.jpg/);new vm.Script(/<script>([\s\S]*)<\/script>/.exec(page)[1]);
});
test('staff who may take part in Chat reach only their own store',()=>{
  const p='/api/store-chat/stores/s1/photo-sessions';
  assert.ok(ownerToolRequest('chat.participate','POST',p,'s1'));assert.ok(ownerToolRequest('chat.participate','GET',p+'/x','s1'));
  assert.equal(ownerToolRequest('chat.participate','POST',p,'s2'),null);assert.equal(ownerToolRequest('chat.participate','DELETE',p+'/x','s1'),null);
});
test('mounted Chat: QR, photo waits as a draft, cancel and disabled photos',async()=>{
  const calls=[];let photosEnabled=true,ready=false;
  const h=await mount(async(path,options={})=>{calls.push([options.method||'GET',path]);
    if(path.endsWith('/photo-sessions'))return {id:'p1',url:'https://fixture.invalid/mobile-invoice-upload/p1/t'};if(path.includes('/photo-sessions/'))return ready?{dataUrl:png,filename:'foto-chat.jpg',mimeType:'image/png'}:{status:'WAITING'};
    return {store:{id:path.split('/stores/')[1][0],companyId:'company'},topic:new URL(path,'https://f.invalid').searchParams.get('topic'),topicsAvailable:true,rows:[],interactionsAvailable:true,settings:{photosEnabled,pdfEnabled:true},permissions:{}}},{url:'https://fixture.invalid/pos'});
  const button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(text)),wait=ms=>h.act(async()=>{await new Promise(r=>setTimeout(r,ms))}),click=async text=>{await h.act(async()=>button(text).click());await wait(60)};
  const open=async()=>{await h.act(async()=>document.querySelector('.chat-add').click())},qr=()=>document.querySelector('.store-chat-phone-photo img');
  try{
    await h.render('a');await open();await click('Φωτογραφία από κινητό');assert.match(qr().src,/^data:image\/png/);
    await click('Ακύρωση QR');assert.ok(!qr());const polls=()=>calls.filter(c=>c[1].includes('/photo-sessions/')).length,stopped=polls();await wait(2300);assert.equal(polls(),stopped);
    await click('Φωτογραφία από κινητό');await wait(2300);assert.ok(!document.querySelector('.store-chat-selected-file'));
    ready=true;await wait(2300);assert.equal(document.querySelector('.store-chat-selected-file').textContent,'foto-chat.jpg');assert.ok(!qr());
    assert.equal(calls.filter(c=>c[0]==='POST'&&c[1].endsWith('/messages')).length,0,'only the person sends');
    photosEnabled=false;await h.render('b');await wait(20);await open();assert.ok(!button('Φωτογραφία από κινητό'));
  }finally{await h.close()}
  const own=await mount(async path=>({store:{id:'a',companyId:'company'},topic:new URL(path,'https://f.invalid').searchParams.get('topic'),topicsAvailable:true,rows:[],interactionsAvailable:true,settings:{photosEnabled:true,pdfEnabled:true},permissions:{}}));
  try{await own.render('a');await own.act(async()=>document.querySelector('.chat-add').click());assert.doesNotMatch(document.body.textContent,/Φωτογραφία από κινητό/,'the phone Chat already has its camera')}finally{await own.close()}
});
