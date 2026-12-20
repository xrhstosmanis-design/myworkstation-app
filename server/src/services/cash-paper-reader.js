import {paperError,rawPaperSchema,normalizePaper} from './cash-paper-contract.js';

export function createCashPaperReader({repository,provider,maxActive=2}){
  let active=0;
  async function read(scope,actor,{messageId,checksum,confirmCharge},reread=false){
    if(await repository.generation(scope)!==scope.generation)throw paperError('STORE_LIFECYCLE_STALE_GENERATION');
    const source=await repository.source(scope,messageId,checksum);
    const retry=reread==='retry';
    let model=retry?provider.retryModel?.(scope,messageId):undefined;
    if(retry&&(confirmCharge!==true||!messageId.startsWith('pos-cash-paper:')||
      !['SUPER_ADMIN','OWNER'].includes(actor?.role)))throw paperError('CASH_PAPER_RETRY_UNAVAILABLE');
    const existing=await (reread&&!retry?repository.getReread(scope,checksum):repository.get(scope,checksum));
    if(retry&&!existing.retryUsed){
      const info=existing.reason==='READING_UNCERTAIN'&&repository.retryInfo?await repository.retryInfo(scope,actor,messageId,checksum,model):null;
      if(existing.reason!=='READING_UNCERTAIN'||(repository.retryInfo&&info?.status!=='READY'))throw paperError('CASH_PAPER_RETRY_UNAVAILABLE');
      // A platform-account failure retries with the normal model; any other
      // retry still needs the separately configured retry model.
      if(info?.providerAccount)model=undefined;
      else if(!model)throw paperError('CASH_PAPER_RETRY_UNAVAILABLE');
    }else if(existing.status!=='NOT_READ')return {...existing,reused:true};
    provider.configuration(scope,messageId);
    if(active>=maxActive)throw paperError('CASH_PAPER_BUSY',429);
    active++;
    try{
      // Preparation can fail safely before intent/provider dispatch.
      const content=await provider.prepare(source);
      const dispatch=provider.plan?await provider.plan(scope,content,model,messageId):()=>provider.read(scope,content,model);
      const claimed=await repository.claim(scope,actor,messageId,checksum,reread,model);
      if(!claimed.claimed)return {...claimed.state,reused:true};
      let result;
      try{const raw=rawPaperSchema.parse(await dispatch());normalizePaper(raw);result={status:'EXTRACTED_UNVERIFIED',raw};}
      catch(error){
        // Never log photo content, keys or raw provider text: only the stable code.
        console.warn('CASH_PAPER_READ_FAILED',JSON.stringify({code:error?.code||'UNKNOWN',status:error?.status??null,providerStatus:error?.providerStatus??null,storeId:scope.storeId}));
        result={status:'REQUIRES_REVIEW',...(error?.providerAccount===true||error?.code==='CASH_PAPER_PROVIDER_ACCOUNT'?{failure:'PROVIDER_ACCOUNT'}:{})};
      }
      // Commit separately with the ORIGINAL generation. A lost completion is
      // still a durable intent, never permission for another paid dispatch.
      return await repository.complete(scope,actor,messageId,checksum,result,reread);
    }finally{active--;}
  }
  return {read,retry:(scope,actor,request)=>read(scope,actor,request,'retry'),reread:(scope,actor,request)=>read(scope,actor,request,true)};
}
