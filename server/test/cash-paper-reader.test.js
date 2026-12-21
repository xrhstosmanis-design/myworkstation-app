import {walletReviewEvidence,sanitizeWalletReviewEvidence} from '../src/services/ai-owner-wallet-review-evidence.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createCashPaperReader} from '../src/services/cash-paper-reader.js';
import {createCashPaperProvider} from '../src/services/cash-paper-provider.js';
import {normalizePaper} from '../src/services/cash-paper-contract.js';
import sharp from 'sharp';
const raw={dateText:'21/10/2026',documentDate:'2026-10-21',operatorText:'Test',shiftText:'Morning',notes:[],lines:[{kind:'CASHBOX',label:'Cashbox',amountText:'10',quantityText:null,timeText:null,uncertain:false}]};
const scope={companyId:'c',storeId:'s',generation:'0'},actor={id:'actor'},request={messageId:'m',checksum:'a'.repeat(64)};
function fixture(){let state={status:'NOT_READ'},calls=0,completeFails=false,generation='0',pending;const repository={generation:async()=>generation,source:async()=>({bytes:Buffer.from('test')}),get:async()=>state,claim:async()=>{if(state.status!=='NOT_READ')return{claimed:false,state};state={status:'PENDING'};return{claimed:true,state}},complete:async(_s,_a,_m,_c,result)=>{if(completeFails)throw Error('lost completion');state=result;return state;}};const provider={configuration(){},prepare:async()=>[],read:async()=>{calls++;return pending?await pending:raw;}};return {repository,provider,get calls(){return calls},get state(){return state},set pending(v){pending=v},set completeFails(v){completeFails=v},set generation(v){generation=v}};}
test('durable intent reuses an uncertain or successful outcome and makes only one paid call under overlapping requests',async()=>{
 const f=fixture();let release;f.pending=new Promise(resolve=>release=resolve);const reader=createCashPaperReader(f),first=reader.read(scope,actor,request);
 while(!f.calls)await new Promise(resolve=>setImmediate(resolve));
 const second=await reader.read(scope,actor,request);assert.equal(second.status,'PENDING');assert.equal(f.calls,1);release(raw);assert.equal((await first).status,'EXTRACTED_UNVERIFIED');
 assert.equal((await reader.read(scope,actor,request)).reused,true);assert.equal(f.calls,1);
});
test('original image preparation decodes bounded pixels; broken image/PDF fail before provider dispatch',async()=>{
 let paid=0;
 const provider=createCashPaperProvider({env:{OPENAI_API_KEY:'synthetic'},meter:async()=>{paid++;throw Error('unexpected dispatch')}});
 const bytes=await sharp({create:{width:12,height:8,channels:4,background:'#ff000080'}})
  .composite([{input:{create:{width:4,height:4,channels:4,background:'#0000ff'}},top:0,left:0}])
  .png().toBuffer();
 const prepared=await provider.prepare({mimeType:'image/png',bytes,filename:'paper.png'});
 assert.equal(prepared.length,2);assert(prepared.every(view=>view.type==='input_image'));
 const output=await sharp(Buffer.from(prepared[0].image_url.split(',')[1],'base64')).metadata();assert.equal(output.format,'jpeg');assert.equal(output.width,12);assert.equal(output.height,8);
 const [original,rotated]=await Promise.all(prepared.map(view=>sharp(Buffer.from(view.image_url.split(',')[1],'base64')).raw().toBuffer()));
 assert(original[2]>original[0]);
 assert(rotated[2]<rotated[0]);
 assert(rotated.at(-1)>rotated.at(-3));
 await assert.rejects(provider.prepare({mimeType:'image/png',bytes:Buffer.from('broken'),filename:'broken.png'}));
 await assert.rejects(provider.prepare({mimeType:'application/pdf',bytes:Buffer.from('%PDF-broken'),filename:'broken.pdf'}));assert.equal(paid,0);
});
test('lost completion, bad provider output and stale generation never authorize an automatic paid retry',async()=>{
 const f=fixture();f.completeFails=true;const reader=createCashPaperReader(f);await assert.rejects(reader.read(scope,actor,request),/lost completion/);assert.equal((await reader.read(scope,actor,request)).status,'PENDING');assert.equal(f.calls,1);
 const bad=fixture();bad.provider.read=async()=>{throw Error('unknown provider outcome')};const b=createCashPaperReader(bad);assert.equal((await b.read(scope,actor,request)).status,'REQUIRES_REVIEW');assert.equal((await b.read(scope,actor,request)).reused,true);
 const stale=fixture();stale.generation='1';await assert.rejects(createCashPaperReader(stale).read(scope,actor,request),e=>e.code==='STORE_LIFECYCLE_STALE_GENERATION');assert.equal(stale.calls,0);assert.equal(stale.state.status,'NOT_READ');
});
test('bad original preparation and capacity refusal happen before durable intent or paid dispatch',async()=>{
 const f=fixture();f.provider.prepare=async()=>{throw Error('bad photo')};await assert.rejects(createCashPaperReader(f).read(scope,actor,request),/bad photo/);assert.equal(f.calls,0);assert.equal(f.state.status,'NOT_READ');
 const busy=fixture();await assert.rejects(createCashPaperReader({...busy,maxActive:0}).read(scope,actor,request),e=>e.status===429);assert.equal(busy.calls,0);assert.equal(busy.state.status,'NOT_READ');
});
test('provider uses the existing scoped wallet adapter, no tools/storage, strict extraction and one original input with no real network',async()=>{
 let calls=0,billed,settings;
 const provider=createCashPaperProvider({env:{OPENAI_API_KEY:'synthetic-key',OPENAI_COMMAND_CENTER_MODEL:'gpt-5-mini'},meter:async(s,p,invoke)=>{billed=s;settings=p;return invoke(p)},transport:async(url,options)=>{calls++;assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(options.method,'POST');return{ok:true,json:async()=>({output_text:JSON.stringify(raw)})}}});
 const out=await provider.read(scope,[{type:'input_image',image_url:'data:image/jpeg;base64,SYNTHETIC',detail:'high'}]);assert.deepEqual(out,raw);assert.equal(calls,1);assert.equal(billed.feature,'CASH_PAPER_READING');assert.equal(billed.storeId,'s');assert.equal(settings.store,false);assert.equal(settings.tools,undefined);assert.equal(settings.text.format.strict,true);assert.equal(settings.input[0].content.filter(c=>c.type==='input_image').length,1);
 assert.throws(()=>createCashPaperProvider({env:{}}).configuration(),e=>e.code==='CASH_PAPER_PROVIDER_UNAVAILABLE');
 const invalid=createCashPaperProvider({env:{OPENAI_API_KEY:'synthetic'},meter:async()=>({response:{ok:true},raw:{output_text:'not json'}})});await assert.rejects(invalid.read(scope,[]),e=>e.code==='CASH_PAPER_INVALID_RESULT');
});

test('provider preserves the original null ISO extraction while deterministic projection can reuse its printed date',async()=>{
 const original={...raw,dateText:'27/10/2026',documentDate:null};let calls=0,settings;
 const provider=createCashPaperProvider({env:{OPENAI_API_KEY:'synthetic'},meter:async(_scope,request)=>{
  calls++;settings=request;return {response:{ok:true},raw:{output_text:JSON.stringify(original)}};
 }});
 const result=await provider.read(scope,[]);
 assert.deepEqual(result,original);assert.equal(result.documentDate,null);assert.equal(calls,1);
 assert.match(settings.instructions,/DD\/MM\/YYYY/);
 assert.equal(normalizePaper(result).documentDate,'2026-10-27');
 assert.equal(normalizePaper(result).documentDate,'2026-10-27');
 assert.equal(result.documentDate,null);assert.equal(calls,1);
});

test('one mixed photograph requests notebook sections before separate printed slips in the same metered call',async()=>{
 const scene=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="384" height="256">
  <rect width="384" height="256" fill="#eeeae0"/>
  <path fill="#fff" d="M22 18h110v62H22z M25 94h106v60H25z M28 166h107v67H28z"/>
  <path stroke="#1b3f6d" stroke-width="2" d="M188 33h111 M187 48h150 M189 59h92 M188 104h98 M188 120h147 M188 132h84 M188 175h105 M188 191h154 M188 203h91"/>
 </svg>`);
 const bytes=await sharp(scene).png().toBuffer();
 const lines=[];
 for(const [name,amount] of [['Άννα','100,00'],['Βασίλης',null],['Γιώργος','300,00']]){
  lines.push({kind:'OTHER',label:'Χειριστής: '+name,amountText:null,quantityText:null,timeText:null,uncertain:false});
  lines.push({kind:'OPENING_CASH',label:'ΑΡΧ. Τ.',amountText:amount,quantityText:null,timeText:null,uncertain:amount===null});
 }
 lines.push({kind:'EFTPOS',label:'Τυπωμένο σύνολο',amountText:'42,30',quantityText:null,timeText:'11:00',uncertain:false});
 const expected={...raw,dateText:'3 Νοεμβρίου',documentDate:null,operatorText:null,shiftText:null,lines};
 let reservations=0,calls=0;
 const provider=createCashPaperProvider({env:{OPENAI_API_KEY:'synthetic'},meter:async(activity,settings,dispatch)=>{
  reservations++;assert.equal(activity.feature,'CASH_PAPER_READING');
  return dispatch(settings);
 },transport:async(_url,options)=>{
  calls++;
  const request=JSON.parse(options.body);
  assert.equal(request.input[0].content.filter(item=>item.type==='input_image').length,2);
  assert.equal(request.max_output_tokens,4096);
  assert.equal(request.text.format.strict,true);
  assert.match(request.instructions,/Διάβασε πρώτα το τετράδιο από πάνω προς τα κάτω/);
  assert.match(request.instructions,/OPENING_CASH ακόμη και με δυσανάγνωστο ποσό/);
  assert.match(request.instructions,/όνομα βρίσκεται μόνο σε χαρτάκι, κράτησέ το μαζί με το χαρτάκι/);
  assert.match(request.instructions,/Μετά το τετράδιο, διάβασε τις τυπωμένες αποδείξεις/);
  return {ok:true,json:async()=>({output_text:JSON.stringify(expected)})};
 }});
 const content=await provider.prepare({mimeType:'image/png',filename:'synthetic-notebook.png',bytes});
 const result=await provider.read(scope,content);
 assert.deepEqual(result,expected);
 assert.equal(reservations,1);
 assert.equal(calls,1);
});

test('cash paper model override is scoped, priced and never falls back on 404',async()=>{
  const tariff={model:'paper-test',inputMicrosPerMillion:10,cachedInputMicrosPerMillion:2,
    outputMicrosPerMillion:20,contextTokens:10000,maxOutputTokens:2048};
  const env={OPENAI_API_KEY:'synthetic',OPENAI_COMMAND_CENTER_MODEL:'other-test',
    AI_OWNER_WALLET_ENABLED:'true',AI_OWNER_WALLET_TARIFFS:JSON.stringify([tariff]),
    OPENAI_CASH_PAPER_MODEL:'paper-test'};
  const sent=[];
  const provider=createCashPaperProvider({env,meter:async(_,settings,invoke)=>invoke(settings),
    transport:async(_,options)=>{
      sent.push(JSON.parse(options.body).model);
      return {ok:false,status:404,json:async()=>({error:{code:'model_not_found'}})};
    }});
  assert.deepEqual(provider.configuration(),{model:'paper-test',max:2048});
  await assert.rejects(provider.read(scope,[]),e=>e.code==='CASH_PAPER_READING_UNCERTAIN');
  assert.equal(provider.retryModel(),'paper-test');
  env.OPENAI_CASH_PAPER_MODEL='unpriced';
  assert.equal(provider.retryModel(),null);
  await assert.rejects(provider.read(scope,[]),e=>e.code==='CASH_PAPER_PROVIDER_UNAVAILABLE');
  assert.deepEqual(sent,['paper-test']);
  delete env.OPENAI_CASH_PAPER_MODEL;
  env.AI_OWNER_WALLET_ENABLED='false';
  assert.equal(provider.configuration().model,'other-test');
  delete env.OPENAI_COMMAND_CENTER_MODEL;
  assert.equal(provider.configuration().model,'gpt-5.6-sol');
});

test('404 diagnostics preserve only known codes and never the provider message',()=>{
  const evidence=(code,status=404)=>walletReviewEvidence({
    response:{ok:false,status},raw:{error:{code,message:'PRIVATE_MESSAGE'}}
  },{stage:'RESPONSE',reason:'PROVIDER_RESPONSE_INVALID',tariff:{model:'paper-test',contextTokens:4000},maxOutputTokens:1024});
  const result=sanitizeWalletReviewEvidence(evidence('model_not_found'));
  assert.equal(result.providerCode,'model_not_found');
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE_MESSAGE/);
  assert.equal(evidence('PRIVATE_CODE').providerCode,undefined);
  assert.equal(evidence(undefined).providerCode,undefined);
  assert.equal(evidence('model_not_found',500).providerCode,undefined);
});

import {reviewedRetry} from '../src/services/cash-paper-retry.js';
import {paperKey,intentId,completionId} from '../src/services/cash-paper-contract.js';

test('POS retry requires a unique rejected attempt, confirmed zero settlement bound to the photo and a changed model',async()=>{
 const key=paperKey(scope,request.checksum),reference='POS404:'+key,messageId='pos-cash-paper:test';
 const rows=[{id:intentId(key),afterJson:{messageId}},{id:completionId(key),afterJson:{messageId,status:'REQUIRES_REVIEW',reason:'READING_UNCERTAIN'}}];
 const entry={model:'old',status:'SETTLED',resolved:true,rejected:true,chargedMicros:0n,resolutionReference:reference,confirmation:reference};
 const check=(patch={},role='OWNER',model='new',entries=[{...entry,...patch}])=>reviewedRetry({$queryRaw:async()=>entries},scope,{role},messageId,request.checksum,rows,model);
 assert.deepEqual(await check(),{status:'READY'});
 for(const patch of [{chargedMicros:1n},{resolved:false},{rejected:false},{confirmation:'other'},{resolutionReference:'other'},{status:'RESERVED'}])
   assert.equal(await check(patch),null);
 assert.equal(await check({},'OWNER','new',[entry,entry]),null);
 assert.equal(await check({},'OWNER','new',[]),null);
 assert.equal(await check({},'STAFF'),null);
 for(const model of [null,'old'])assert.equal((await check({},'OWNER',model)).status,'MODEL_REQUIRED');
 const pending={status:'REVIEW',resolutionReference:null,resolved:false};
 assert.deepEqual(await check(pending),{status:'REVIEW_PENDING'});
 assert.deepEqual(await check(pending,'SUPER_ADMIN'),{status:'REVIEW_PENDING',reference});
 rows[0].afterJson.messageId='other';
 assert.equal(await check(),null);
});

test('manual POS retry needs consent, ignores automatic reads and consumes only one slot even on failure',async()=>{
 const f=fixture(),owner={...actor,role:'OWNER'},photo={...request,messageId:'pos-cash-paper:test',confirmCharge:true};
 const failed={status:'REQUIRES_REVIEW',reason:'READING_UNCERTAIN'};
 f.provider.retryModel=()=>'new';
 f.repository.get=async()=>f.state.status==='NOT_READ'?failed:{...f.state,retryUsed:true};
 const reader=createCashPaperReader(f);
 assert.equal((await reader.read(scope,owner,photo)).reused,true);
 await assert.rejects(reader.retry(scope,actor,photo),/RETRY_UNAVAILABLE/);
 await assert.rejects(reader.retry(scope,owner,{...photo,confirmCharge:false}),/RETRY_UNAVAILABLE/);
 await assert.rejects(reader.retry(scope,owner,{...photo,messageId:'chat'}),/RETRY_UNAVAILABLE/);
 assert.equal(f.calls,0);
 f.pending=Promise.resolve({});
 await Promise.all([reader.retry(scope,owner,photo),reader.retry(scope,owner,photo)]);
 assert.equal((await reader.retry(scope,owner,photo)).status,'REQUIRES_REVIEW');
 assert.equal(f.calls,1);
});

function scopedFixture({count=1200,disabled=false,decline=false}={}){
  const events=[],model='gpt-5.6-sol';
  const env={OPENAI_API_KEY:'synthetic',AI_OWNER_WALLET_ENABLED:'true',CASH_PAPER_SOL_STORE_IDS:'*, s ',
    AI_OWNER_WALLET_INVOICE_TARIFFS:JSON.stringify([{model,inputMicrosPerMillion:5000000,
      cachedInputMicrosPerMillion:1000000,outputMicrosPerMillion:25000000,contextTokens:200000,maxOutputTokens:8192}])};
  const wallet={enabledFor:async()=>!disabled,reserve:async args=>{
    events.push('reserve');assert.equal(args.amountMicros,108400n);assert.equal(args.maxReservationMicros,477085n);
    assert.equal(args.feature,'CASH_PAPER_READING');return decline?null:{id:'hold'};
  },settle:async(_company,id,data)=>{assert.equal(id,'hold');assert.equal(data.amountMicros,8500n);events.push('settle');},
  review:async()=>events.push('review')};
  let counted;
  const provider=createCashPaperProvider({env,repository:wallet,transport:async(url,options)=>{
    const body=JSON.parse(options.body);assert.equal(body.model,model);
    if(url.endsWith('/input_tokens')){
      events.push('count');counted=body;
      return {ok:true,json:async()=>({object:'response.input_tokens',input_tokens:count})};
    }
    events.push('generate');
    for(const key of Object.keys(counted))assert.deepEqual(body[key],counted[key]);
    return {ok:true,json:async()=>({id:'r',model,output_text:JSON.stringify(raw),usage:{input_tokens:1200,output_tokens:100}})};
  }});
  provider.prepare=async()=>[{type:'input_image',image_url:'data:image/jpeg;base64,QQ==',detail:'high'}];
  const {repository}=fixture(),claim=repository.claim;
  repository.claim=async(...args)=>{events.push('claim');return claim(...args);};
  const req={...request,messageId:'pos-cash-paper:test'};
  return {provider,env,events,req,repository,reader:createCashPaperReader({provider,repository})};
}
test('exact POS scope, immutable preflight, one metered generation and no replay',async()=>{
  const {provider,reader,events,req,env}=scopedFixture();
  assert.equal(provider.retryModel(scope,req.messageId),'gpt-5.6-sol');
  assert.equal(provider.retryModel({...scope,storeId:'ss'},req.messageId),null);
  assert.equal(provider.retryModel(scope,'mail'),null);
  assert.equal((await reader.read(scope,actor,req)).status,'EXTRACTED_UNVERIFIED');
  assert.equal((await reader.read(scope,actor,req)).reused,true);
  assert.deepEqual(events,['count','claim','reserve','generate','settle']);
  delete env.AI_OWNER_WALLET_INVOICE_TARIFFS;
  assert.equal(provider.retryModel(scope,req.messageId),null);
});
test('failed count, excessive hold or inactive wallet stop before intent',async()=>{
  for(const options of [{count:null},{count:0},{count:90000},{disabled:true}]){
    const {reader,events,req}=scopedFixture(options);
    await assert.rejects(reader.read(scope,actor,req));
    assert.deepEqual(events,options.disabled?[]:['count']);
  }
});
test('wallet disabled under lock cannot generate an unmetered reading',async()=>{
  const {reader,events,req}=scopedFixture({decline:true});
  assert.equal((await reader.read(scope,actor,req)).status,'REQUIRES_REVIEW');
  assert.deepEqual(events,['count','claim','reserve']);
});
test('ineligible retry never submits an image to the count endpoint',async()=>{
  const {reader,events,req,repository}=scopedFixture();
  repository.get=async()=>({reason:'READING_UNCERTAIN'});
  repository.retryInfo=async()=>({status:'REVIEW_PENDING'});
  await assert.rejects(reader.retry(scope,{...actor,role:'OWNER'},{...req,confirmCharge:true}),/RETRY_UNAVAILABLE/);
  assert.deepEqual(events,[]);
});
