import React,{useEffect,useMemo,useState} from "react";
import {RefreshCcw,XCircle} from "lucide-react";

const api=async(path,options={})=>{const token=localStorage.getItem("token");const r=await fetch(path,{...options,headers:{"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`}:{}),...(options.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||`Σφάλμα ${r.status}`);return d};
const base="/api/platform/master-catalog/catalog-replace";
const dept=d=>d?`${d.description} · κωδ. ${d.code??"—"} · ${d.vatRate}%${d.register!=null?` · τμ. ${d.register}`:""}`:"—";

// Super Admin: replace a store's whole catalogue with another store's catalogue.
export default function PlatformStoreCatalogReplace(){
 const [toolbar,setToolbar]=useState(null),[open,setOpen]=useState(false),[targets,setTargets]=useState([]),[source,setSource]=useState(""),[destination,setDestination]=useState(""),[plan,setPlan]=useState(null),[typed,setTyped]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[done,setDone]=useState(null);
 const stores=useMemo(()=>targets.flatMap(c=>(c.stores||[]).map(s=>({...s,companyId:c.id,companyName:c.name}))),[targets]);
 useEffect(()=>{const resolve=()=>setToolbar(document.querySelector(".platform-title-actions"));resolve();const t=setInterval(resolve,500);return()=>clearInterval(t)},[]);
 useEffect(()=>{if(!open)return;api("/api/platform/master-catalog/bulk/targets").then(d=>setTargets(d.companies||[])).catch(e=>setError(e.message))},[open]);
 const reset=()=>{setPlan(null);setTyped("");setDone(null);setError("")};
 const preview=async()=>{setBusy(true);reset();try{setPlan(await api(`${base}/preview`,{method:"POST",body:JSON.stringify({sourceStoreId:source,destinationStoreId:destination})}))}catch(e){setError(e.message)}finally{setBusy(false)}};
 const canCommit=plan?.ready&&typed.trim()===plan.destinationStore.name.trim()&&!busy;
 const commit=async()=>{if(!canCommit||!window.confirm(`ΟΡΙΣΤΙΚΗ ΔΙΑΓΡΑΦΗ ${plan.destination.products} ειδών του «${plan.destinationStore.name}» και αντιγραφή ${plan.source.toCopy} ειδών από «${plan.sourceStore.name}». Δεν αναιρείται. Συνέχεια;`))return;
  setBusy(true);setError("");try{setDone(await api(`${base}/commit`,{method:"POST",body:JSON.stringify({sourceStoreId:source,destinationStoreId:destination,token:plan.token,confirm:true,destinationStoreName:typed})}));setPlan(null);setTyped("")}catch(e){setError(e.message)}finally{setBusy(false)}};
 const launcher=toolbar?<button onClick={()=>{setOpen(true);reset()}}><RefreshCcw/>Αντικατάσταση καταλόγου</button>:null;
 const sourceStore=stores.find(s=>s.id===source);
 return <>{launcher}{open&&<div className="platform-promo-overlay"><section className="platform-promo-modal" style={{maxWidth:1100}}>
  <header><div><small>SUPER ADMIN</small><h2>Αντικατάσταση καταλόγου καταστήματος</h2><p>Διαγράφει οριστικά όλα τα είδη της εταιρείας προορισμού και αντιγράφει τα ενεργά είδη της προέλευσης. Τμήματα ΦΠΑ προορισμού με κωδικό Kiosk, τιμές προορισμού όπου υπάρχει ίδιο barcode, απόθεμα 0.</p></div><button onClick={()=>setOpen(false)}><XCircle/></button></header>
  {error&&<div className="pp-alert error">{error}</div>}
  {done&&<div className="pp-alert success">Ολοκληρώθηκε: διαγράφηκαν {done.deletedProducts} είδη, αρχειοθετήθηκαν {done.archivedProducts}, δημιουργήθηκαν {done.createdProducts} ({done.keptDestinationPrice} με την προηγούμενη τιμή του καταστήματος). Απόθεμα 0 — ακολουθεί απογραφή. Καταγραφή {done.auditId}.</div>}
  <div className="pp-controls">
   <label>Από κατάστημα (πηγή)<select value={source} onChange={e=>{setSource(e.target.value);setDestination("");reset()}}><option value="">Επιλογή</option>{stores.map(s=><option key={s.id} value={s.id}>{s.companyName} · {s.name}</option>)}</select></label>
   <label>Σε κατάστημα (θα αντικατασταθεί)<select value={destination} onChange={e=>{setDestination(e.target.value);reset()}} disabled={!source}><option value="">Επιλογή</option>{stores.filter(s=>s.id!==source&&s.companyId!==sourceStore?.companyId).map(s=><option key={s.id} value={s.id}>{s.companyName} · {s.name}</option>)}</select></label>
   <label>&nbsp;<button type="button" onClick={preview} disabled={!source||!destination||busy}>{busy?"Έλεγχος…":"Προεπισκόπηση"}</button></label>
  </div>
  {plan&&<div className="pp-products" style={{maxHeight:520}}>
   {plan.blockers.map((b,i)=><div key={i} className="pp-alert error">{b}</div>)}
   <div className="pp-title"><span>Προορισμός: {plan.destinationStore.companyName} · {plan.destinationStore.name}</span><b>Διαγραφή {plan.destination.toDelete} · Αρχειοθέτηση {plan.destination.toArchive} · {plan.destination.barcodes} barcodes · απόθεμα {plan.destination.stockUnits} τεμ.</b></div>
   <div className="pp-title"><span>Πηγή: {plan.sourceStore.companyName} · {plan.sourceStore.name}</span><b>Αντιγραφή {plan.source.toCopy} / {plan.source.products} ειδών · {plan.source.keptDestinationPrice} κρατούν τιμή προορισμού{plan.source.priceConflicts?` · ${plan.source.priceConflicts} με αντικρουόμενες τιμές (παίρνουν τιμή πηγής)`:""}</b></div>
   <table style={{width:"100%"}}><thead><tr><th>Τμήμα πηγής</th><th>→ Τμήμα προορισμού</th><th>Είδη</th></tr></thead><tbody>{plan.departmentMap.map((m,i)=><tr key={i}><td>{dept(m.sourceDepartment)}</td><td>{m.destinationDepartment?dept(m.destinationDepartment):<b style={{color:"#b91c1c"}}>{m.reason}</b>}</td><td>{m.count}</td></tr>)}</tbody></table>
   {plan.source.unmapped.length>0&&<details open><summary>Είδη χωρίς βέβαιη αντιστοίχιση ({plan.source.unmapped.length})</summary>{plan.source.unmapped.slice(0,100).map(u=><div key={u.id}>{u.sku||"—"} · {u.name} — {u.reason}</div>)}</details>}
   {plan.destination.archived.length>0&&<details><summary>Είδη που δεν διαγράφονται (αναφορές) και αρχειοθετούνται ({plan.destination.toArchive})</summary>{plan.destination.archived.map(a=><div key={a.id}>{a.sku||"—"} · {a.name} — {a.references.join(", ")}</div>)}</details>}
   {plan.ready&&<div className="pp-controls"><label>Για επιβεβαίωση γράψτε το όνομα «{plan.destinationStore.name}»<input value={typed} onChange={e=>setTyped(e.target.value)} placeholder={plan.destinationStore.name}/></label><label>&nbsp;<button type="button" className="danger" onClick={commit} disabled={!canCommit}>Οριστική αντικατάσταση</button></label></div>}
  </div>}
 </section></div>}</>;
}
