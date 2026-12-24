import React,{useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import "./pos-camera-clips.css";

const clock=value=>new Date(value).toLocaleTimeString("el-GR",{hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false,timeZone:"Europe/Athens"});
const loadMedia=async path=>{
  const response=await fetch(path,{headers:{Authorization:`Bearer ${sessionStorage.getItem("storeOperatorToken")||""}`}});
  if(!response.ok)throw new Error("Το βίντεο δεν άνοιξε. Δοκίμασε ξανά.");
  return URL.createObjectURL(await response.blob());
};

// Recorded clips of the cameras chosen for POS messages. The server decides which ones; the till cameras never appear here.
export default function PosCameraClips({api,storeId,media=loadMedia,pollMs=3000}){
  const [enabled,setEnabled]=useState(false),[open,setOpen]=useState(false),[clips,setClips]=useState(null),[current,setCurrent]=useState(null),[video,setVideo]=useState(null),[note,setNote]=useState("");
  const run=useRef(0),request=useRef(api),base=`/api/store-pos/stores/${encodeURIComponent(storeId)}`;
  request.current=api;
  useEffect(()=>{
    let live=true,timer;
    const check=async()=>{try{const data=await request.current(`${base}/camera-zone-alerts`);if(live)setEnabled(Boolean(data?.enabled))}catch{/* keep the last known state */}if(live)timer=setTimeout(check,60_000)};
    check();return()=>{live=false;clearTimeout(timer);run.current+=1};
  },[base]);
  useEffect(()=>()=>{if(video)URL.revokeObjectURL?.(video)},[video]);
  const stop=()=>{run.current+=1;setCurrent(null);setVideo(null);setNote("")};
  const load=async()=>{setClips(null);try{setClips((await request.current(`${base}/camera-clips`))?.clips||[])}catch(error){setClips([]);setNote(error.message)}};
  const show=()=>{stop();setOpen(true);load()};
  const close=()=>{stop();setOpen(false)};
  useEffect(()=>{if(!open)return;const key=event=>{if(event.key==="Escape")close()};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key)},[open]);
  const play=async clip=>{
    const turn=run.current+=1,path=`${base}/camera-clips/${encodeURIComponent(clip.id)}`,same=()=>run.current===turn;
    setCurrent(clip);setVideo(null);setNote("Ετοιμάζεται το βίντεο. Συνήθως θέλει μέχρι 2 λεπτά.");
    try{
      let {state}=await request.current(path,{method:"POST"});
      for(const until=Date.now()+300_000;same()&&state==="WAITING"&&Date.now()<until;){await new Promise(done=>setTimeout(done,pollMs));if(same())({state}=await request.current(path))}
      if(!same())return;
      if(state!=="READY")return setNote(state==="OFFLINE"?"Οι κάμερες δεν είναι συνδεδεμένες αυτή τη στιγμή.":"Το βίντεο δεν ήρθε. Πάτησέ το ξανά σε λίγο.");
      const url=await media(`${path}/media`);
      if(!same())return URL.revokeObjectURL?.(url);
      setVideo(url);setNote("");
    }catch(error){if(same())setNote(error.message)}
  };
  if(!enabled&&!open)return null;
  return <><button type="button" className="pos-camera-clips-button" onClick={show}>📹 Κάμερες</button>
    {open&&createPortal(<div className="pos-camera-clips" role="dialog" aria-modal="true" aria-label="Βίντεο καμερών">
      <section>
        <header><b>Βίντεο καμερών · τελευταίες 24 ώρες</b><button type="button" onClick={close}>Κλείσιμο</button></header>
        <div className="pos-camera-clips-body">
          <ul>{clips===null?<li>Φόρτωση…</li>:clips.length?clips.map(clip=><li key={clip.id}><button type="button" aria-pressed={current?.id===clip.id} onClick={()=>play(clip)}><b>{clock(clip.eventAt)}</b> {clip.cameraName}</button></li>):<li>Δεν υπάρχουν κινήσεις.</li>}</ul>
          <div className="pos-camera-clips-player">{current&&<b>{current.cameraName} · {clock(current.eventAt)}</b>}{video&&<video src={video} controls autoPlay muted playsInline/>}<p role="status">{note||(current?"":"Διάλεξε μια κίνηση από τη λίστα.")}</p></div>
        </div>
      </section>
    </div>,document.body)}</>;
}
