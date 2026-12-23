import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {ftextSettingsHash} from '../src/services/ftext-installation.js';
import {parseFtextErrorEvidence,ftextOriginalCommandHash,ftextUnknownCardError,pollFtextErrorEvidence,recordFtextErrorEvidence,ftextPaymentError} from '../src/services/ftext-error-evidence.js';
import {assertFtextVoidEligible} from '../src/services/ftext-void.js';
const hash=s=>createHash('sha256').update(s).digest('hex');
export function fixture(){
 const settings={companyId:'company-a',storeId:'store-a',terminalPos:'POS-01',fiscalDeviceCode:'FISCAL-01',serialNumber:'TEST12345',workFolder:'C:\\FText',protocol:'SOLIDUS(II)T',configurationId:'38cc2dfa-365a-4c00-aa0a-e713555352cd',lifecycleGeneration:'0',cashEnabled:true,cashDepartments:[{department:4,vatRate:13,vatCode:'2'}],cardEnabled:true,cardPayment:{code:2,posTerminalId:1,transactionType:1,resultFormat:'OPERATOR_CONFIRMATION',confirmed:true}};
 const device={id:'device-a',tokenVersion:3},settingsHash=ftextSettingsHash(settings),id='370a0232-aeb7-4320-9919-d96c3f9f52d5';
 const result={requestId:id,settingsHash,outcome:'REQUIRES_CHECK',description:'The physical receipt could not be verified. Do not resend.'},resultHash=hash(JSON.stringify(result));
 const row={id,companyId:settings.companyId,storeId:settings.storeId,terminalPos:settings.terminalPos,serialNumber:settings.serialNumber,settingsHash,lifecycleGeneration:'0',claimedByDeviceId:device.id,claimedTokenVersion:device.tokenVersion,status:'REQUIRES_CHECK',saleId:null,result,resultHash,plan:{schemaVersion:'MWS_FTEXT_SALE_PLAN_V1',planHash:'a'.repeat(64),configurationId:settings.configurationId,settingsHash,scope:{companyId:settings.companyId,storeId:settings.storeId,terminalPos:settings.terminalPos,fiscalDeviceCode:settings.fiscalDeviceCode},total:'1.25',payment:{method:'CARD',code:2,amount:'1.25'},lines:[{description:'SYNTHETIC',quantity:'1.000',unitPrice:'1.25',lineTotal:'1.25',discount:'0.00',department:'4',vatRate:'13.00',vatCode:'2'}]},checkoutJson:{actorId:'cashier',paymentMethod:'CARD',ftextCardMode:'OPERATOR_CONFIRMATION',ftextCardDecision:{outcome:'NO',actorId:'cashier',resultHash,settingsHash}}};
 return {row,settings,device};
}
const bytes=await readFile(new URL('../../tools/windows-ftext/fixtures/eftpos-error-48.res',import.meta.url));
test('actual original bytes are error evidence only; incomplete/final/foreign/extra evidence refused',()=>{
 assert.deepEqual(parseFtextErrorEvidence(bytes.toString('base64'),2),{code:48,failedCommand:'PAY||2',rawResultHash:'022ddb6a253c87c3c0b15036bf9ab312b9af222a58eede98a94530b1ca57fc53'});
 for(const raw of ['', '48\r\nEFT-POS ERROR\r\nInputLine: PAY||2', '0\r\n17\r\n42\r\nTEST12345\r\ntime\r\n\r\nhttps://www1.aade.gr/receipt\r\n', '48\r\nEFT-POS ERROR\r\nInputLine: PAY||3\r\n','48\r\nEFT-POS ERROR\r\nInputLine: InputLine: PAY||2\r\n','48\r\nEFT-POS ERROR\r\nPAY||2\r\n#Visa;1.25;******1234\r\n','48\r\nEFT-POS ERROR\r\nPAY||2\r\nhttps://www1.aade.gr/receipt\r\n','48\0\r\nEFT-POS ERROR\r\nPAY||2\r\n'])assert.throws(()=>parseFtextErrorEvidence(Buffer.from(raw).toString('base64'),2));
 assert.throws(()=>parseFtextErrorEvidence(bytes.toString('base64')+'\n',2));assert.throws(()=>parseFtextErrorEvidence(Buffer.alloc(65537).toString('base64'),2));
});
test('append preserves original result, decision and pending status; exact replay and VOID binding',async()=>{
 let {row,device,settings}=fixture();const original=structuredClone(row),writes=[];
 const tx={$queryRaw:async(parts,...values)=>{const sql=parts.join('?');if(sql.startsWith('UPDATE')){writes.push(sql);row={...row,checkoutJson:JSON.parse(values[0])};return [row]}return [row]}};
 const commandHash=ftextOriginalCommandHash(row,settings);
 assert.equal(commandHash,hash('RESULT_FILENAME|C:\\FText\\mws-cash-'+row.id+'.res\r\nS|SYNTHETIC|1.000|1.25||4\r\nPAY||2\r\n'));
 assert.equal(ftextUnknownCardError(row),true);assert.throws(()=>assertFtextVoidEligible(row));
 assert.equal((await pollFtextErrorEvidence(tx,device,settings)).kind,'FTEXT_ERROR_RECHECK');
 const input={requestId:row.id,settingsHash:row.settingsHash,originalResultHash:row.resultHash,commandHash,rawResultBase64:bytes.toString('base64')};
 for(const [d,c,v] of [[{...device,id:'other'},settings,input],[{...device,tokenVersion:4},settings,input],[device,{...settings,lifecycleGeneration:'1'},input],[device,settings,{...input,originalResultHash:'b'.repeat(64)}],[device,settings,{...input,commandHash:'c'.repeat(64)}],[device,settings,{...input,qr:'https://www1.aade.gr/receipt'}]])await assert.rejects(recordFtextErrorEvidence(tx,d,c,v));
 const saved=await recordFtextErrorEvidence(tx,device,settings,input);assert.equal(writes.length,1);
 for(const key of ['result','resultHash','status','saleId'])assert.deepEqual(saved[key],original[key]);assert.deepEqual(saved.checkoutJson.ftextCardDecision,original.checkoutJson.ftextCardDecision);assert.equal(saved.checkoutJson.ftextVoid,undefined);
 assert.equal(ftextPaymentError(saved).code,48);assert.doesNotThrow(()=>assertFtextVoidEligible(saved));
 await recordFtextErrorEvidence(tx,device,settings,input);assert.equal(writes.length,1);
 await assert.rejects(recordFtextErrorEvidence(tx,device,settings,{...input,rawResultBase64:Buffer.from('44\r\nEFT-POS ERROR\r\nPAY||2\r\n').toString('base64')}));
 for(const patch of [{resultHash:'d'.repeat(64)},{claimedTokenVersion:9},{plan:{...saved.plan,planHash:'e'.repeat(64)}},{checkoutJson:{...saved.checkoutJson,ftextCardDecision:{...saved.checkoutJson.ftextCardDecision,outcome:'YES'}}},{checkoutJson:{...saved.checkoutJson,ftextLateError:{...saved.checkoutJson.ftextLateError,rawResultHash:'f'.repeat(64)}}}])assert.throws(()=>assertFtextVoidEligible({...saved,...patch}));
});
test('mounted HTTP reads and appends evidence through scoped device auth, never user auth or fiscal execution',async()=>{
 const {default:express}=await import('express'),{createFtextRouter}=await import('../src/routes/ftext-v1.js');
 let {row,settings,device}=fixture(),writes=0;
 const tx={$queryRaw:async(parts,...values)=>{const sql=parts.join('?');if(sql.includes('to_regclass'))return [{name:'fixture.FtextCashRequest'}];if(sql.startsWith('UPDATE')){writes++;row={...row,checkoutJson:JSON.parse(values[0])};return [row]}if(sql.includes("? 'ftextLateError'")&&row.checkoutJson.ftextLateError)return [];return [row]}};
 const service={authenticated:async(token,action)=>{if(token!=='fixture-device')throw Object.assign(new Error('not a device'),{status:401});return action(tx,device,settings)}};
 const app=express();app.use(express.json());app.use('/api/ftext/v1',createFtextRouter({service,db:{},ensure:async()=>{},userAuth:()=>assert.fail('device used user auth')}));app.use((e,_req,res,_next)=>res.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port+'/api/ftext/v1/device/';
 const post=(action,body={},token='fixture-device')=>fetch(base+action,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});
 try{
  assert.equal((await post('error-evidence-poll',{},'user-token')).status,401);
  const poll=await post('error-evidence-poll');assert.equal(poll.status,200);assert.equal(poll.headers.get('cache-control'),'no-store');assert.equal((await poll.json()).request.id,row.id);assert.equal(writes,0);
  const proof={requestId:row.id,settingsHash:row.settingsHash,originalResultHash:row.resultHash,commandHash:ftextOriginalCommandHash(row,settings),rawResultBase64:bytes.toString('base64')};
  assert.equal((await post('error-evidence-result',{...proof,execute:'VOID_DOCUMENT'})).status,400);assert.equal(writes,0);
  const response=await post('error-evidence-result',proof),saved=await response.json();assert.equal(response.status,200);assert.equal(saved.status,'REQUIRES_CHECK');assert.equal(saved.requestId,row.id);assert.match(saved.evidenceHash,/^[a-f0-9]{64}$/);assert.equal(writes,1);assert.equal(row.saleId,null);assert.equal(row.checkoutJson.ftextVoid,undefined);
  await post('error-evidence-result',proof);assert.equal(writes,1);
 }finally{await new Promise(r=>server.close(r))}
});

// Synthetic CI only. Capture the real tagged statement, including its scope.
async function errorPollSql(settings,device){
 let captured;
 const fake={$queryRaw:async(parts,...args)=>{
  captured={sql:parts.reduce((s,p,i)=>s+'$'+i+p),args};
  return [];
 }};
 assert.equal(await pollFtextErrorEvidence(fake,device,settings),null);
 assert.deepEqual(captured.args,[settings.companyId,settings.storeId,settings.terminalPos]);
 return captured;
}
const oldErrorPoll=`SELECT * FROM "FtextCashRequest" WHERE "companyId"=$1 AND "storeId"=$2 AND "terminalPos"=$3 AND "status"='REQUIRES_CHECK' AND "checkoutJson"->'ftextCardDecision'->>'outcome'='NO' AND COALESCE("checkoutJson"->'ftextOperatorRelease'->>'registerReady','')<>'true' AND NOT ("checkoutJson" ? 'ftextVoid') AND NOT ("checkoutJson" ? 'ftextLateError') ORDER BY "createdAt" LIMIT 1`;
test('Ftext error poll retains its complete selection and exposes pending-index conditions',async()=>{
 const {settings,device}=fixture();
 const {sql}=await errorPollSql(settings,device);
 const implied=` AND "status"<>'SALE_COMMITTED' AND COALESCE("checkoutJson"->'ftextVoid'->>'status','')<>'CONFIRMED'`;
 assert.ok(sql.includes(implied));
 assert.equal(sql.replace(implied,''),oldErrorPoll);
});

const syntheticPollCI=process.env.GITHUB_ACTIONS==='true' && process.env.NODE_ENV==='test' &&
 (()=>{
   try{
    const u=new URL(process.env.DATABASE_URL);
    return u.protocol==='postgresql:'&&u.hostname==='localhost'&&u.port==='5432'&&
      u.pathname==='/myworkstation_test'&&!u.search&&!u.hash;
   }catch{return false}
 })();
test('Ftext device lock window: same oldest eligible row, bounded reads on two synthetic stores',
 {skip:!syntheticPollCI},async t=>{
 const {PrismaClient}=await import('@prisma/client');
 const db=new PrismaClient();
 try{
  await db.$transaction(async tx=>{
   const query=(sql,...args)=>tx.$queryRawUnsafe(sql,...args);
   const exec=(sql,...args)=>tx.$executeRawUnsafe(sql,...args);
   assert.equal((await query('SELECT current_database() AS name'))[0].name,'myworkstation_test');
   await exec(`CREATE TEMP TABLE "FtextCashRequest" (
     id text PRIMARY KEY, "clientTransactionId" text, "companyId" text, "storeId" text, "terminalPos" text,
     "serialNumber" text, status text, "checkoutJson" jsonb, "createdAt" int,
     UNIQUE("companyId","storeId","clientTransactionId")
   ) ON COMMIT DROP`);
   await exec(`CREATE UNIQUE INDEX "FtextCashRequest_register_pending_idx" ON pg_temp."FtextCashRequest"
     ("companyId","storeId","serialNumber") WHERE "status"<>'SALE_COMMITTED'
     AND COALESCE("checkoutJson"->'ftextVoid'->>'status','')<>'CONFIRMED'
     AND COALESCE("checkoutJson"->'ftextOperatorRelease'->>'registerReady','')<>'true'`);
   await exec(`INSERT INTO pg_temp."FtextCashRequest"
     SELECT 'h'||i,'c'||i,'company-a',CASE WHEN i%2=0 THEN 'store-a' ELSE 'store-b' END,
      'POS-01','history','SALE_COMMITTED','{}'::jsonb,i FROM generate_series(1,12000) i`);
   const {device,settings}=fixture();
   const add=async(id,at,overrides={},store='store-a',terminal='POS-01',company='company-a',status='REQUIRES_CHECK')=>{
    await exec(`INSERT INTO pg_temp."FtextCashRequest" VALUES ($1,$1,$2,$3,$4,$1,$5,$6::jsonb,$7::int)`,
     id,company,store,terminal,status,JSON.stringify({ftextCardDecision:{outcome:'NO'},...overrides}),at);
   };
   await add('other-company',1,{},'store-a','POS-01','foreign');
   await add('other-pos',2,{},'store-a','POS-02');
   await add('void',3,{ftextVoid:{status:'PENDING'}});
   await add('void-null',4,{ftextVoid:null});
   await add('released',5,{ftextOperatorRelease:{registerReady:true}});
   await add('late',6,{ftextLateError:{}});
   await add('yes',7,{ftextCardDecision:{outcome:'YES'}});
   await add('wrong-state',8,{},'store-a','POS-01','company-a','CONFIRMED');
   await add('void-confirmed',9,{ftextVoid:{status:'CONFIRMED'}});
   await add('eligible-b',10,{},'store-b');
   await exec('ANALYZE pg_temp."FtextCashRequest"');
   const check=async(storeId,expected)=>{
    const {sql,args}=await errorPollSql({...settings,storeId},device);
    const before=await query(oldErrorPoll,...args);
    assert.deepEqual(before.map(r=>r.id),expected);
    assert.deepEqual(await query(sql,...args),before);
    const plan=async statement=>(await query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '+statement,...args))[0]['QUERY PLAN'][0].Plan;
    const a=await plan(oldErrorPoll),b=await plan(sql);
    const pages=p=>(p['Local Hit Blocks']??0)+(p['Local Read Blocks']??0);
    t.diagnostic('synthetic Ftext '+storeId+' local pages '+pages(a)+' -> '+pages(b));
    assert.match(JSON.stringify(b),/FtextCashRequest_register_pending_idx/);
    assert.ok(pages(b)<pages(a),'pending index should avoid the committed history');
   };
   await check('store-a',[]);
   await add('later',12);
   await add('first',11,{ftextOperatorRelease:{registerReady:false}});
   await check('store-a',['first']);
   await check('store-b',['eligible-b']);
  },{timeout:30000});
 }finally{await db.$disconnect()}
});
