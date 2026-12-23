import React,{useEffect,useRef,useState} from 'react';
import {ALERTS,audioReady,createAlertClock,mutedUntil,nextAlert,playAlert,setMuted} from './pos-alert-sounds.js';
import './pos-alert-sounds.css';
// Rings for unread Chat, missing barcodes and shelf labels until each job is done.
export default function PosAlertSounds({api,storeId,barcodeCount,labelCount,chatOpen=false,chatSignal=null,blocked={},play=playAlert,ready=audioReady}){
  const [chatCount,setChatCount]=useState(null),[until,setUntil]=useState(()=>mutedUntil(storeId));
  const clock=useRef(createAlertClock()),latest=useRef({});
  latest.current={counts:{chat:chatCount,barcode:barcodeCount,labels:labelCount},blocked:{...blocked,chat:chatOpen?'repeat':false}};
  useEffect(()=>{
    let live=true,timer;
    const load=async()=>{let wait=20_000;
      try{const result=await api(`/api/store-chat/stores/${encodeURIComponent(storeId)}/unread`);if(live)setChatCount(result?.storeId===storeId?Number(result.count)||0:0)}
      // Chat not enabled for this store: do not keep asking.
      catch(error){if(error?.status===403)wait=30*60_000;if(live)setChatCount(null)}
      if(live)timer=setTimeout(load,wait);
    };
    load();return()=>{live=false;clearTimeout(timer)};
  },[api,storeId,chatOpen,chatSignal]);
  useEffect(()=>{
    const tick=()=>{const now=Date.now(),quiet=mutedUntil(storeId,now);setUntil(quiet);
      const kind=nextAlert(clock.current,latest.current.counts,{now,blocked:latest.current.blocked,muted:Boolean(quiet)||!ready()});if(kind)play(kind)};
    const timer=setInterval(tick,3000);return()=>clearInterval(timer);
  },[storeId,play,ready]);
  const pending=Object.entries(latest.current.counts).filter(([,count])=>Number(count)>0);
  if(!pending.length&&!until)return null;
  const text=pending.map(([kind,count])=>`${ALERTS[kind].label}: ${count}`).join(' · ');
  const toggle=()=>{const next=until?0:Date.now()+3_600_000;setMuted(storeId,next);setUntil(next)};
  return <button type="button" className={`pos-alert-sound${until?' sound-off':''}`} aria-pressed={Boolean(until)} onClick={toggle}
    title={`${text||'Χωρίς εκκρεμότητες'}. ${until?'Πάτησε για να ανοίξει ο ήχος.':'Ο ήχος σταματά όταν τακτοποιηθούν. Πάτησε για σίγαση 1 ώρας.'}`}>
    {until?`🔕 έως ${new Date(until).toLocaleTimeString('el-GR',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Europe/Athens'})}`:'🔔 Ήχος'}</button>;
}
