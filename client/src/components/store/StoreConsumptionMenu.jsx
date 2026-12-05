import React,{useEffect,useRef,useState} from "react";
import {Store,X} from "lucide-react";
import "./store-consumption-menu.css";

const euro=value=>Number(value||0).toLocaleString("el-GR",{style:"currency",currency:"EUR"});
const labels={SELF_CONSUMPTION:"Η ΙΔΙΑ ΚΑΤΑΝΑΛΩΣΗ",PRODUCT_DESTRUCTION:"Η ΚΑΤΑΣΤΡΟΦΗ ΠΡΟΪΟΝΤΩΝ"};
const destructionReasons=Object.freeze(["Λήξη","Φθορά","Λάθος παρασκευή"]);

export default function StoreConsumptionMenu({api,store,cart,onClose,onDone,setError,setMessage}){
 const [busy,setBusy]=useState(false),[kind,setKind]=useState(null),[reason,setReason]=useState("");
 const mounted=useRef(true),scope=useRef({storeId:store.id,api,locked:false});
 if(scope.current.storeId!==store.id||scope.current.api!==api)scope.current={storeId:store.id,api,locked:false};
 const owner=scope.current,current=()=>mounted.current&&scope.current===owner;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 useEffect(()=>{setKind(null);setReason("");setBusy(false)},[store.id,api]);
 const close=()=>{if(current()&&!owner.locked)onClose?.()};
 const rows=(cart||[]).filter(row=>!row.exchangeReturn);
 const total=rows.reduce((sum,row)=>sum+Number(row.salePrice||0)*Number(row.quantity||0),0);
 const submit=async selected=>{
  if(!current()||owner.locked||!Object.hasOwn(labels,selected))return;
  if(!rows.length)return setError?.("Χτύπησε πρώτα τουλάχιστον ένα προϊόν.");
  if(selected==="PRODUCT_DESTRUCTION"&&!reason.trim())return setError?.("Γράψε αιτιολογία για την καταστροφή προϊόντων.");
  owner.locked=true;setBusy(true);
  try{
   const result=await api(`/api/store-pos/stores/${store.id}/consumption`,{method:"POST",body:JSON.stringify({kind:selected,note:selected==="PRODUCT_DESTRUCTION"?reason.trim():null,items:rows.map(row=>({productId:row.id,quantity:row.quantity}))})});
   if(!current())return;
   const suffix=result.countsTurnover?"μετρά στον τζίρο μετρητών":"δεν μετρά στον τζίρο";
   setMessage?.(`${labels[selected]} ${euro(result.total)} καταχωρίστηκε χωρίς απόδειξη, αφαιρέθηκε από stock και ${suffix}.`);
   onDone?.();onClose?.();
  }catch(error){if(current())setError?.(error.message)}finally{owner.locked=false;if(current())setBusy(false)}
 };
 return <div className="store-consumption-overlay" onMouseDown={e=>e.target===e.currentTarget&&close()}><section className="store-consumption-menu"><header><div><small>ΚΑΤΑΣΤΗΜΑ</small><h3>{store.name}</h3></div><button type="button" aria-label="Κλείσιμο μενού καταστήματος" disabled={busy} onClick={close}><X/></button></header><div className="store-consumption-summary"><Store/><div><b>{rows.length?`${rows.reduce((s,r)=>s+Number(r.quantity||0),0)} τεμ.`:"Δεν υπάρχουν προϊόντα"}</b><span>Αξία προϊόντων {euro(total)}</span></div></div><div className="store-consumption-actions"><div className="store-consumption-reserved-slot" aria-hidden="true"/><button disabled={busy||!rows.length} onClick={()=>{if(!current()||owner.locked)return;setKind("SELF_CONSUMPTION");submit("SELF_CONSUMPTION")}}><b>ΙΔΙΑ ΚΑΤΑΝΑΛΩΣΗ</b><span>Μειώνει stock · χωρίς απόδειξη · δεν μετρά στον τζίρο</span></button><button className={kind==="PRODUCT_DESTRUCTION"?"active":""} disabled={busy||!rows.length} onClick={()=>{if(current()&&!owner.locked)setKind("PRODUCT_DESTRUCTION")}}><b>ΚΑΤΑΣΤΡΟΦΗ ΠΡΟΪΟΝΤΩΝ</b><span>Μειώνει stock · χωρίς απόδειξη · δεν μετρά στον τζίρο · καταγράφεται με αιτιολογία</span></button></div>{kind==="PRODUCT_DESTRUCTION"&&<div className="store-consumption-reason"><div role="group" aria-label="Έτοιμες αιτιολογίες καταστροφής" style={{gridColumn:"1 / -1",display:"flex",gap:8,flexWrap:"wrap"}}>{destructionReasons.map(value=><button type="button" key={value} aria-pressed={reason===value} disabled={busy} style={{background:reason===value?"#087a52":"#fff",color:reason===value?"#fff":"#27483f",border:"1px solid #c7d5d1"}} onClick={()=>{if(current()&&!owner.locked)setReason(value)}}>{value}</button>)}</div><label>Αιτιολογία καταστροφής<input autoFocus disabled={busy} value={reason} onChange={e=>{if(current()&&!owner.locked)setReason(e.target.value)}} maxLength={500} placeholder="Επίλεξε παραπάνω ή γράψε άλλη αιτιολογία"/></label><button type="button" disabled={busy||!reason.trim()} onClick={()=>submit("PRODUCT_DESTRUCTION")}>{busy?"Καταχώριση…":"Καταχώριση καταστροφής"}</button></div>}</section></div>;
}
