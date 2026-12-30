import React,{useEffect,useRef,useState} from "react";
import {playCameraBeep} from "./pos-alert-sounds.js";
import {openZoneWindow,showClipInZoneWindow} from "./zone-alert-screen.js";

const SHOW_MS=8000;
const CLIP_WAIT_MS=120_000;

export default function CameraZoneAlerts({api,storeId,beep=playCameraBeep}){
  const [alerts,setAlerts]=useState([]);
  const [enabled,setEnabled]=useState(false);
  const [zone,setZone]=useState(null);
  const request=useRef(api),seen=useRef(new Set()),zoneRef=useRef(null),turn=useRef(0);
  request.current=api;
  // The second-screen window only follows a click, because browsers block popups opened by a timer.
  const openZone=async()=>{const win=await openZoneWindow(window);zoneRef.current=win;setZone(win)};
  // Shows the operator clip of one detection in the zone window. Only existing POS clips, never live video.
  async function showClip(alert){
    const win=zoneRef.current;if(!win||win.closed)return;
    const mine=++turn.current,path=`/api/store-pos/stores/${encodeURIComponent(storeId)}/camera-clips/${encodeURIComponent(alert.id)}`;
    const same=()=>turn.current===mine&&zoneRef.current===win&&!win.closed;
    try{
      let {state}=await request.current(path,{method:"POST"});
      for(const until=Date.now()+CLIP_WAIT_MS;same()&&state==="WAITING"&&Date.now()<until;){await new Promise(done=>setTimeout(done,3000));if(same())({state}=await request.current(path))}
      if(!same()||state!=="READY")return;
      const token=sessionStorage.getItem("storeOperatorToken");
      const response=await fetch(`${path}/media`,{headers:token?{Authorization:`Bearer ${token}`}:{}});
      if(!response.ok||!same())return;
      const url=URL.createObjectURL(await response.blob());
      if(!showClipInZoneWindow(win,url,`📷 ${alert.cameraName||"Κάμερα"}`))URL.revokeObjectURL(url);
    }catch{/* The banner and the sale keep working without the second screen. */}
  }
  useEffect(()=>{
    let timer,active=true;const controller=new AbortController(),hide=new Set();
    async function poll(){
      let delay=60_000;
      try{
        const data=await request.current(`/api/store-pos/stores/${encodeURIComponent(storeId)}/camera-zone-alerts`,{signal:controller.signal});
        if(!active)return;
        delay=data.enabled?3000:60_000;
        setEnabled(Boolean(data.enabled));
        const fresh=(data.alerts||[]).filter(alert=>!seen.current.has(alert.id));
        if(fresh.length){
          fresh.forEach(alert=>seen.current.add(alert.id));
          setAlerts(current=>[...fresh,...current].slice(0,3));
          beep(storeId);
          if(zoneRef.current&&!zoneRef.current.closed)showClip(fresh[0]);
          const ids=new Set(fresh.map(alert=>alert.id)),done=window.setTimeout(()=>{hide.delete(done);setAlerts(current=>current.filter(alert=>!ids.has(alert.id)))},SHOW_MS);
          hide.add(done);
        }
      }catch{/* A camera message never interrupts the sale. */}
      finally{if(active)timer=window.setTimeout(poll,delay)}
    }
    poll();
    return()=>{active=false;controller.abort();window.clearTimeout(timer);hide.forEach(id=>window.clearTimeout(id))};
  },[storeId]);
  const zoneOpen=Boolean(zone&&!zone.closed);
  return <>
    {enabled&&!zoneOpen&&<button type="button" onClick={openZone} style={{position:"fixed",right:"1rem",bottom:"1rem",zIndex:19,padding:".5rem .8rem",borderRadius:".5rem",border:0,background:"#123750",color:"#fff",fontWeight:700}}>🖥 Οθόνη καμερών</button>}
    {alerts.length>0&&<aside role="status" aria-label="Ειδοποίηση κάμερας" style={{position:"fixed",left:"50%",top:"4.5rem",transform:"translateX(-50%)",zIndex:19,pointerEvents:"none",maxWidth:"calc(100vw - 2rem)",padding:".6rem 1rem",borderRadius:".5rem",background:"#123750",color:"#fff",fontWeight:700,boxShadow:"0 6px 20px rgba(0,0,0,.25)"}}>
      {alerts.map(alert=><div key={alert.id}>📷 Κάποιος στη ζώνη: {alert.cameraName||"Κάμερα"}</div>)}
    </aside>}
  </>;
}
