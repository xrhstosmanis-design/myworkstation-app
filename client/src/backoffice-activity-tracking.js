// Εβδομαδιαία αναφορά BackOffice: ξεχωρίζει το αίτημα που ξεκίνησε άνθρωπος (πρόσφατο κλικ/πλήκτρο κατά τον browser)
// από την αυτόματη ανανέωση μιας ανοιχτής οθόνης. Δεν διαβάζει και δεν στέλνει τι πατήθηκε ή τι γράφτηκε.
const staffSession=()=>{try{const part=(localStorage.getItem("token")||"").split(".")[1];const p=JSON.parse(atob(part.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(part.length/4)*4,"=")));return p?.tokenType==="BACKOFFICE_USER"&&p.role==="EMPLOYEE"}catch{return false}};

export function withUserAction(input,init,{origin,active,staff}){
  if(!active||!staff||typeof input!=="string")return init;
  let url;try{url=new URL(input,origin)}catch{return init}
  if(url.origin!==origin||!url.pathname.startsWith("/api/"))return init;
  const headers=new Headers(init?.headers||{});
  if(!headers.has("x-backoffice-store-id")&&!headers.has("x-backoffice-company-id"))return init;
  headers.set("x-mws-user-action","1");
  return {...init,headers:Object.fromEntries(headers.entries())};
}

export function installBackofficeActivityTracking(target=window){
  const base=target.fetch;
  target.fetch=function(input,init){
    let next=init;
    try{next=withUserAction(input,init,{origin:target.location.origin,active:target.navigator.userActivation?.isActive===true,staff:staffSession()})}catch{next=init}
    return base.call(this,input,next);
  };
}
