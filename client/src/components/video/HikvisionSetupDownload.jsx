import React,{useEffect,useRef,useState} from "react";
import "./video-package-download.css";

export default function HikvisionSetupDownload({downloadUrl}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[done,setDone]=useState(false);
 const current=useRef(null);
 useEffect(()=>{setBusy(false);setError("");setDone(false);return()=>{current.current?.abort();current.current=null}},[downloadUrl]);
 const download=async()=>{
  if(current.current||!downloadUrl)return;
  const controller=new AbortController();current.current=controller;
  setBusy(true);setError("");setDone(false);
  try{
   const token=localStorage.getItem("token"),response=await fetch(downloadUrl,{headers:token?{Authorization:`Bearer ${token}`}:{},signal:controller.signal});
   if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||`Η λήψη απέτυχε (${response.status}).`)}
   if(!response.headers.get("content-type")?.toLowerCase().startsWith("application/octet-stream"))throw new Error("Δεν επιστράφηκε έγκυρο αρχείο εγκατάστασης.");
   const blob=await response.blob();if(controller.signal.aborted)return;
   const url=URL.createObjectURL(blob),link=document.createElement("a");
   try{link.href=url;link.download="MyWorkStation_Hikvision_Setup.cmd";document.body.appendChild(link);link.click();setDone(true)}
   finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
  }catch(e){if(!controller.signal.aborted)setError(e.message||"Η λήψη απέτυχε.")}
  finally{if(current.current===controller){current.current=null;setBusy(false)}}
 };
 return <section className="video-package-download" aria-label="Εγκατάσταση Hikvision">
  <div className="video-package-heading"><div><h3>Εγκατάσταση Hikvision</h3><small>Windows 64-bit · μόνο ανάγνωση · χωρίς ήχο</small></div><button type="button" onClick={download} disabled={busy||!downloadUrl}>{busy?"Λήψη…":"Λήψη εγκατάστασης Hikvision"}</button></div>
  <p>Άνοιξε το αρχείο στο PC του καταστήματος. Θα ζητήσει τοπική IP, χρήστη και κωδικό καταγραφικού, αριθμό κάμερας ταμείου και κωδικό σύνδεσης. Αν η δοκιμή βίντεο δεν πετύχει, δεν εγκαθίσταται τίποτα.</p>
  {error&&<p role="alert" className="video-package-error">{error}</p>}
  {done&&<p role="status">Το αρχείο στάλθηκε στον browser. Έλεγξε τις λήψεις σου.</p>}
 </section>;
}
