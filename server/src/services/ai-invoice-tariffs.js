import {APPROVED_SOL_TARIFF} from './ai-owner-wallet-contract.js';

// Customer price of the default invoice reading model, in EUR micros per 1M
// tokens: provider list price (checked 24/12/2026) + 50%, at 1,1193 USD/EUR,
// the same terms as the schedules already accepted on the server. Owner
// approval: 24/12/2026. A row for the same model in the server settings wins.
export const APPROVED_INVOICE_TARIFFS=Object.freeze([{
  model:'gpt-6.1-terra',responseModels:['gpt-6.1-terra'],
  inputMicrosPerMillion:1340124,cachedInputMicrosPerMillion:67007,outputMicrosPerMillion:6700617,
  cacheWriteMicrosPerMillion:{ttl30m:1675155,ttl12h:3350309},
  longContext:{thresholdTokens:272000,inputMicrosPerMillion:2680247,cachedInputMicrosPerMillion:134013,outputMicrosPerMillion:10050925,
    cacheWriteMicrosPerMillion:{ttl30m:3350309,ttl12h:6700617}},
  contextTokens:1050000,maxOutputTokens:128000
}]);
export function invoiceTariffSchedule(env=process.env){
  return withApproved(env.AI_OWNER_WALLET_INVOICE_TARIFFS??env.AI_OWNER_WALLET_TARIFFS,APPROVED_INVOICE_TARIFFS);
}
// Owner assistant, platform assistant for one store and AI staff schedule. The settings price the retired gpt-5 models
// only, so the current default model needs its approved price here. Owner approval: 26/12/2026.
export function assistantTariffSchedule(env=process.env){
  return withApproved(env.AI_OWNER_WALLET_TARIFFS,[APPROVED_SOL_TARIFF,...APPROVED_INVOICE_TARIFFS]);
}
function withApproved(source,approved){
  let rows;try{rows=JSON.parse(source||'[]')}catch{return source}
  // Invalid settings stay invalid: tariffFor must keep rejecting them.
  if(!Array.isArray(rows))return source;
  return JSON.stringify([...rows,...approved.filter(price=>!rows.some(row=>row?.model===price.model))]);
}
