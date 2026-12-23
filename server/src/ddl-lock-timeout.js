import {schemaStatementIsNoop} from './schema-noop.js';
// Schema statements (ALTER/CREATE/DROP…) need strong table locks. Waiting for
// one behind a long-running read queues every later query on that table, which
// stopped all stores for 6 minutes on 20/12/2026 during a deploy. Each schema
// statement therefore waits at most a few seconds for its lock, then gives way
// and retries later instead of blocking the line.
const schemaStatement=/^(?:ALTER|CREATE|DROP|COMMENT\s+ON|DO)\b/i;
const outsideTransaction=/\bCONCURRENTLY\b|^\s*(?:VACUUM|REINDEX|CREATE\s+DATABASE|DROP\s+DATABASE)\b/i;
export const DDL_LOCK_TIMEOUT_MS=5000;

export function statementText(args){
  const first=args[0];
  if(typeof first==='string')return first;
  if(Array.isArray(first)&&Array.isArray(first.raw))return first.join(' ');
  if(first&&Array.isArray(first.strings))return first.strings.join(' ');
  if(first&&typeof first.sql==='string')return first.sql;
  return '';
}

export function isGuardedSchemaStatement(text){
  const sql=String(text||'').replace(/^(?:\s*--[^\n]*\n|\s*\/\*[\s\S]*?\*\/)*\s*/,'');
  if(!schemaStatement.test(sql)||outsideTransaction.test(sql))return false;
  return !/^DO\b/i.test(sql)||/\b(?:ALTER|CREATE|DROP)\s/i.test(sql);
}

const isLockTimeout=error=>{
  const code=error?.meta?.code??error?.code;
  return code==='55P03'||/lock timeout/i.test(String(error?.message||''));
};

// A failed catalogue read never hides the statement: it simply runs as before.
const alreadyApplied=async(client,text)=>{try{return await schemaStatementIsNoop(client,text)}catch{return false}};

export function withDdlLockTimeout(client,{timeoutMs=DDL_LOCK_TIMEOUT_MS,attempts=8,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),log=(...args)=>console.warn(...args)}={}){
  const guarded=method=>(...args)=>{
    const text=statementText(args);
    if(!isGuardedSchemaStatement(text))return client[method](...args);
    return (async()=>{
      // Values are never part of a recognised statement: $executeRaw templates
      // with parameters keep their own path.
      if(args.length===1&&await alreadyApplied(client,text))return 0;
      for(let attempt=1;;attempt++){
        try{
          return await client.$transaction(async tx=>{
            await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${Number(timeoutMs)}ms'`);
            return tx[method](...args);
          },{maxWait:30000,timeout:600000});
        }catch(error){
          if(!isLockTimeout(error)||attempt>=attempts)throw error;
          log('DDL_LOCK_TIMEOUT_RETRY',JSON.stringify({attempt,statement:text.trim().split(/\s+/).slice(0,5).join(' ').slice(0,120)}));
          await wait(Math.min(30000,2000*attempt));
        }
      }
    })();
  };
  return new Proxy(client,{get(target,key,receiver){
    if(key==='$executeRawUnsafe'||key==='$executeRaw')return guarded(key);
    return Reflect.get(target,key,receiver);
  }});
}
