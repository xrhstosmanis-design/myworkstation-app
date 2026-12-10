function toCents(value){
 const normalized=typeof value==='number'?String(value):typeof value==='string'?value.trim():'';
 if(!/^-?\d+(?:\.\d{1,2})?$/.test(normalized))return NaN;
 const cents=Math.round(Number(normalized)*100);
 return Number.isSafeInteger(cents)?cents:NaN;
}

function unavailable(){
 return Object.assign(new Error('Δεν επιβεβαιώθηκαν τα διαθέσιμα όρια Netlink. Δοκίμασε ξανά πριν εισπράξεις.'),{
  status:502,code:'NETLINK_LIMITS_UNAVAILABLE'
 });
}

export async function assertNetlinkPrepaymentLimits(provider,cardAmounts){
 const required=cardAmounts.reduce((total,amount)=>total+toCents(amount),0);
 if(!Number.isSafeInteger(required)||required<=0)throw unavailable();
 let response;
 try{response=await provider.limits()}catch{throw unavailable()}
 const day=toCents(response?.data?.dayLimitBalance);
 const week=toCents(response?.data?.weekLimitBalance);
 if(!Number.isSafeInteger(day)||!Number.isSafeInteger(week))throw unavailable();
 const shortages=[];
 if(required>day)shortages.push('ημερήσιο');
 if(required>week)shortages.push('εβδομαδιαίο');
 if(shortages.length){
  throw Object.assign(new Error(`Ανεπαρκές ${shortages.join(' και ')} διαθέσιμο υπόλοιπο Netlink. Δεν ξεκίνησε πληρωμή.`),{
   status:409,code:'NETLINK_LIMIT_INSUFFICIENT'
  });
 }
}
