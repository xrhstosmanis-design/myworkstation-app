import React,{useEffect,useRef,useState} from "react";
import {playCameraBeep} from "./pos-alert-sounds.js";

const SHOW_MS=8000;

export default function CameraZoneAlerts({api,storeId,beep=playCameraBeep}){
  const [alerts,setAlerts]=useState([]);
  const request=useRef(api),seen=useRef(new Set());
  request.current=api;
  useEffect(()=>{
    let timer,active=true;const controller=new AbortController(),hide=new Set();
    async function poll(){
      let delay=60_000;
      try{
        const data=await request.current(`/api/store-pos/stores/${encodeURIComponent(storeId)}/camera-zone-alerts`,{signal:controller.signal});
        if(!active)return;
        delay=data.enabled?3000:60_000;
        const fresh=(data.alerts||[]).filter(alert=>!seen.current.has(alert.id));
        if(fresh.length){
          fresh.forEach(alert=>seen.current.add(alert.id));
          setAlerts(current=>[...fresh,...current].slice(0,3));
          beep(storeId);
          const ids=new Set(fresh.map(alert=>alert.id)),done=window.setTimeout(()=>{hide.delete(done);setAlerts(current=>current.filter(alert=>!ids.has(alert.id)))},SHOW_MS);
          hide.add(done);
        }
      }catch{/* A camera message never interrupts the sale. */}
      finally{if(active)timer=window.setTimeout(poll,delay)}
    }
    poll();
    return()=>{active=false;controller.abort();window.clearTimeout(timer);hide.forEach(id=>window.clearTimeout(id))};
  },[storeId]);
  if(!alerts.length)return null;
  return <aside role="status" aria-label="Ειδοποίηση κάμερας" style={{position:"fixed",left:"50%",top:"4.5rem",transform:"translateX(-50%)",zIndex:19,pointerEvents:"none",maxWidth:"calc(100vw - 2rem)",padding:".6rem 1rem",borderRadius:".5rem",background:"#123750",color:"#fff",fontWeight:700,boxShadow:"0 6px 20px rgba(0,0,0,.25)"}}>
    {alerts.map(alert=><div key={alert.id}>📷 Κάποιος στη ζώνη: {alert.cameraName||"Κάμερα"}</div>)}
  </aside>;
}
