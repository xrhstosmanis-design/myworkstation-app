// Repeated 4xx/503 answers are often returned without a log line, so a device or
// tab retrying every second stays invisible. One aggregated record per active
// minute names the route shape only: no IDs, query, body, headers, IP or user.
const WORD=/^[a-z]+(?:-[a-z]+)*$/;
const MAX_KEYS=200;

export function rejectedRouteShape(url){
  if(typeof url!=="string"||url.length>2048)return null;
  const path=url.split("?")[0];
  if(!path.startsWith("/api/"))return null;
  return "/"+path.split("/").filter(Boolean).slice(0,10)
    .map(part=>part.length<=40&&(WORD.test(part)||/^v\d$/.test(part))?part:":id").join("/");
}

export function createRejectedRequestMonitor({now=Date.now,emit=record=>console.info("MWS_HTTP_REJECTED",JSON.stringify(record)),windowMs=60_000,top=12}={}){
  let started=now(),collected=new Map(),total=0;
  const flush=time=>{
    if(time-started<windowMs)return;
    const rows=[...collected.values()].sort((a,b)=>b.count-a.count).slice(0,top),sum=total,from=started;
    collected=new Map();total=0;started=time;
    if(sum)emit({total:sum,top:rows,windowStart:new Date(from).toISOString(),windowEnd:new Date(time).toISOString()});
  };
  return (req,res,next)=>{
    if(typeof res?.once!=="function")return next();
    // Mounted routers rewrite req.url, so keep the address as it arrived.
    const url=req.originalUrl||req.url,method=req.method;
    res.once("finish",()=>{
      try{
        flush(now());
        const status=res.statusCode;
        if(status<400)return;
        const route=rejectedRouteShape(url);if(!route)return;
        total++;
        const key=`${status} ${method} ${route}`,row=collected.get(key);
        if(row)row.count++;
        else if(collected.size<MAX_KEYS)collected.set(key,{status,method,route,count:1});
      }catch{/* telemetry must never change a response */}
    });
    next();
  };
}
