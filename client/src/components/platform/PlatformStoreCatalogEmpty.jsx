import React,{useEffect,useMemo,useState} from "react";
import {createPortal} from "react-dom";
import {Trash2,XCircle} from "lucide-react";
import "./platform-promo-modal.css";

const api=async(path,options={})=>{const token=localStorage.getItem("token");const r=await fetch(path,{...options,headers:{"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`}:{}),...(options.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||`Σφάλμα ${r.status}`);return d};
const base="/api/platform/master-catalog/catalog-replace/empty";
const PHRASE="ΔΙΑΓΡΑΦΗ ΟΛΩΝ";
const nf=n=>Number(n||0).toLocaleString("el-GR");

// Super Admin: permanently delete a store's whole catalogue, for a blank handover.
export default function PlatformStoreCatalogEmpty(){
 const [toolbar,setToolbar]=useState(null),[open,setOpen]=useState(false),[targets,setTargets]=useState([]),[storeId,setStoreId]=useState(""),[plan,setPlan]=useState(null),[name,setName]=useState(""),[phrase,setPhrase]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[done,setDone]=useState(null);
 const stores=useMemo(()=>targets.flatMap(c=>(c.stores||[]).map(s=>({...s,companyName:c.name}))),[targets]);
 useEffect(()=>{const resolve=()=>setToolbar(document.querySelector(".platform-title-actions"));resolve();const t=setInterval(resolve,500);return()=>clearInterval(t)},[]);
 useEffect(()=>{if(!open)return;api("/api/platform/master-catalog/bulk/targets").then(d=>setTargets(d.companies||[])).catch(e=>setError(e.message))},[open]);
 const reset=()=>{setPlan(null);setName("");setPhrase("");setDone(null);setError("")};
 const preview=async()=>{reset();setBusy(true);try{setPlan(await api(`${base}/preview`,{method:"POST",body:JSON.stringify({storeId})}))}catch(e){setError(e.message)}finally{setBusy(false)}};
 const canCommit=plan?.ready&&name.trim()===plan.store.name.trim()&&phrase.trim()===PHRASE&&!busy;
 const commit=async()=>{if(!canCommit||!window.confirm(`ΟΡΙΣΤΙΚΗ ΔΙΑΓΡΑΦΗ ${nf(plan.products)} ειδών του «${plan.store.name}». Δεν αναιρείται. Συνέχεια;`))return;
  // The answer can be lost on a phone: ask the audit too, so the result is shown either way.
  const since=new Date(Date.now()-60000).toISOString();let finished=false;
  const finish=result=>{if(finished)return;finished=true;setDone(result);setPlan(null);setBusy(false);setError("")};
  const poll=async()=>{while(!finished){await new Promise(r=>setTimeout(r,10000));if(finished)return;try{const st=await api(`${base}/status?storeId=${encodeURIComponent(plan.store.id)}&since=${encodeURIComponent(since)}`);if(st.done)finish(st.result)}catch{}}};
  setBusy(true);setError("");poll();
  try{finish(await api(`${base}/commit`,{method:"POST",body:JSON.stringify({storeId:plan.store.id,token:plan.token,storeName:name,confirmation:phrase.trim()})}))}
  catch(e){if(!finished){setError(`${e.message} — ελέγχεται αν ολοκληρώθηκε…`);setTimeout(()=>{if(!finished){finished=true;setBusy(false);setError(`${e.message}. Δεν βρέθηκε ολοκληρωμένη διαγραφή· κάντε ξανά προεπισκόπηση.`)}},60000)}}};
 const launcher=toolbar?createPortal(<button onClick={()=>{setOpen(true);reset()}}><Trash2/>Άδειασμα καταλόγου</button>,toolbar):null;
 return <>{launcher}{open&&<div className="platform-promo-overlay"><section className="platform-promo-modal" style={{maxWidth:900}}>
  <header><div><small>SUPER ADMIN</small><h2>Άδειασμα καταλόγου καταστήματος</h2><p>Διαγράφει οριστικά όλα τα είδη, τα barcode, τις τιμές και το απόθεμα. Μένουν προμηθευτές, κατηγορίες, τμήματα ΦΠΑ, myDATA και τιμολόγια. Οι γραμμές των τιμολογίων μένουν χωρίς σύνδεση με είδος.</p></div><button onClick={()=>setOpen(false)} disabled={busy}><XCircle/></button></header>
  {error&&<div className="pp-alert error">{error}</div>}
  {busy&&plan&&<div className="pp-alert">Εκτελείται η διαγραφή· μπορεί να διαρκέσει μερικά λεπτά. Μην κλείσετε τη σελίδα.</div>}
  {done&&<div className="pp-alert success">Ολοκληρώθηκε: διαγράφηκαν {nf(done.deletedProducts)} είδη και {nf(done.deletedBarcodes)} barcode{done.archivedProducts?`, αρχειοθετήθηκαν ${nf(done.archivedProducts)}`:""}. Καταγραφή {done.auditId}.</div>}
  <div className="pp-controls">
   <label>Κατάστημα που θα αδειάσει<select value={storeId} onChange={e=>{setStoreId(e.target.value);reset()}} disabled={busy}><option value="">Επιλογή</option>{stores.map(s=><option key={s.id} value={s.id}>{s.companyName} · {s.name}</option>)}</select></label>
   <label>&nbsp;<button type="button" onClick={preview} disabled={!storeId||busy}>{busy&&!plan?"Έλεγχος…":"Προεπισκόπηση"}</button></label>
  </div>
  {plan&&<div className="pp-products" style={{maxHeight:520}}>
   {plan.blockers.map((b,i)=><div key={i} className="pp-alert error">{b}</div>)}
   <div className="pp-title"><span>{plan.store.companyName} · {plan.store.name}</span><b>Διαγραφή {nf(plan.toDelete)} · Αρχειοθέτηση {nf(plan.toArchive)} · {nf(plan.barcodes)} barcodes · απόθεμα {nf(plan.stockUnits)} τεμ. · {nf(plan.sales)} πωλήσεις στο ιστορικό</b></div>
   {plan.archived.length>0&&<details><summary>Είδη που δεν διαγράφονται και αρχειοθετούνται ({nf(plan.toArchive)})</summary>{plan.archived.map(a=><div key={a.id}>{a.sku||"—"} · {a.name} — {a.references.join(", ")}</div>)}</details>}
   {plan.ready&&<div className="pp-controls"><label>Γράψτε το όνομα «{plan.store.name}»<input value={name} onChange={e=>setName(e.target.value)} placeholder={plan.store.name}/></label><label>Γράψτε «{PHRASE}»<input value={phrase} onChange={e=>setPhrase(e.target.value)} placeholder={PHRASE}/></label><label>&nbsp;<button type="button" className="danger" onClick={commit} disabled={!canCommit}>Οριστική διαγραφή</button></label></div>}
  </div>}
 </section></div>}</>;
}
