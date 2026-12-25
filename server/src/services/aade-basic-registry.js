// Server-only AADE request adapter. Callers authorize the exact company/store
// before supplying credentials; credentials and response XML never leave it.
const xmlEscape=value=>String(value||"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[char]));
const xmlSection=(xml,name)=>String(xml||"").match(new RegExp(`<(?:\\w+:)?${name}(?=[\\s>])[^>]*>([\\s\\S]*?)<\\/(?:\\w+:)?${name}\\s*>`,"i"))?.[1]||"";
const xmlValue=(xml,name)=>xmlSection(xml,name).replace(/<[^>]+>/g,"").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").trim();

export function normalizeAadeResult(xml,taxId){
  const error=xmlValue(xml,"error_descr")||xmlValue(xml,"faultstring");
  if(error)return {valid:false,taxId,error,source:"AADE_BASIC_REGISTRY"};
  const name=xmlValue(xml,"onomasia"),city=xmlValue(xml,"postal_area_description"),profession=xmlValue(xml,"firm_act_descr");
  const address=[xmlValue(xml,"postal_address"),xmlValue(xml,"postal_address_no"),xmlValue(xml,"postal_zip_code"),city].filter(Boolean).join(" ");
  return {valid:Boolean(name),taxId,name,address,city,profession,source:"AADE_BASIC_REGISTRY"};
}

export async function requestAadeBasicRegistry({credentials,calledBy,taxId,fetchImpl=globalThis.fetch}){
  if(!/^\d{9}$/.test(calledBy)||!/^\d{9}$/.test(taxId))throw Object.assign(new Error("Απαιτείται έγκυρο εννιαψήφιο ΑΦΜ."),{status:400});
  const envelope=`<?xml version="1.0" encoding="UTF-8"?><env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope" xmlns:ns1="http://rgwspublic2/RgWsPublic2Service" xmlns:ns2="http://rgwspublic2/RgWsPublic2"><env:Header><wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd"><wsse:UsernameToken><wsse:Username>${xmlEscape(credentials.accountId)}</wsse:Username><wsse:Password>${xmlEscape(credentials.secret)}</wsse:Password></wsse:UsernameToken></wsse:Security></env:Header><env:Body><ns1:rgWsPublic2AfmMethod><ns1:INPUT_REC><ns2:afm_called_by>${calledBy}</ns2:afm_called_by><ns2:afm_called_for>${taxId}</ns2:afm_called_for></ns1:INPUT_REC></ns1:rgWsPublic2AfmMethod></env:Body></env:Envelope>`;
  let response,xml;
  try{
    response=await fetchImpl("https://www1.gsis.gr/wsaade/RgWsPublic2/RgWsPublic2",{method:"POST",headers:{"Content-Type":"application/soap+xml; charset=utf-8; action=\"http://rgwspublic2/RgWsPublic2Service:rgWsPublic2AfmMethod\""},body:envelope,signal:AbortSignal.timeout(15000)});
    xml=await response.text();
  }catch(error){
    // Fetch can hit the connection deadline before the overall request timeout.
    const timeout=error?.name==="TimeoutError"||error?.cause?.code==="UND_ERR_CONNECT_TIMEOUT";
    if(!timeout&&!(error instanceof TypeError)&&error?.name!=="AbortError")throw error;
    const message=timeout
      ?"Η ΑΑΔΕ δεν απάντησε εγκαίρως στον έλεγχο ΑΦΜ. Δοκίμασε ξανά σε λίγο."
      :"Η σύνδεση με την ΑΑΔΕ διακόπηκε κατά τον έλεγχο ΑΦΜ. Δοκίμασε ξανά σε λίγο.";
    throw Object.assign(new Error(message),{status:502,code:timeout?"AADE_TIMEOUT":"AADE_UNAVAILABLE"});
  }
  return {ok:response.ok,status:response.status,result:normalizeAadeResult(xml,taxId),returnedTaxId:xmlValue(xmlSection(xml,"basic_rec"),"afm")};
}

export function verifiedAadeIdentity(response,taxId){
  if(!response?.ok||!response.result?.valid||response.result.error||response.returnedTaxId!==taxId||!response.result.name?.trim())
    throw Object.assign(new Error("Η ΑΑΔΕ δεν επιβεβαίωσε την επωνυμία και το ΑΦΜ. Δεν άλλαξαν στοιχεία."),{status:422,code:"POS_INVOICE_AADE_FAILED"});
  return {taxId:response.returnedTaxId,name:response.result.name};
}
