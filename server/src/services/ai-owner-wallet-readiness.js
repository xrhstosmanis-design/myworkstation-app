import {externalServiceReadiness} from './ai-variable-service-tariffs.js';
import {getMailConfig} from './mail.js';
import {tariffFor,reserveRequestAmount,walletError} from './ai-owner-wallet-contract.js';
import {ASSISTANT_OUTPUT_TOKENS,ASSISTANT_RECOVERY_TOKENS} from './assistant-answer-response.js';
import {assistantTariffSchedule} from './ai-invoice-tariffs.js';
import {assistantModel} from '../lib/openai-model-defaults.js';
import {invoiceWalletCompanyAllowed} from './ai-invoice-company-scope.js';

// Output limit of the staff schedule reading; without it the hold covers the model's full output.
export const SCHEDULE_OUTPUT_TOKENS=32000;
// Indicative hold: a long question with the longest allowed answer. The real hold is computed per request.
const INDICATIVE_INPUT_TOKENS=60000;
const indicativeHold=(tariff,output)=>String(reserveRequestAmount(tariff,{inputTokens:Math.min(INDICATIVE_INPUT_TOKENS,tariff.contextTokens),maxOutputTokens:Math.min(output,tariff.maxOutputTokens)}));

// Platform-admin metadata only. Never return the environment or credentials.
export function ownerWalletReadiness(env=process.env,availableMicros='0'){
  const model=assistantModel(env);
  const providerConfigured=Boolean(env.OPENAI_API_KEY);
  let tariff=null,maxReservationMicros=null;
  try{
    tariff=tariffFor(model,assistantTariffSchedule(env));
    if(tariff.maxOutputTokens<Math.max(1200,ASSISTANT_OUTPUT_TOKENS,ASSISTANT_RECOVERY_TOKENS))throw walletError('AI_WALLET_TARIFF_REQUIRED',503);
    maxReservationMicros=indicativeHold(tariff,ASSISTANT_RECOVERY_TOKENS);
  }catch{tariff=null}
  const ready=providerConfigured&&Boolean(tariff);
  return {model,providerConfigured,tariffConfigured:Boolean(tariff),ready,
    code:!providerConfigured?'AI_WALLET_PROVIDER_REQUIRED':!tariff?'AI_WALLET_TARIFF_REQUIRED':null,
    maxReservationMicros,availableEnough:Boolean(tariff)&&BigInt(availableMicros)>=BigInt(maxReservationMicros),
    tariff:tariff?{...tariff}:null};
}

export function requireOwnerWalletReady(env=process.env){
  const readiness=ownerWalletReadiness(env);
  if(!readiness.ready)throw walletError(readiness.code,503);
  return readiness;
}

// Explicit allowlist: operational metadata for authenticated SuperAdmin only.
// Credential values, endpoints, email addresses and arbitrary environment keys
// are never included. Configured does not imply verified delivery/provider access.
export function walletServiceConfiguration(env=process.env,companyId,invoiceEnabled){
  const mail=getMailConfig(env);
  const modelKeys=['OPENAI_INVOICE_MODEL','OPENAI_INVOICE_FAST_MODEL','OPENAI_INVOICE_FULL_MODEL','OPENAI_INVOICE_ASSISTANT_MODEL'];
  return {
    customerServices:{
      cashPapers:{metered:true,model:env.OPENAI_COMMAND_CENTER_MODEL||'gpt-5.6-sol'},
      staffSchedule:(()=>{const model=env.OPENAI_SCHEDULE_MODEL||'gpt-5.6-sol';try{const tariff=tariffFor(model,assistantTariffSchedule(env));return {model,ready:Boolean(env.OPENAI_API_KEY),maxReservationMicros:indicativeHold(tariff,SCHEDULE_OUTPUT_TOKENS)};}catch{return {model,ready:false,code:'AI_WALLET_TARIFF_REQUIRED'};}})(),
      selectedCustomerAssistant:{metered:true},externalSearch:externalServiceReadiness(env),
      centralAdministration:'PLATFORM_INTERNAL',automaticCashChecks:'NO_PAID_PROVIDER',automaticReports:'NO_AI_PROVIDER',video:'NO_AI_PROVIDER_IDENTIFIED'
    },
    email:{enabled:env.AI_OWNER_WALLET_EMAIL_ENABLED==='true',configured:Boolean(mail.host&&mail.user&&mail.password&&mail.from)},
    invoices:{enabled:env.AI_OWNER_WALLET_INVOICES_ENABLED==='true'&&(invoiceEnabled??invoiceWalletCompanyAllowed(companyId,env)),openaiConfigured:Boolean(env.OPENAI_API_KEY),azureConfigured:Boolean(env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT&&env.AZURE_DOCUMENT_INTELLIGENCE_KEY),
      modelOverrides:modelKeys.map(key=>({key,model:typeof env[key]==='string'&&/^[a-zA-Z0-9._:-]{1,160}$/.test(env[key])?env[key]:null})),
      azureModel:'prebuilt-invoice',azureApiVersion:'2024-11-30'}
  };
}


