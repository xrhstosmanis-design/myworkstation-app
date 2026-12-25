import test from 'node:test';
import assert from 'node:assert/strict';
import {APPROVED_INVOICE_TARIFFS,invoiceTariffSchedule} from '../src/services/ai-invoice-tariffs.js';
import {tariffFor} from '../src/services/ai-owner-wallet-contract.js';
import {createInvoiceWalletMeter} from '../src/services/ai-wallet-invoice-metering.js';
import {DEFAULT_INVOICE_ASSISTANT_MODEL,invoiceAssistantModel} from '../src/lib/openai-model-defaults.js';

const sol={model:'gpt-5.6-sol',inputMicrosPerMillion:5360494,cachedInputMicrosPerMillion:536050,outputMicrosPerMillion:26802466,contextTokens:1050000,maxOutputTokens:128000};
const env={AI_OWNER_WALLET_ENABLED:'true',AI_OWNER_WALLET_INVOICES_ENABLED:'true',AI_OWNER_WALLET_INVOICE_COMPANIES:'["c"]',AI_OWNER_WALLET_INVOICE_TARIFFS:JSON.stringify([sol])};
const eur=usd=>Math.ceil(usd*1e6*1.5/1.1193);

test('approved price is the provider list price plus 50 percent at the accepted rate',()=>{
  const [price]=APPROVED_INVOICE_TARIFFS;
  assert.equal(price.model,DEFAULT_INVOICE_ASSISTANT_MODEL);
  assert.deepEqual([price.inputMicrosPerMillion,price.cachedInputMicrosPerMillion,price.outputMicrosPerMillion,price.cacheWriteMicrosPerMillion.ttl30m,price.cacheWriteMicrosPerMillion.ttl12h],[1,.05,5,1.25,2.5].map(eur));
  const long=price.longContext;
  assert.deepEqual([long.inputMicrosPerMillion,long.cachedInputMicrosPerMillion,long.outputMicrosPerMillion,long.cacheWriteMicrosPerMillion.ttl30m,long.cacheWriteMicrosPerMillion.ttl12h],[2,.1,7.5,2.5,5].map(eur));
});
test('default reading model is priced without a server setting; explicit settings and invalid settings keep their meaning',()=>{
  assert.equal(invoiceAssistantModel({}),'gpt-6.1-terra');
  assert.equal(invoiceAssistantModel({OPENAI_INVOICE_ASSISTANT_MODEL:'gpt-5.6-sol'}),'gpt-5.6-sol');
  const schedule=invoiceTariffSchedule(env);
  assert.ok(tariffFor('gpt-6.1-terra',schedule).maxOutputTokens>=30000);
  assert.equal(tariffFor('gpt-5.6-sol',schedule).inputMicrosPerMillion,eur(5));
  assert.throws(()=>tariffFor('unpriced',schedule),e=>e.code==='AI_WALLET_TARIFF_REQUIRED');
  const own={...sol,model:'gpt-6.1-terra',inputMicrosPerMillion:9000000};
  assert.equal(tariffFor('gpt-6.1-terra',invoiceTariffSchedule({AI_OWNER_WALLET_INVOICE_TARIFFS:JSON.stringify([own])})).inputMicrosPerMillion,9000000);
  for(const bad of ['invalid','{}'])assert.throws(()=>tariffFor('gpt-6.1-terra',invoiceTariffSchedule({AI_OWNER_WALLET_INVOICE_TARIFFS:bad})),e=>e.code==='AI_WALLET_TARIFF_REQUIRED');
});
test('a reading with the new model charges the customer wallet at the new price',async()=>{
  const settled=[],reviews=[];
  const repository={enabledFor:async()=>true,invoiceEnabledFor:async()=>true,reserve:async()=>({id:'hold'}),settle:async(_company,_id,value)=>settled.push(value),review:async(...args)=>reviews.push(args)};
  const meter=createInvoiceWalletMeter({repository,env,transport:async()=>new Response(JSON.stringify({id:'resp',model:'gpt-6.1-terra',usage:{input_tokens:10573,output_tokens:2224,input_tokens_details:{cached_tokens:0,cache_write_tokens:10570}}}))});
  await meter.run({companyId:'c',storeId:'s'},()=>meter.responsesFetch('https://api.openai.com/v1/responses',{method:'POST',body:JSON.stringify({model:'gpt-6.1-terra',max_output_tokens:30000,input:'x'})}));
  assert.equal(reviews.length,0);
  assert.equal(settled[0].amountMicros,BigInt(Math.ceil((3*1340124+10570*1675155+2224*6700617)/1e6)));
});
test('the expired promotional price of gpt-5.6-sol becomes list price plus 50 percent; another own price stays',()=>{
  const row={...sol,responseModels:['gpt-5.6-sol'],cacheWriteMicrosPerMillion:{ttl30m:eur(5),ttl12h:eur(10)},longContext:{thresholdTokens:272000,inputMicrosPerMillion:eur(8),cachedInputMicrosPerMillion:eur(.8),outputMicrosPerMillion:eur(30),cacheWriteMicrosPerMillion:{ttl30m:eur(10),ttl12h:eur(20)}}};
  const {version,currency,...price}=tariffFor('gpt-5.6-sol',JSON.stringify([row]));
  assert.equal(currency,'EUR');
  assert.deepEqual(price,{...row,inputMicrosPerMillion:eur(5),cachedInputMicrosPerMillion:eur(.5),outputMicrosPerMillion:eur(30),cacheWriteMicrosPerMillion:{ttl30m:eur(6.25),ttl12h:eur(12.5)},
    longContext:{thresholdTokens:272000,inputMicrosPerMillion:eur(10),cachedInputMicrosPerMillion:eur(1),outputMicrosPerMillion:eur(45),cacheWriteMicrosPerMillion:{ttl30m:eur(12.5),ttl12h:eur(25)}}});
  const bare=tariffFor('gpt-5.6-sol',JSON.stringify([sol]));
  assert.equal('cacheWriteMicrosPerMillion' in bare,false);assert.equal('longContext' in bare,false);assert.notEqual(bare.version,version);
  const own={...row,outputMicrosPerMillion:26802467};
  assert.equal(tariffFor('gpt-5.6-sol',JSON.stringify([own])).inputMicrosPerMillion,sol.inputMicrosPerMillion);
  assert.equal(tariffFor('gpt-5',JSON.stringify([{...sol,model:'gpt-5'}])).inputMicrosPerMillion,sol.inputMicrosPerMillion);
});
