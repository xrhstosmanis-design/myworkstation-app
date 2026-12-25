import React,{useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import AiOwnerWallet from "../voice/AiOwnerWallet.jsx";
import "./pos-ai-balance.css";

const euros=micros=>(Number(micros||0)/1000000).toLocaleString("el-GR",{style:"currency",currency:"EUR"});
const titles={OK:"Διαθέσιμο υπόλοιπο AI",LOW:"Χαμηλό υπόλοιπο AI. Χρειάζεται ανανέωση.",EMPTY:"Το υπόλοιπο AI εξαντλήθηκε."};

// The amount is shown to every operator. The server decides who may open the movements.
export default function PosAiBalance({api,storeId,refreshMs=300_000}){
  const [balance,setBalance]=useState(null),[open,setOpen]=useState(false),request=useRef(api),stable=useRef((...args)=>request.current(...args));
  request.current=api;
  const path=`/api/ai-wallet/pos/stores/${encodeURIComponent(storeId)}/balance`;
  useEffect(()=>{
    let live=true;
    const load=async()=>{try{const value=await request.current(path,{cache:"no-store"});if(live)setBalance(value?.enabled===true?value:null)}catch{if(live)setBalance(null)}};
    load();const timer=setInterval(load,refreshMs);window.addEventListener("myworkstation:ai-usage",load);
    return()=>{live=false;clearInterval(timer);window.removeEventListener("myworkstation:ai-usage",load)};
  },[path,refreshMs]);
  useEffect(()=>{if(!open)return;const key=event=>{if(event.key==="Escape")setOpen(false)};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key)},[open]);
  if(!balance&&!open)return null;
  return <>{balance&&<button type="button" className="pos-ai-balance-button" data-state={balance.state} title={titles[balance.state]||titles.OK} onClick={()=>setOpen(true)}>AI: {euros(balance.availableMicros)}</button>}
    {open&&createPortal(<div className="pos-ai-balance" role="dialog" aria-modal="true" aria-label="Υπόλοιπο AI καταστήματος">
      <section>
        <header><b>Υπόλοιπο AI</b><button type="button" autoFocus onClick={()=>setOpen(false)}>Κλείσιμο</button></header>
        <div className="pos-ai-balance-body"><AiOwnerWallet api={stable.current} storeId={storeId} enabled basePath="/api/ai-wallet/pos/stores/"/></div>
      </section>
    </div>,document.body)}</>;
}
