import {createCreditMonitor} from '../services/ai-credit-monitor.js';
import {aiCreditRepository} from '../services/ai-credit-repository.js';
import {platformAlertRecipients,recordPlatformAiEvent,sendPlatformAlertMail} from '../services/ai-provider-account-alert.js';

// Emails the Super Admin when the estimated platform AI credit falls under the
// warning/critical limits or reaches zero: once per level and baseline, kept
// in the database so restarts and several instances never repeat it.
const usd=v=>Number(v).toLocaleString('el-GR',{minimumFractionDigits:2,maximumFractionDigits:2});
const text={
  WARNING:(s)=>`Το εκτιμώμενο υπόλοιπο του λογαριασμού OpenAI είναι ${usd(s.balanceUsd)} $ (όριο προειδοποίησης ${s.warningUsd} $).`,
  CRITICAL:(s)=>`Το εκτιμώμενο υπόλοιπο του λογαριασμού OpenAI είναι μόνο ${usd(s.balanceUsd)} $ (κρίσιμο όριο ${s.criticalUsd} $).`,
  EXHAUSTED:()=>'Το εκτιμώμενο υπόλοιπο του λογαριασμού OpenAI έφτασε στο μηδέν.'
};

export async function checkAiCreditWarning({db,monitor,env=process.env,send=mail=>sendPlatformAlertMail(mail,env)}){
  const status=await monitor.status();
  if(!text[status.state]||!status.baselineAt)return {sent:false,state:status.state};
  const first=await recordPlatformAiEvent(db,`ESTIMATE:${status.state}:${status.baselineAt}`,{balanceUsd:status.balanceUsd});
  if(!first)return {sent:false,state:status.state};
  const to=await platformAlertRecipients(db,env);
  if(!to.length)return {sent:false,state:status.state};
  await send({to:to.join(','),subject:`MyWorkStation · Υπόλοιπο AI πλατφόρμας: ${status.state==='EXHAUSTED'?'εξαντλήθηκε':'χαμηλό'}`,
    text:`${text[status.state](status)}\n\nΌταν τελειώσει, σταματούν για όλους τους πελάτες η ανάγνωση τιμολογίων, η ανάγνωση χειρογράφων ταμείων και οι βοηθοί AI. Οι πωλήσεις και τα ταμεία συνεχίζουν κανονικά.\n\nΤι να κάνεις: πρόσθεσε υπόλοιπο στον λογαριασμό OpenAI (Billing) και μετά γράψε το νέο υπόλοιπο στο Platform Admin → Έλεγχος AI, ώστε η εκτίμηση να ξεκινήσει από το σωστό ποσό.\nΗ εκτίμηση βασίζεται στις χρεώσεις που αναφέρει η OpenAI, οι οποίες μπορεί να καθυστερούν μερικές ώρες.`});
  return {sent:true,state:status.state};
}

export function startAiCreditWarnings({db,env=process.env,intervalMs=30*60*1000,monitor=createCreditMonitor({repository:aiCreditRepository})}={}){
  if(!db||env.AI_CREDIT_WARNINGS==='off')return null;
  const run=()=>checkAiCreditWarning({db,monitor,env}).catch(error=>console.warn('AI_CREDIT_WARNING_FAILED',error?.code||error?.message||'UNKNOWN'));
  const first=setTimeout(run,2*60*1000),timer=setInterval(run,intervalMs);
  first.unref?.();timer.unref?.();
  return ()=>{clearTimeout(first);clearInterval(timer)};
}
