function toCents(value){
 const normalized=typeof value==='number'?String(value):typeof value==='string'?value.trim():'';
 if(!/^-?\d+(?:\.\d{1,2})?$/.test(normalized))return NaN;
 const cents=Math.round(Number(normalized)*100);
 return Number.isSafeInteger(cents)?cents:NaN;
}

function availableCents(value){
 const normalized=typeof value==='number'?String(value):typeof value==='string'?value.trim():'';
 // With comma decimals, reject ambiguous three-digit groups such as "1,000".
 const amount=/^-?\d+,\d{1,2}$/.test(normalized)?normalized.replace(',','.'):normalized;
 const match=/^(-?)(\d+)(?:\.(\d+))?$/.exec(amount);
 if(!match)return NaN;
 const [,sign,whole,fraction='']=match;
 // Checkout amounts are whole cents. Discard sub-cent credit without rounding up.
 const cents=Number(whole)*100+Number(fraction.padEnd(2,'0').slice(0,2));
 return Number.isSafeInteger(cents)?(sign?-cents:cents):NaN;
}

function unavailable(){
 return Object.assign(new Error('Δεν επιβεβαιώθηκαν τα διαθέσιμα όρια Netlink. Δοκίμασε ξανά πριν εισπράξεις.'),{
  status:502,code:'NETLINK_LIMITS_UNAVAILABLE'
 });
}

// Return only validated station balances, never the provider response or credentials.
export async function readNetlinkLimits(provider){
 let response;
 try{response=await provider.limits()}catch{throw unavailable()}
 const dayLimitBalanceCents=availableCents(response?.data?.dayLimitBalance);
 const weekLimitBalanceCents=availableCents(response?.data?.weekLimitBalance);
 if(!Number.isSafeInteger(dayLimitBalanceCents)||!Number.isSafeInteger(weekLimitBalanceCents))throw unavailable();
 return {dayLimitBalanceCents,weekLimitBalanceCents};
}

export async function assertNetlinkPrepaymentLimits(provider,cardAmounts){
 const required=cardAmounts.reduce((total,amount)=>total+toCents(amount),0);
 if(!Number.isSafeInteger(required)||required<=0)throw unavailable();
 const {dayLimitBalanceCents:day,weekLimitBalanceCents:week}=await readNetlinkLimits(provider);
 const shortages=[];
 if(required>day)shortages.push('ημερήσιο');
 if(required>week)shortages.push('εβδομαδιαίο');
 if(shortages.length){
  throw Object.assign(new Error(`Ανεπαρκές ${shortages.join(' και ')} διαθέσιμο υπόλοιπο Netlink. Δεν ξεκίνησε πληρωμή.`),{
   status:409,code:'NETLINK_LIMIT_INSUFFICIENT'
  });
 }
}
