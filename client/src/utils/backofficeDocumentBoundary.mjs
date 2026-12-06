import {readBackofficeContext,watchBackofficeContext} from './backofficeSessionBoundary.mjs';

let installed=null;
const blocked=()=>Object.assign(new Error('Η προηγούμενη προβολή Backoffice δεν είναι πλέον ενεργή.'),{code:'BACKOFFICE_SESSION_CHANGED'});

// Only explicit, synchronous authentication transitions may adopt new storage.
// A different tab's credentials always retire this document instead.
export function commitBackofficeDocumentContext(callback){
  if(installed){installed.commit(callback);return true}
  callback();return false;
}

export function invalidateBackofficeDocument(reason='context-invalidated'){
  return installed?installed.invalidate(reason):false;
}

export function installBackofficeDocumentBoundary({window:win=globalThis.window,storage=win.localStorage,onInvalidated=()=>{},onCommitted=()=>{}}={}){
  if(installed)throw new Error('Backoffice document boundary already installed');
  const originalFetch=win.fetch;
  let baseline=readBackofficeContext(storage).key,generation=0,reason=null,disposed=false;
  const invalidate=next=>{if(!reason){reason=next;onInvalidated(next)}return false};
  const check=()=>{
    if(disposed||reason)return false;
    try{return readBackofficeContext(storage).key===baseline||invalidate('context-changed')}
    catch{return invalidate('context-unavailable')}
  };
  // An old generation must not invalidate an intentionally established new one.
  const assertCurrent=epoch=>{if(epoch!==generation||!check())throw blocked()};
  const guardPromise=async(operation,epoch)=>{
    assertCurrent(epoch);
    try{const result=await operation();assertCurrent(epoch);return result}
    catch(error){assertCurrent(epoch);throw error}
  };
  const wrapStream=(stream,epoch)=>{
    if(!stream)return stream;
    return new Proxy(stream,{get(target,key){
      assertCurrent(epoch);
      if(key==='getReader')return (...args)=>{
        assertCurrent(epoch);const reader=target.getReader(...args);
        return new Proxy(reader,{get(value,name){
          assertCurrent(epoch);
          if(name==='read')return (...readArgs)=>guardPromise(()=>value.read(...readArgs),epoch);
          const member=Reflect.get(value,name,value);return typeof member==='function'?member.bind(value):member;
        }});
      };
      // Do not hand a raw stream to a consumer that could read after retirement.
      if(['pipeTo','pipeThrough','tee',Symbol.asyncIterator,'values'].includes(key))return ()=>{throw new Error('Χρησιμοποίησε ανάγνωση απάντησης ή ελεγχόμενο reader στο Backoffice.');};
      const member=Reflect.get(target,key,target);return typeof member==='function'?member.bind(target):member;
    }});
  };
  const wrapResponse=(response,epoch)=>new Proxy(response,{get(target,key){
    assertCurrent(epoch);
    if(key==='clone')return ()=>{assertCurrent(epoch);return wrapResponse(target.clone(),epoch)};
    if(['json','text','blob','arrayBuffer','formData','bytes'].includes(key)&&typeof target[key]==='function')return (...args)=>guardPromise(()=>target[key](...args),epoch);
    if(key==='body')return wrapStream(target.body,epoch);
    const member=Reflect.get(target,key,target);return typeof member==='function'?member.bind(target):member;
  }});
  const isApi=input=>{
    try{const url=new URL(typeof input==='string'?input:(input?.url??input?.href),win.location.href);return url.origin===win.location.origin&&(url.pathname==='/api'||url.pathname.startsWith('/api/'))}
    catch{return false}
  };
  const fetch=async(input,options)=>{
    if(!isApi(input))return originalFetch.call(win,input,options);
    const epoch=generation;
    const response=await guardPromise(()=>originalFetch.call(win,input,options),epoch);
    return wrapResponse(response,epoch);
  };
  const boundary={fetch,check,invalidate,commit(callback){
    assertCurrent(generation);
    try{
      const result=callback();
      if(result&&typeof result.then==='function')throw new Error('Backoffice context commit must be synchronous');
      generation++;reason='context-committed';onCommitted();
      return result;
    }catch(error){invalidate('context-commit-failed');throw error}
  },dispose(){
    if(disposed)return;
    disposed=true;generation++;stop();
    if(win.fetch===fetch)win.fetch=originalFetch;
    if(installed===boundary)installed=null;
  }};
  win.fetch=fetch;installed=boundary;
  const stop=watchBackofficeContext(boundary,win,win.document);
  return boundary;
}
