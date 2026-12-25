import test from 'node:test';
import assert from 'node:assert/strict';
import {boundTextInput} from '../src/services/ai-text-input-bound.js';
import {createCustomerCostMeter} from '../src/services/ai-customer-cost-meter.js';

const tool={type:'function',name:'cash_details',parameters:{type:'object'}};
const settings={model:'gpt-5.6-sol',tools:[tool],store:false,max_output_tokens:4096,input:[{role:'user',content:'Πόσο πούλησε χθες το κατάστημα;'}]};
const second={...settings,input:[...settings.input,{type:'reasoning',id:'r',summary:[]},{type:'function_call',call_id:'c',name:tool.name,arguments:'{}'},{type:'function_call_output',call_id:'c',output:'{"rows":[]}'}]};

test('text requests are bounded by their bytes; reasoning items add room',()=>{
  const bytes=value=>Buffer.byteLength(JSON.stringify(value),'utf8');
  assert.equal(boundTextInput(settings),bytes(settings)+4096);
  assert.equal(boundTextInput(second),bytes(second)+4096+8192);
  assert.ok(boundTextInput({model:'m',input:'Κανόνες προγράμματος'})>4096);
});
test('content the provider expands on its side keeps the full-model hold',()=>{
  for(const change of [{previous_response_id:'r'},{conversation:'c'},{prompt:{id:'p'}},{truncation:'auto'},{background:true},{tools:[{type:'web_search'}]},{tools:'bad'},{input:undefined},{input:[null]},{input:[{type:'item_reference',id:'x'}]},
    {input:[{role:'user',content:[{type:'input_image',image_url:'https://x.invalid/a.png'}]}]},{input:[{role:'user',content:[{type:'input_file',file_id:'f'}]}]},{input:[{type:'function_call_output',call_id:'c',output:[{type:'input_image',file_id:'f'}]}]}])assert.equal(boundTextInput({...settings,...change}),null);
});
test('an assistant question for a billed store holds the cost of that question and charges the measured usage at the approved price',async()=>{
  const events=[],repository={enabledFor:async()=>true,reserve:async value=>{events.push(value);return {id:'hold'}},settle:async(_c,_id,value)=>events.push(value),review:async()=>assert.fail('review')};
  const meter=createCustomerCostMeter({repository,env:{AI_OWNER_WALLET_ENABLED:'true',AI_OWNER_WALLET_TARIFFS:JSON.stringify([{model:'gpt-5-mini',inputMicrosPerMillion:1,cachedInputMicrosPerMillion:1,outputMicrosPerMillion:1,contextTokens:1000,maxOutputTokens:100}])}});
  let calls=0;
  await meter.responses({companyId:'c',storeId:'s',feature:'PLATFORM_CUSTOMER_ASSISTANT'},second,async()=>{calls++;return {response:{ok:true},raw:{id:'resp',model:'gpt-5.6-sol',usage:{input_tokens:6000,output_tokens:700,input_tokens_details:{cached_tokens:0,cache_write_tokens:0}}}}},async()=>{});
  assert.equal(calls,1);assert.ok(events[0].amountMicros>150000n&&events[0].amountMicros<1000000n,String(events[0].amountMicros));
  assert.equal(events[1].amountMicros,BigInt(Math.ceil((6000*6700617+700*40203699)/1e6)));
});
