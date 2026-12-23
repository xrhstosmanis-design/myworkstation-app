import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import express from 'express';
import {chooseModelTestSample,compareModelTestLines,createModelTest} from '../src/services/ai-model-test.js';
import {MODEL_TEST_CATALOG,createModelTestRequest,modelTestCost} from '../src/services/ai-model-test-providers.js';

const model=id=>MODEL_TEST_CATALOG.find(row=>row.id===id);
const schema={type:'object',properties:{ok:{type:'boolean'}},required:['ok'],additionalProperties:false};
const options=id=>({method:'POST',headers:{Authorization:'Bearer reader-key'},body:JSON.stringify({model:id,reasoning:{effort:'medium'},max_output_tokens:30000,input:[{role:'user',content:[{type:'input_text',text:'διάβασε'},{type:'input_image',image_url:'data:image/jpeg;base64,QUJD',detail:'high'},{type:'input_file',filename:'a.pdf',file_data:'data:application/pdf;base64,REVG'}]}],text:{format:{type:'json_schema',name:'x',strict:true,schema}}})});
const URL_OPENAI='https://api.openai.com/v1/responses';
const env={OPENAI_API_KEY:'o',GEMINI_API_KEY:'g',ANTHROPIC_API_KEY:'a'};
const answer=(body,status=200)=>new Response(JSON.stringify(body),{status});

test('each provider receives the same prompt and files with only its own key',async()=>{
  const cases=[
    ['gpt-6-luna',{output:[{content:[{type:'output_text',text:'{"ok":true}'}]}],usage:{input_tokens:100,output_tokens:10,input_tokens_details:{cached_tokens:20,cache_write_tokens:30}}},{input:100,cached:20,write:30,output:10}],
    ['gemini-3.5-flash-lite',{candidates:[{content:{parts:[{thought:true,text:'σκέψη'},{text:'{"ok":true}'}]}}],usageMetadata:{promptTokenCount:100,candidatesTokenCount:10,thoughtsTokenCount:5}},{input:100,cached:0,write:0,output:15}],
    ['claude-haiku-5-5',{content:[{type:'text',text:'{"ok":true}'}],usage:{input_tokens:70,cache_read_input_tokens:30,output_tokens:10}},{input:100,cached:30,write:0,output:10}]
  ];
  for(const [id,body,expected] of cases){
    let sent,usage;
    const request=createModelTestRequest(model(id),{env,onUsage:value=>{usage=value},transport:async(url,init)=>{sent={url,headers:init.headers,body:JSON.parse(init.body)};return answer(body)}});
    const response=await request(URL_OPENAI,options(id));
    assert.deepEqual(JSON.parse((await response.json()).output_text),{ok:true});assert.deepEqual(usage,expected);
    const raw=JSON.stringify(sent);assert.match(raw,/διάβασε/);assert.match(raw,/QUJD/);assert.match(raw,/REVG/);assert.doesNotMatch(raw,/reader-key/);
    if(id.startsWith('gemini')){assert.match(sent.url,/generativelanguage\.googleapis\.com.*gemini-3\.5-flash-lite:generateContent$/);assert.equal(sent.headers['x-goog-api-key'],'g');assert.deepEqual(sent.body.generationConfig.responseFormat.text.schema,schema)}
    if(id.startsWith('claude')){assert.equal(sent.url,'https://api.anthropic.com/v1/messages');assert.equal(sent.headers['x-api-key'],'a');assert.deepEqual(sent.body.messages[0].content.map(part=>part.type),['text','image','document'])}
    if(id.startsWith('gpt')){assert.equal(sent.url,URL_OPENAI);assert.equal(sent.headers.Authorization,'Bearer o')}
  }
  await assert.rejects(createModelTestRequest(model('gpt-6-luna'),{env,transport:async()=>answer({})})('https://example.invalid',options('gpt-6-luna')),/διεύθυνση/);
  assert.throws(()=>createModelTestRequest(model('gemini-3.5-flash-lite'),{env:{}}),/κλειδί/);
  await assert.rejects(createModelTestRequest(model('gpt-6-luna'),{env,transport:async()=>answer({error:{code:'model_not_found'}},404)})(URL_OPENAI,options('gpt-6-luna')),/404 \(model_not_found\)/);
});
test('cost separates fresh, cached and cache-write input',()=>{
  assert.equal(modelTestCost({input:2,cached:.1,write:2.5,output:10},{input:1e6,cached:2e5,write:3e5,output:1e5}),.5*2+.2*.1+.3*2.5+1);
});
test('sample mixes suppliers and real reading failures only',()=>{
  const rows=[...Array.from({length:12},(_,i)=>({id:'g'+i,supplierId:'s'+(i%6),finalized:true,lines:3,error:''})),{id:'b1',supplierId:'x',error:'έκπτωση γραμμής'},{id:'b2',supplierId:'x',error:'AI_WALLET_INSUFFICIENT'},{id:'b3',supplierId:'y',error:'Υπάρχει πιθανό ίδιο τιμολόγιο'},{id:'open',supplierId:'z',finalized:false,lines:3,error:''}];
  const ids=chooseModelTestSample(rows,10);
  assert.equal(ids.length,10);assert.ok(ids.includes('b1'));for(const id of ['b2','b3','open'])assert.ok(!ids.includes(id));
  assert.deepEqual(ids.slice(0,6),['g0','g1','g2','g3','g4','g5']);
});
test('line comparison never counts one printed row twice',()=>{
  const line={code:'A',quantity:2,unitsPerPackage:1,netAmount:10};
  assert.deepEqual(compareModelTestLines([line,line],[line]),{expected:2,read:1,amounts:1,quantities:1,codes:1});
  assert.deepEqual(compareModelTestLines([{...line,quantity:24}],[{code:'B',quantity:1,unitsPerPackage:24,netAmount:10.01}]),{expected:1,read:1,amounts:1,quantities:1,codes:0});
});
const job=(id,error='')=>({id,companyId:'c',storeId:'s',resultJson:{posHandoff:{pageJobIds:[id],totalGross:12.4,documentNumber:'77'},productLines:[{code:'A',quantity:2,netAmount:10}],posBackground:error?{error}:{}}});
test('run compares models, isolates failures, stays single and reports missing keys',async()=>{
  const seen=[],logs=[];let release;const gate=new Promise(resolve=>{release=resolve});
  const service=createModelTest({env:{OPENAI_API_KEY:'o'},log:line=>logs.push(line),
    repository:{candidates:async()=>[{id:'job-ok',supplierId:'a',finalized:true,lines:1,error:''},{id:'job-ok-2',supplierId:'b',finalized:true,lines:1,error:''},{id:'job-bad',supplierId:'c',lines:0,error:'έκπτωση'}],job:async id=>job(id,id==='job-bad'?'έκπτωση':'')},
    read:async input=>{await gate;seen.push(input);assert.equal(typeof input.trial.request,'function');if(input.trial.model==='gpt-6-luna'&&input.pageJobIds[0]==='job-ok')throw new Error('δεν συμφωνεί');return [{code:'A',quantity:2,netAmount:10}]}});
  assert.equal(service.status().models.find(row=>row.id==='claude-haiku-5-5').available,false);
  await assert.rejects(service.start({models:['claude-haiku-5-5'],sample:5}),/κλειδί/);
  await assert.rejects(service.start({models:['nope'],sample:5}),/Επίλεξε/);
  await assert.rejects(service.start({models:['gpt-6-luna'],sample:500}),/πλήθος/);
  await service.start({models:['gpt-6.2-sol','gpt-6-luna'],sample:5});
  await assert.rejects(service.start({models:['gpt-6-luna'],sample:5}),/Τρέχει ήδη/);
  release();await service.settled();
  const {run}=service.status(),by=id=>run.models.find(row=>row.id===id);
  assert.equal(run.status,'COMPLETED');assert.equal(seen.length,6);
  assert.deepEqual([by('gpt-6.2-sol').passed,by('gpt-6.2-sol').recovered,by('gpt-6.2-sol').expected,by('gpt-6.2-sol').amounts],[3,1,2,2]);
  assert.deepEqual([by('gpt-6-luna').passed,by('gpt-6-luna').amounts],[2,1]);
  assert.ok(logs.every(line=>!line.includes('"documentNumber"')));
});
test('run stops at the cost limit',async()=>{
  const service=createModelTest({env:{OPENAI_API_KEY:'o'},log(){},transport:async()=>answer({output_text:'{}',usage:{input_tokens:0,output_tokens:2e5}}),
    repository:{candidates:async()=>Array.from({length:5},(_,i)=>({id:'j'+i,supplierId:'s'+i,finalized:true,lines:1,error:''})),job:async id=>job(id)},
    read:async({trial})=>{await trial.request(URL_OPENAI,options('gpt-5.6-sol'));return []}});
  await service.start({models:['gpt-5.6-sol'],sample:5});await service.settled();
  const {run}=service.status();assert.equal(run.status,'FAILED');assert.equal(run.done,1);assert.match(run.error,/όριο κόστους/);
});
test('only a direct Super Admin session may see or start a test',async()=>{
  process.env.DATABASE_URL||='postgresql://synthetic:synthetic@127.0.0.1:1/synthetic';
  const {createAiModelTestRoutes}=await import('../src/routes/ai-model-test.js');
  const started=[],audits=[];
  const app=express();app.use(express.json());app.use((req,_res,next)=>{req.user=JSON.parse(req.headers['x-user']);next()});
  app.use(createAiModelTestRoutes({db:{authAudit:{create:async row=>{audits.push(row)}}},service:{status:()=>({ok:true}),start:async input=>{started.push(input);return {id:'r'}},cancel:()=>null}}));
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const call=(user,path='/',body)=>fetch(`http://127.0.0.1:${server.address().port}${path}`,{method:body?'POST':'GET',headers:{'x-user':JSON.stringify(user),'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  // Same claims as the real platform login (routes/auth.js).
  const admin={id:'u',role:'OWNER',platformRole:'SUPER_ADMIN',isSuperAdmin:true,tokenType:'BACKOFFICE_USER',email:'a@synthetic.invalid'};
  try{
    for(const user of [{role:'OWNER',platformRole:'OWNER',isSuperAdmin:false},{role:'MANAGER'},{...admin,supportContext:{companyId:'c'}},{tokenType:'STORE_OPERATOR',role:'EMPLOYEE'}])assert.equal((await call(user)).status,403);
    assert.equal((await call(admin)).status,200);
    assert.equal((await call(admin,'/start',{models:['gpt-6-luna'],sample:5})).status,400);assert.equal(started.length,0);
    assert.equal((await call(admin,'/start',{models:['gpt-6-luna'],sample:5,costConfirmed:true})).status,200);
    assert.equal(started.length,1);assert.equal(audits[0].data.event,'AI_MODEL_TEST_STARTED');
  }finally{await new Promise(resolve=>server.close(resolve))}
});
test('screen needs a model and cost confirmation, then shows the comparison',async()=>{
  const {build}=await import('esbuild'),{JSDOM}=await import('jsdom');
  const bundle=await build({stdin:{contents:'export {default} from "./client/src/components/platform/AiModelTest.jsx"',resolveDir:fileURLToPath(new URL('../../',import.meta.url)),loader:'jsx'},bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom','react-dom/client','react/jsx-runtime']});
  const module={exports:{}};new Function('require','module','exports',bundle.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
  const dom=new JSDOM('<div id="root"></div>',{url:'https://synthetic.invalid'}),keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'],prior=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
  const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React,root=createRoot(document.getElementById('root')),calls=[];
  let run=null;
  const api=async(path,init)=>{calls.push({path,body:init?.body&&JSON.parse(init.body)});
    if(path.endsWith('/start')){run={id:'r',status:'COMPLETED',total:5,done:5,error:'',results:[],models:[{id:'gpt-6-luna',label:'Luna',tested:5,passed:4,previouslyFailed:1,recovered:1,expected:10,amounts:9,quantities:8,codes:7,usd:.01,seconds:50}]};return run}
    return {current:'gpt-5.6-sol',maxModels:3,maxUsd:5,samples:[5,10,20],models:[{id:'gpt-6-luna',label:'Luna',available:true},{id:'claude-haiku-5-5',label:'Haiku',available:false,keyName:'ANTHROPIC_API_KEY'}],run}};
  const button=text=>[...document.querySelectorAll('button')].find(node=>node.textContent===text);
  try{
    await act(async()=>root.render(React.createElement(module.exports.default,{api,onClose(){}})));
    const boxes=[...document.querySelectorAll('input[type=checkbox]')];
    assert.equal(boxes[1].disabled,true);assert.match(document.body.textContent,/ANTHROPIC_API_KEY/);assert.equal(button('Έναρξη δοκιμής').disabled,true);
    await act(async()=>boxes[0].click());assert.equal(button('Έναρξη δοκιμής').disabled,true);
    await act(async()=>boxes.at(-1).click());assert.equal(button('Έναρξη δοκιμής').disabled,false);
    await act(async()=>button('Έναρξη δοκιμής').click());
    assert.deepEqual(calls.find(call=>call.path.endsWith('/start')).body,{models:['gpt-6-luna'],sample:20,costConfirmed:true});
    assert.match(document.body.textContent,/4 \/ 5/);assert.match(document.body.textContent,/90%/);assert.match(document.body.textContent,/\$0\.002/);
  }finally{await act(async()=>root.unmount());dom.window.close();for(const[k,d]of prior)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]}
});
