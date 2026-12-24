import React,{useEffect,useRef,useState} from "react";
import {Camera,Copy,RefreshCw} from "lucide-react";
import VideoPackageDownload from "../video/VideoPackageDownload.jsx";
import HikvisionSetupDownload from "../video/HikvisionSetupDownload.jsx";

function JumboLabSnapshot({api,storeId,configured,online}){
 const [image,setImage]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const request=useRef(null);
 useEffect(()=>()=>{request.current?.abort()},[]);
 const download=async()=>{
  setError("");
  try{
   const token=localStorage.getItem("token");
   const path=`/api/video-admin/stores/${encodeURIComponent(storeId)}/packages/jumbo-setup`;
   const response=await fetch(path,{headers:token?{Authorization:`Bearer ${token}`}:{}});
   if(!response.ok||!response.headers.get("content-type")?.startsWith("application/octet-stream"))
    throw Error("Η λήψη του εγκαταστάτη Jumbo απέτυχε.");
   const url=URL.createObjectURL(await response.blob()),link=document.createElement("a");
   try{link.href=url;link.download="MyWorkStation-Jumbo-LAB.ps1";link.click()}
   finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
  }catch(e){setError(e.message)}
 };
 const capture=async()=>{
  if(request.current||!online||!configured)return;
  const controller=new AbortController();
  request.current=controller;
  const path=`/api/video-admin/stores/${encodeURIComponent(storeId)}/jumbo-snapshot`;
  setBusy(true);setError("");setImage("");
  try{
   const {commandId}=await api(path,{method:"POST",signal:controller.signal});
   if(!commandId)throw Error("Δεν δημιουργήθηκε αίτημα εικόνας.");
   for(let attempt=0;attempt<36&&!controller.signal.aborted;attempt++){
    const result=await api(`${path}/${encodeURIComponent(commandId)}`,{signal:controller.signal});
    if(controller.signal.aborted)return;
    if(result.status==="READY"&&result.jpeg){setImage(result.jpeg);return}
    if(result.status==="FAILED"||result.status==="COMPLETED")throw Error("Ο Connector δεν επέστρεψε εικόνα Jumbo.");
    await new Promise(resolve=>setTimeout(resolve,1500));
   }
   if(!controller.signal.aborted)throw Error("Δεν ελήφθη εικόνα Jumbo στον διαθέσιμο χρόνο.");
  }catch(e){if(!controller.signal.aborted)setError(e.message)}
  finally{
   request.current=null;
   if(!controller.signal.aborted)setBusy(false);
  }
 };
 return <div className="commerce-form">
  <p>Jumbo RTSP · {!configured?"Εκκρεμεί η ρύθμιση της κάμερας":online?"Connector ONLINE":"Connector OFFLINE"}</p>
  {configured&&!online&&<>
   <button type="button" onClick={download}>Λήψη εγκαταστάτη Jumbo για Windows</button>
   <p>Στο PC της κάμερας, άνοιξε το αρχείο με PowerShell. Όταν σου ζητήσει κωδικό, δημιούργησέ τον από το κουμπί «Δημιουργία κωδικού Video Connector» σε αυτή την οθόνη.</p>
  </>}
  <button type="button" onClick={capture} disabled={busy||!online||!configured}>Δοκιμαστική εικόνα</button>
  {busy&&<p role="status">Αναμονή δοκιμαστικής εικόνας…</p>}
  {error&&<p className="commerce-error" role="alert">{error}</p>}
  {image&&<img src={`data:image/jpeg;base64,${image}`} alt="Δοκιμαστική εικόνα Jumbo" width={320} height={180}/>}
 </div>;
}

export default function BackofficeVideoAuditPanel({api:sendRequest,storeId,companyId,readOnly=false,packages=true}){
 const api=(path,options={})=>{
  if(readOnly&&String(options.method||'GET').toUpperCase()!=='GET')return Promise.reject(Error('Η πρόσβαση επιτρέπει μόνο προβολή.'));
  return sendRequest(path,options);
 };
 const [storedData,setData]=useState(null),[code,setCode]=useState(null),[error,setError]=useState("");
 const sequence=useRef(0),currentScope=useRef(''),scope=JSON.stringify([companyId,storeId,readOnly]);currentScope.current=scope;
 const [loadedScope,setLoadedScope]=useState(''),[busy,setBusy]=useState(false);
 const data=loadedScope===scope?storedData:null;
 const load=async()=>{
  const current=++sequence.current,own=scope;setData(null);setLoadedScope('');setCode(null);setError('');setBusy(true);
  if(!storeId){setBusy(false);return}
  try{
   const result=await api(`/api/video-admin/stores/${encodeURIComponent(storeId)}`);
   if(current!==sequence.current||own!==currentScope.current)return;
   if(readOnly&&(result?.companyId!==companyId||result.storeId!==storeId||result.store?.id!==storeId||!Array.isArray(result.cameras)))throw Error('Δεν επιβεβαιώθηκε το κατάστημα των καμερών.');
   setData(result);setLoadedScope(own);
  }catch(e){if(current===sequence.current&&own===currentScope.current)setError(e.message)}
  finally{if(current===sequence.current&&own===currentScope.current)setBusy(false)}
 };
 useEffect(()=>{setCode(null);load();return()=>{sequence.current++}},[storeId,companyId,readOnly,sendRequest]);
 const pairing=async()=>{if(readOnly)return;try{setError("");setCode(await api(`/api/video-admin/stores/${encodeURIComponent(storeId)}/pairing-code`,{method:"POST",body:JSON.stringify({minutes:15})}))}catch(e){setError(e.message)}};
 const saveCameras=async()=>{if(readOnly)return;try{setError("");const result=await api(`/api/video-admin/stores/${encodeURIComponent(storeId)}/cameras`,{method:"PUT",body:JSON.stringify({cameras:data.cameras})});setData(v=>({...v,cameras:result.cameras}))}catch(e){setError(e.message)}};
 if(!data)return <section className="commerce-box"><h3><Camera/> Κάμερες / Video Audit</h3>{error?<div className="commerce-error" role="alert">{error}</div>:<p>Φόρτωση…</p>}{readOnly&&<button type="button" disabled={busy} onClick={load}>Ανανέωση κατάστασης</button>}</section>;
 const setCamera=(i,k,v)=>setData(d=>({...d,cameras:d.cameras.map((c,x)=>x===i?{...c,[k]:v}:c)}));
 return <section className="commerce-box">
  <h3><Camera/> Κάμερες / Video Audit</h3><p><b>{data.store.name}</b> · Κατάσταση connector: <b>{data.connector?.online?"ONLINE":"OFFLINE"}</b></p>
  {error&&<div className="commerce-error" role="alert">{error}</div>}
  <div className="commerce-notice">NVR: {data.connection.provider||"—"} · {readOnly?`${data.connection.protocol||"—"} · ${data.connection.connectionStatus||"—"}`:(data.connection.endpoint||"Δεν έχει ρυθμιστεί")} · Retention {data.connection.retentionDays||30} ημέρες. Τα στοιχεία σύνδεσης/κωδικός NVR παραμένουν προστατευμένα.</div>
  {packages&&!readOnly&&storeId&&data.store.id===storeId&&<VideoPackageDownload downloadUrl={`/api/video-admin/stores/${encodeURIComponent(storeId)}/packages/hikvision-precheck`}/>}
  {packages&&!readOnly&&storeId&&data.store.id===storeId&&<HikvisionSetupDownload downloadUrl={`/api/video-admin/stores/${encodeURIComponent(storeId)}/packages/hikvision-setup`}/>}
  <div className="commerce-form">{!readOnly&&<button type="button" onClick={pairing}>Δημιουργία κωδικού Video Connector</button>}{!readOnly&&code&&<div className="commerce-success"><b>Pairing code: {code.code}</b><br/><small>Ισχύει έως {new Date(code.expiresAt).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false})}</small><button type="button" onClick={()=>navigator.clipboard.writeText(code.code)}><Copy/> Αντιγραφή</button></div>}<button type="button" disabled={busy} onClick={load}><RefreshCw/> Ανανέωση κατάστασης</button></div>
  {packages&&!readOnly&&data.store.id===storeId&&data.jumbo&&<JumboLabSnapshot key={scope} api={api} storeId={storeId} {...data.jumbo}/>}
  <h3>Κάμερες και ζώνες</h3>{data.cameras.map((c,i)=><div className="commerce-form" key={c.cameraKey||i}><input disabled={readOnly} value={c.cameraKey} onChange={e=>setCamera(i,"cameraKey",e.target.value)} placeholder="Κανάλι / ID"/><input disabled={readOnly} value={c.displayName} onChange={e=>setCamera(i,"displayName",e.target.value)} placeholder="Όνομα κάμερας"/><select disabled={readOnly} value={c.zone} onChange={e=>setCamera(i,"zone",e.target.value)}><option value="POS_1">POS 1</option><option value="POS_2">POS 2</option><option value="WAREHOUSE">Αποθήκη</option><option value="ENTRANCE">Είσοδος</option><option value="DELIVERY">Delivery</option><option value="OTHER">Άλλη ζώνη</option></select>{!readOnly&&<><input value={c.streamReference==="ZONE_ALERT"?"":c.streamReference||""} disabled={c.streamReference==="ZONE_ALERT"} onChange={e=>setCamera(i,"streamReference",e.target.value)} placeholder="Stream / vendor ref"/><label className="video-zone-alert"><input type="checkbox" checked={c.streamReference==="ZONE_ALERT"} disabled={Boolean(c.streamReference)&&c.streamReference!=="ZONE_ALERT"} onChange={e=>setCamera(i,"streamReference",e.target.checked?"ZONE_ALERT":"")}/> Μήνυμα στο ταμείο</label></>}</div>)}{!readOnly&&<button type="button" onClick={saveCameras}>Αποθήκευση καμερών</button>}
  <p><small>Η σύνδεση είναι event-only, χωρίς ήχο. Το Video Audit χρησιμοποιεί μόνο τα χρονικά αποσπάσματα που ζητούνται από εξουσιοδοτημένο χρήστη.</small></p>
 </section>;
}
