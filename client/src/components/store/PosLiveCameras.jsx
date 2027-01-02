import React,{useEffect,useRef,useState} from "react";
import {createLiveScreen,openSecondScreen} from "./live-camera-screen.js";

// One window for the whole browser tab: it stays open when the next operator signs in.
let screen=null;
const isOpen=()=>Boolean(screen&&!screen.closed);

// Shown only when the camera program of the store sends live pictures and the operator may see the cameras.
export default function PosLiveCameras({api,storeId,open=openSecondScreen,create=createLiveScreen,checkMs=60_000}){
  const [ready,setReady]=useState(false),[opened,setOpened]=useState(isOpen),[note,setNote]=useState("");
  const request=useRef(api),path=`/api/store-pos/stores/${encodeURIComponent(storeId)}/camera-live`;
  request.current=api;
  const access=()=>request.current(path,{method:"POST"});
  useEffect(()=>{
    let active=true,timer;
    const check=async()=>{
      try{const answer=await request.current(path);if(!active)return;setReady(Boolean(answer?.ready))}
      catch(error){if(!active)return;setReady(false);if(error?.status===403)return}
      timer=window.setTimeout(check,checkMs);
    };
    check();
    if(isOpen())screen.start(access);
    const watch=window.setInterval(()=>setOpened(isOpen()),1000),leave=()=>{if(isOpen())screen.close()};
    window.addEventListener("pagehide",leave);
    return()=>{active=false;window.clearTimeout(timer);window.clearInterval(watch);window.removeEventListener("pagehide",leave);if(isOpen())screen.stop()};
  },[path]);
  const show=async()=>{
    setNote("");
    if(isOpen())return screen.focus();
    const target=await open(window);
    if(!target)return setNote("Ο browser δεν άνοιξε το παράθυρο. Πάτησέ το ξανά και επίτρεψε τα αναδυόμενα παράθυρα.");
    screen=create({target,access});screen.start();setOpened(true);
  };
  if(!ready)return null;
  return <><button type="button" className="pos-camera-clips-button" aria-pressed={opened} onClick={show}>🖥 Οθόνη καμερών{opened?" · ανοιχτή":""}</button>{note&&<span role="alert" style={{color:"#fff",fontSize:14}}>{note}</span>}</>;
}
