import {settleUploadedCredit} from './pos-uploaded-credit-cash.js';

const cents=v=>Math.round(Number(v||0)*100);
const day=v=>String(v||'').slice(0,10);
const daysBetween=(a,b)=>Math.abs(Date.parse(day(a))-Date.parse(day(b)))/86400000;

// Only recent credits belong beside this invoice; older ones may already have
// been settled another way and stay in the separate credits screen.
export function nearbyCredits(credits,invoiceDate){
 return (credits||[]).filter(c=>daysBetween(c.documentDate,invoiceDate)<=31)
  .sort((a,b)=>day(b.documentDate).localeCompare(day(a.documentDate)));
}
// One credit issued on the invoice's own day is the usual return at delivery.
export function suggestedCreditIds(credits,invoiceDate){
 const sameDay=(credits||[]).filter(c=>day(c.documentDate)===day(invoiceDate));
 return sameDay.length===1?[sameDay[0].id]:[];
}
export function paymentSummary({grossCents,emptiesCents=0,credits=[]}){
 const creditCents=credits.reduce((sum,c)=>sum+cents(c.totalGross),0),paidCents=grossCents-emptiesCents,netCents=paidCents-creditCents;
 return {creditCents,paidCents,netCents,valid:grossCents>0&&emptiesCents>=0&&paidCents>0&&netCents>=0};
}
// The invoice payment is recorded first. Each credit then becomes one negative
// movement on it. Attempts keep their signed request, so a retry never repeats
// a credit that already passed.
export async function settlePaymentCredits({api,storeId,supplierId,paymentId,credits,attempts,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 const path=`/api/transactions/stores/${encodeURIComponent(storeId)}/supplier-credit-cash?supplierId=${encodeURIComponent(supplierId)}`;
 for(const credit of credits){
  const attempt=attempts[credit.id]||={};
  if(attempt.done)continue;
  let payment=null;
  for(let turn=0;!attempt.request&&turn<4&&!payment;turn+=1){
   if(turn)await wait(1500);
   payment=(await api(path)).payments.find(p=>p.id===paymentId)||null;
  }
  if(!attempt.request&&!payment)throw new Error('Η πληρωμή δεν είναι ακόμη διαθέσιμη για αφαίρεση πιστωτικού.');
  await settleUploadedCredit({api,storeId,supplierId,documentNumber:credit.documentNumber,documentDate:day(credit.documentDate),totalGross:credit.totalGross,documentId:credit.id,selection:{mode:'OFFSET',payment,reason:'Πιστωτικό στην πληρωμή τιμολογίου'},attempt});
  attempt.done=true;
 }
}
