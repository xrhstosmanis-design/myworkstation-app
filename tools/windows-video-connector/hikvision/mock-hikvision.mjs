// Test double of a Hikvision recorder. Never shipped to a store.
// Usage: node mock-hikvision.mjs <recording.ps> <options-json>
import http from "node:http";
import {readFileSync} from "node:fs";
import crypto from "node:crypto";
const [,,recordingPath,optionsJson="{}"]=process.argv;
const options={label:"LOCAL",offsetMinutes:120,user:"viewer",password:"mock-pass",element:"trackList",method:"POST",recording:true,denied:false,...JSON.parse(optionsJson)};
const recording=readFileSync(recordingPath),segmentStart=new Date(Date.now()-10*60000),state={unauthorized:0,search:[],download:[],methods:[],authorizations:0};
const md5=value=>crypto.createHash("md5").update(value).digest("hex");
const stamp=date=>date.toISOString().slice(0,19);
const labelled=date=>options.label==="LOCAL"?new Date(date.getTime()+options.offsetMinutes*60000):date;
const xml=(res,body,status=200)=>{res.writeHead(status,{"content-type":"application/xml"});res.end(`<?xml version="1.0" encoding="UTF-8"?>${body}`)};
function authorized(req){
 const header=req.headers.authorization||"";
 if(header)state.authorizations++;
 if(!header.startsWith("Digest "))return false;
 const field=name=>header.match(new RegExp(`${name}="?([^",]+)"?`))?.[1]||"";
 const ha1=md5(`${options.user}:hik:${options.password}`),ha2=md5(`${req.method}:${field("uri")}`);
 return field("username")===options.user&&field("response")===md5(`${ha1}:${field("nonce")}:${field("nc")}:${field("cnonce")}:${field("qop")}:${ha2}`);
}
const server=http.createServer((req,res)=>{
 const chunks=[];req.on("data",chunk=>chunks.push(chunk));req.on("end",()=>{
  const body=Buffer.concat(chunks).toString("utf8"),path=req.url;
  if(path==="/__state")return res.end(JSON.stringify(state));
  if(!authorized(req)){if(req.headers.authorization)state.unauthorized++;res.writeHead(401,{"www-authenticate":`Digest realm="hik", qop="auth", nonce="${crypto.randomUUID()}"`});return res.end()}
  if(path==="/ISAPI/System/deviceInfo")return xml(res,"<DeviceInfo><model>iDS-7116HQHI-M1/T</model><serialNumber>MOCK</serialNumber><firmwareVersion>V4.84.002</firmwareVersion></DeviceInfo>");
  if(path==="/ISAPI/System/time")return xml(res,`<Time><timeMode>NTP</timeMode><localTime>${stamp(new Date(Date.now()+options.offsetMinutes*60000))}${options.noOffset?"":"+02:00"}</localTime></Time>`);
  if(/^\/ISAPI\/Streaming\/channels\/\d+01\/picture$/.test(path)){state.pictures=(state.pictures||0)+1;state.busy=(state.busy||0)+1;state.mostBusy=Math.max(state.mostBusy||0,state.busy);const picture=options.pictureBytes?Buffer.concat([Buffer.from([255,216]),Buffer.alloc(options.pictureBytes,7),Buffer.from([255,217])]):Buffer.from([255,216,1,2,255,217]);return void setTimeout(()=>{state.busy--;res.writeHead(200,{"content-type":"image/jpeg"});res.end(picture)},options.pictureDelay||0)}
  if(path==="/ISAPI/Event/notification/alertStream"){
   res.writeHead(200,{"content-type":"multipart/mixed; boundary=boundary"});
   const send=(type,channel,stateName="active",extra="")=>{const alert=`<EventNotificationAlert version="2.0" xmlns="http://www.isapi.org/ver20/XMLSchema"><channelID>${channel}</channelID><eventType>${type}</eventType><eventState>${stateName}</eventState>${extra}</EventNotificationAlert>`;res.write(`--boundary\r\nContent-Type: application/xml\r\nContent-Length: ${alert.length}\r\n\r\n${alert.slice(0,60)}`);setTimeout(()=>res.write(`${alert.slice(60)}\r\n`),50)};
   send("videoloss",1,"inactive");
   const steps=[["VMD",4],["VMD",7,"active","<targetType>vehicle</targetType>"],["VMD",12,"active","<targetType>human</targetType>"],["fielddetection",10],["fielddetection",10],["fielddetection",8,"inactive"],["linedetection",3],["fielddetection",5,"active","<detectionTarget>vehicle</detectionTarget>"],["fielddetection",10]];
   steps.forEach((step,index)=>setTimeout(()=>send(...step),300+index*250));
   setTimeout(()=>{res.write(Buffer.from([255,216,0,1,2,255,217]));if(options.dropStream)res.end()},300+steps.length*250);
   return;
  }
  if(path==="/ISAPI/ContentMgmt/search"){
   if(options.denied)return xml(res,"<ResponseStatus/>",403);
   if(!body.includes(`<${options.element}>`))return xml(res,"<ResponseStatus><statusString>Invalid XML Content</statusString></ResponseStatus>",400);
   const [from,to]=["startTime","endTime"].map(name=>new Date(body.match(new RegExp(`<${name}>([^<]+)`))[1])),track=body.match(/<trackID>(\d+)/)[1];
   state.search.push([track,from.toISOString(),to.toISOString()]);
   const split=options.split?new Date(Date.now()-options.split*1000):null,now=new Date();
   const segments=(options.recording?(split?[[segmentStart,split],[split,now]]:[[segmentStart,now]]):[]).map(pair=>pair.map(labelled)).filter(([a,b])=>b>from&&a<to);
   const compact=date=>stamp(date).replace(/[-:]/g,"")+"Z";
   return xml(res,`<CMSearchResult><responseStatus>true</responseStatus><numOfMatches>${segments.length}</numOfMatches><matchList>${segments.map(([a,b])=>`<searchMatchItem><trackID>${track}</trackID><timeSpan><startTime>${stamp(a)}Z</startTime><endTime>${stamp(b)}Z</endTime></timeSpan><mediaSegmentDescriptor><contentType>video</contentType><playbackURI>rtsp://192.168.1.100/Streaming/tracks/${track}${options.slash===false?"":"/"}?starttime=${compact(a)}&amp;endtime=${compact(b)}&amp;name=ch01_00&amp;size=99</playbackURI></mediaSegmentDescriptor></searchMatchItem>`).join("")}</matchList></CMSearchResult>`);
  }
  if(path==="/ISAPI/ContentMgmt/download"){
   state.methods.push(req.method);
   if(req.method!==options.method)return xml(res,"<ResponseStatus><statusString>Invalid Operation</statusString></ResponseStatus>",405);
   const named=body.includes("name=");
   state.download.push([...body.match(/starttime=(\w+)&amp;endtime=(\w+)/).slice(1,3),named]);
   // A recorder that sends the whole file, without saying how large it is.
   if(options.whole==="always"||(options.whole==="named"&&named)){
    res.writeHead(200,{"content-type":"video/mpeg"});const block=Buffer.alloc(1048576,1);let sent=0;
    const more=()=>{while(sent<400&&!res.destroyed){sent++;state.wholeMegabytes=sent;if(!res.write(block))return res.once("drain",more)}if(!res.destroyed)res.end()};
    return more();
   }
   res.writeHead(200,{"content-type":"video/mpeg"});return res.end(Buffer.concat([Buffer.from("IMKH"),Buffer.alloc(36),recording]));
  }
  res.writeHead(404);res.end();
 });
});
server.listen(0,"127.0.0.1",()=>console.log(server.address().port));
