import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";

export const hikvisionPrecheckPackage=Object.freeze({
 filename:"MyWorkStation_Hikvision_Precheck.zip",version:"1.0.0",size:5681,
 sha256:"a4355d9e0a9b4589083183225383dfc5cf13fb4e386461790ad252ff6055e931"
});
const packageUrl=new URL("../../../output/hikvision/MyWorkStation_Hikvision_Precheck.zip",import.meta.url);

export async function sendHikvisionPrecheck(res,{read=readFile}={}){
 let bytes;
 try{
  bytes=await read(packageUrl);
  if(bytes.length!==hikvisionPrecheckPackage.size||createHash("sha256").update(bytes).digest("hex")!==hikvisionPrecheckPackage.sha256)throw new Error("Package integrity mismatch");
 }catch{
  return res.status(503).json({error:"Το πακέτο ελέγχου δεν είναι διαθέσιμο. Δοκίμασε ξανά αργότερα."});
 }
 res.setHeader("Content-Type","application/zip");
 res.setHeader("Content-Disposition",`attachment; filename="${hikvisionPrecheckPackage.filename}"`);
 res.setHeader("Cache-Control","private, no-store");
 res.setHeader("X-Content-Type-Options","nosniff");
 res.setHeader("Content-Length",String(bytes.length));
 return res.send(bytes);
}

const connectorRoot=new URL("../../../tools/windows-video-connector/",import.meta.url);
const base64Text=value=>Buffer.from(String(value),"utf8").toString("base64");
const setupHeader=[
 "@echo off",
 "setlocal",
 "fltmc >nul 2>&1",
 "if errorlevel 1 goto elevate",
 'set "MWS_SELF=%~f0"',
 'powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:MWS_SELF,[Text.Encoding]::UTF8);$m=[char]35+\'MWS-SETUP\';& ([scriptblock]::Create($t.Substring($t.LastIndexOf($m)+$m.Length)))"',
 "exit /b",
 ":elevate",
 'set "MWS_SELF=%~f0"',
 `powershell.exe -NoProfile -Command "Start-Process -FilePath $env:ComSpec -Verb RunAs -ArgumentList ('/c '+[char]34+[char]34+$env:MWS_SELF+[char]34+[char]34)"`,
 "exit /b",
 "#MWS-SETUP"
].join("\r\n");

export async function buildHikvisionInstaller(store,{read=readFile}={}){
 const [setup,connector,recorder,preflight,live]=await Promise.all(
  ["hikvision/Start-HikvisionSetup.ps1","VideoConnector.ps1","hikvision/HikvisionRecorder.psm1","hikvision/HikvisionPreflight.psm1","hikvision/LiveView.psm1"]
   .map(name=>read(new URL(name,connectorRoot)))
 );
 const values={STORE_ID:base64Text(store.id),STORE_NAME:base64Text(store.name),CONNECTOR:encodeWindowsPowerShellScript(connector),RECORDER:encodeWindowsPowerShellScript(recorder),PREFLIGHT:encodeWindowsPowerShellScript(preflight),LIVE:encodeWindowsPowerShellScript(live)};
 const script=setup.toString("utf8").replace(/^\uFEFF/,"").replace(/__(STORE_ID|STORE_NAME|CONNECTOR|RECORDER|PREFLIGHT|LIVE)__/g,(_,key)=>values[key]);
 return Buffer.from(setupHeader+"\r\n"+script.replace(/\r?\n/g,"\r\n"),"utf8");
}

export async function sendHikvisionInstaller(res,store,options){
 let bytes;
 try{bytes=await buildHikvisionInstaller(store,options)}
 catch{return res.status(503).json({error:"Η εγκατάσταση Hikvision δεν είναι διαθέσιμη. Δοκίμασε ξανά αργότερα."})}
 res.setHeader("Content-Type","application/octet-stream");
 res.setHeader("Content-Disposition",'attachment; filename="MyWorkStation_Hikvision_Setup.cmd"');
 res.setHeader("Cache-Control","private, no-store");
 res.setHeader("X-Content-Type-Options","nosniff");
 return res.send(bytes);
}

const jumboRoot=new URL("../../../tools/windows-video-connector/",import.meta.url);

function encodeWindowsPowerShellScript(bytes){
 const script=bytes.toString("utf8").replace(/^\uFEFF/,"");
 return Buffer.from("\uFEFF"+script,"utf8").toString("base64");
}

export async function sendJumboLabInstaller(res,cameraKey,{read=readFile}={}){
 let script;
 try{
  const [bootstrap,installer,connector]=await Promise.all(
   ["Start-JumboLabSetup.ps1","Install-JumboLabConnector.ps1","VideoConnector.ps1"]
    .map(name=>read(new URL(name,jumboRoot)))
  );
  script=bootstrap.toString("utf8")
   .replace("__JUMBO_INSTALLER__",encodeWindowsPowerShellScript(installer))
   .replace("__JUMBO_CONNECTOR__",encodeWindowsPowerShellScript(connector))
   .replace("__JUMBO_KEY__",Buffer.from(cameraKey,"utf8").toString("base64"));
 }catch{
  return res.status(503).json({error:"Ο εγκαταστάτης Jumbo δεν είναι διαθέσιμος."});
 }
 res.setHeader("Content-Type","application/octet-stream");
 res.setHeader("Content-Disposition",'attachment; filename="MyWorkStation-Jumbo-LAB.ps1"');
 res.setHeader("Cache-Control","private, no-store");
 res.setHeader("X-Content-Type-Options","nosniff");
 return res.send(Buffer.from("\uFEFF"+script,"utf8"));
}
