import {randomUUID} from 'node:crypto';
import {invoiceAssistantModel} from '../lib/openai-model-defaults.js';
import {MODEL_TEST_CATALOG,createModelTestRequest,modelTestAvailable,modelTestCost,modelTestKeyName} from './ai-model-test-providers.js';

export const MODEL_TEST_MAX_MODELS=3;
export const MODEL_TEST_SAMPLES=Object.freeze([5,10,20]);
export const MODEL_TEST_MAX_USD=5;
const fail=(message,status=409)=>Object.assign(new Error(message),{status});
const number=value=>Number(value||0);
const near=(a,b,tolerance)=>Math.abs(number(a)-number(b))<=tolerance;
const pieces=line=>number(line.quantity)*Math.max(1,number(line.unitsPerPackage)||1);

// Failures that never reached a model, or concern another check, say nothing
// about reading quality and stay out of the sample.
const UNRELATED=/AI_WALLET|πιθανό ίδιο τιμολόγιο/;
export function chooseModelTestSample(rows,size){
  const good=rows.filter(row=>row.finalized&&!row.error&&row.lines>0),bad=rows.filter(row=>row.error&&!UNRELATED.test(row.error));
  const pick=(pool,limit)=>{
    const chosen=[],suppliers=new Map(),left=[...pool];
    while(chosen.length<limit&&left.length){
      let best=0;
      for(let i=1;i<left.length;i++)if((suppliers.get(left[i].supplierId)||0)<(suppliers.get(left[best].supplierId)||0))best=i;
      const [row]=left.splice(best,1);chosen.push(row);suppliers.set(row.supplierId,(suppliers.get(row.supplierId)||0)+1);
    }
    return chosen;
  };
  const failed=pick(bad,Math.floor(size*.3)),done=pick(good,size-failed.length);
  return [...done,...failed].map(row=>row.id);
}
export function compareModelTestLines(expected,actual){
  const pool=[...(actual||[])];let amounts=0,quantities=0,codes=0;
  for(const line of expected||[]){
    let index=pool.findIndex(row=>line.code&&row.code===line.code&&near(row.netAmount,line.netAmount,.02));
    if(index<0)index=pool.findIndex(row=>near(row.netAmount,line.netAmount,.02));
    if(index<0)continue;
    const [row]=pool.splice(index,1);amounts++;
    if(near(pieces(row),pieces(line),.001)||near(row.quantity,line.quantity,.001))quantities++;
    if(row.code===line.code)codes++;
  }
  return {expected:(expected||[]).length,read:(actual||[]).length,amounts,quantities,codes};
}
export function createModelTestRepository(db){
  return {
    async candidates(){
      return db.$transaction(async tx=>{
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout='20s'`;
        return tx.$queryRaw`SELECT q."id",q."j"->'posHandoff'->>'supplierId' AS "supplierId",COALESCE(q."j"->>'v244Finalized','')='true' AS "finalized",CASE WHEN jsonb_typeof(q."j"->'productLines')='array' THEN jsonb_array_length(q."j"->'productLines') ELSE 0 END AS "lines",COALESCE(q."j"->'posBackground'->>'error','') AS "error"
          FROM (SELECT "id","resultJson" AS "j" FROM "AiReaderJob" WHERE "stage" IN ('POS_BACKGROUND_COMPLETE','POS_BACKGROUND_FAILED') AND "createdAt">NOW()-INTERVAL '30 days' ORDER BY "createdAt" DESC LIMIT 200) q
          WHERE q."j"->'posHandoff'->>'fullReader'='ASSISTANT' AND q."j"->'posHandoff'->>'primaryJobId'=q."id"`;
      },{maxWait:5000,timeout:25000});
    },
    async job(id){
      const [row]=await db.$queryRaw`SELECT "id","companyId","storeId","resultJson" FROM "AiReaderJob" WHERE "id"=${id} LIMIT 1`;
      return row||null;
    }
  };
}
// One run at a time, kept in memory on purpose: no table, no invoice, stock,
// payment or wallet write. A server restart simply ends the test.
export function createModelTest({repository,read,env=process.env,transport,log=line=>console.log(line),now=()=>Date.now()}){
  let run=null;
  const view=()=>run&&{id:run.id,status:run.status,startedAt:run.startedAt,finishedAt:run.finishedAt,total:run.total,done:run.done,error:run.error,models:run.models.map(model=>({id:model.id,label:model.label,...run.summary.get(model.id)})),results:run.results};
  const status=()=>({models:MODEL_TEST_CATALOG.map(model=>({id:model.id,label:model.label,available:modelTestAvailable(model,env),keyName:modelTestKeyName(model.provider)})),current:invoiceAssistantModel(env),maxModels:MODEL_TEST_MAX_MODELS,samples:MODEL_TEST_SAMPLES,maxUsd:MODEL_TEST_MAX_USD,run:view()});
  async function one(active,model,job){
    const started=now();let usage=null,lines=null,error='';
    try{
      const handoff=job.resultJson?.posHandoff||{};
      const request=createModelTestRequest(model,{env,...(transport?{transport}:{}),onUsage:value=>{usage=value}});
      lines=await read({companyId:job.companyId,storeId:job.storeId,pageJobIds:handoff.pageJobIds,totalGross:handoff.totalGross,documentNumber:handoff.documentNumber,trial:{model:model.id,request}});
    }catch(failure){error=String(failure?.message||failure).slice(0,220)}
    const usd=usage?modelTestCost(model.price,usage):0,previouslyFailed=Boolean(job.resultJson?.posBackground?.error);
    const result={model:model.id,invoice:String(job.id).slice(0,8),documentNumber:String(job.resultJson?.posHandoff?.documentNumber||'').slice(0,40),previouslyFailed,passed:Boolean(lines),error,usd:Number(usd.toFixed(5)),seconds:Math.round((now()-started)/1000),...compareModelTestLines(previouslyFailed?[]:job.resultJson?.productLines,lines)};
    const total=active.summary.get(model.id);
    total.tested++;total.usd=Number((total.usd+usd).toFixed(5));total.seconds+=result.seconds;
    if(result.passed){total.passed++;if(previouslyFailed)total.recovered++}
    if(previouslyFailed)total.previouslyFailed++;
    for(const key of ['expected','amounts','quantities','codes'])total[key]+=result[key];
    active.results.push(result);
    log('AI_MODEL_TEST '+JSON.stringify({run:active.id,...result,documentNumber:undefined}));
  }
  async function execute(active,ids){
    try{
      for(const id of ids){
        if(active.cancelled)break;
        if([...active.summary.values()].reduce((sum,row)=>sum+row.usd,0)>=MODEL_TEST_MAX_USD)throw new Error('Η δοκιμή σταμάτησε στο όριο κόστους.');
        const job=await repository.job(id);
        if(job)await Promise.all(active.models.map(model=>one(active,model,job)));
        active.done++;
      }
      active.status=active.cancelled?'CANCELLED':'COMPLETED';
    }catch(error){active.status='FAILED';active.error=String(error?.message||error).slice(0,220)}
    active.finishedAt=new Date(now()).toISOString();
    log('AI_MODEL_TEST_TOTAL '+JSON.stringify({run:active.id,status:active.status,done:active.done,models:Object.fromEntries(active.summary)}));
  }
  async function start({models,sample}){
    if(run?.status==='RUNNING')throw fail('Τρέχει ήδη μία δοκιμή.');
    const chosen=[...new Set(models||[])].map(id=>MODEL_TEST_CATALOG.find(model=>model.id===id));
    if(!chosen.length||chosen.length>MODEL_TEST_MAX_MODELS||chosen.some(model=>!model))throw fail(`Επίλεξε 1–${MODEL_TEST_MAX_MODELS} μοντέλα.`,400);
    if(chosen.some(model=>!modelTestAvailable(model,env)))throw fail('Λείπει το κλειδί του παρόχου για κάποιο μοντέλο.');
    if(!MODEL_TEST_SAMPLES.includes(sample))throw fail('Μη έγκυρο πλήθος τιμολογίων.',400);
    const active={id:randomUUID(),status:'RUNNING',startedAt:new Date(now()).toISOString(),finishedAt:null,total:0,done:0,error:'',cancelled:false,models:chosen,results:[],
      summary:new Map(chosen.map(model=>[model.id,{tested:0,passed:0,previouslyFailed:0,recovered:0,expected:0,amounts:0,quantities:0,codes:0,usd:0,seconds:0}]))};
    const previous=run;run=active;
    let ids;
    try{ids=chooseModelTestSample(await repository.candidates(),sample)}catch(error){run=previous;throw error}
    if(!ids.length){run=previous;throw fail('Δεν βρέθηκαν κατάλληλα τιμολόγια των τελευταίων 30 ημερών.')}
    active.total=ids.length;active.promise=execute(active,ids);
    return view();
  }
  const cancel=()=>{if(run?.status==='RUNNING')run.cancelled=true;return view()};
  return {status,start,cancel,settled:()=>run?.promise};
}
