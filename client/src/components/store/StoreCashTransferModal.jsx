import React,{useEffect,useRef,useState} from "react";
import {X} from "lucide-react";
import "./store-shift-menu.css";
import "./store-cash-transfer.css";

export default function StoreCashTransferModal({api,store,direction="OUT",allowed=true,onClose,onChanged}){
 const [overview,setOverview]=useState(null),[sessionId,setSessionId]=useState(""),[amount,setAmount]=useState(""),[reason,setReason]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[done,setDone]=useState(false);
 const [destination,setDestination]=useState("OWNER"),[loadedStore,setLoadedStore]=useState(null),[submitted,setSubmitted]=useState(false);
 const scope=useRef(store.id);scope.current=store.id;
 const request=useRef(null);
 const lock=useRef(false),key=useRef(crypto.randomUUID()),live=useRef(true),access=useRef(allowed);access.current=allowed;
 useEffect(()=>{let current=true;live.current=true;api(`/api/transactions/stores/${encodeURIComponent(store.id)}/cash-transfer/context`).then(value=>{if(current){setOverview(value);setLoadedStore(store.id);setSessionId(value.openSession?.id||"")}}).catch(e=>{if(current)setError(e.message)});return()=>{current=false;live.current=false}},[api,store.id]);
 useEffect(()=>{if(!allowed)onClose()},[allowed,onClose]);
 const context=loadedStore===store.id?overview:null;
 const sessions=context?.openSessions||[],session=sessions.find(s=>s.id===sessionId),incoming=direction==="IN";
 const between=!incoming&&destination!=="OWNER",destinations=(context?.destinationSessions||[]).filter(s=>s.id!==sessionId);
 const submit=async event=>{
  event.preventDefault();if(lock.current||done||!access.current)return;
  if(!request.current){
   const value=Number(amount.replace(",","."));
   if(!Number.isFinite(value)||value<=0||Math.abs(value*100-Math.round(value*100))>0.00001)return setError("Βάλε θετικό ποσό με έως δύο δεκαδικά.");
   if(reason.trim().length<3)return setError("Η αιτιολογία είναι υποχρεωτική (τουλάχιστον 3 χαρακτήρες).");
   if(!session)return setError("Επίλεξε ενεργή βάρδια / ταμείο.");
   if(between&&!destinations.some(s=>s.id===destination))return setError("Επίλεξε ενεργή βάρδια παραλαβής.");
   request.current={storeId:store.id,path:`/api/transactions/stores/${encodeURIComponent(store.id)}/${between?"shift-cash-transfer":"cash-transfer"}`,options:{method:"POST",...(incoming?{headers:{"x-mws-terminal-pos":session.terminalPos}}:{}),body:JSON.stringify({...(between?{destinationSessionId:destination}:{direction}),amount:value,reason:reason.trim(),sessionId:session.id,idempotencyKey:key.current})}};
  }
  const submission=request.current,requestStore=submission.storeId;
  if(requestStore!==store.id)return setError("Το κατάστημα άλλαξε. Κλείσε τη φόρμα και άνοιξέ την ξανά.");
  lock.current=true;setSubmitted(true);setBusy(true);setError("");
  try{
   await api(submission.path,submission.options);
   if(live.current&&scope.current===requestStore){setDone(true);onChanged?.()}
  }catch(e){if(live.current&&scope.current===requestStore)setError(/καθυστέρησε|network|fetch/i.test(e.message||"")?"Δεν επιβεβαιώθηκε η μεταφορά. Ελέγξτε το Audit ή επαναλάβετε από την ίδια φόρμα.":e.message)}finally{lock.current=false;if(live.current&&scope.current===requestStore)setBusy(false)}
 };

 return <div className="shift-overlay"><section className="shift-close-modal cash-transfer-modal"><header><div><small>MYWORKSTATION · {store.name}</small><h2>Μεταφορά μετρητών</h2><p>{incoming?"Ιδιοκτήτης → Ταμείο":between?"Ταμείο → Άλλη ενεργή βάρδια":"Ταμείο → Ιδιοκτήτης"}</p></div><button type="button" disabled={busy} onClick={onClose} aria-label="Κλείσιμο μεταφοράς"><X/></button></header><form className="shift-close-body" onSubmit={submit}>
  <p>Η μεταφορά καταγράφεται ξεχωριστά στη βάρδια και στο Audit. {incoming?"Προσθέτει μετρητά στο ταμείο.":between?"Αφαιρεί μετρητά από αυτή τη βάρδια και τα προσθέτει στη βάρδια παραλαβής. Δεν καταχωρίζεται ως έξοδο.":"Αφαιρεί μετρητά από το ταμείο προς τον Ιδιοκτήτη."}</p>
  {incoming?<label>Ενεργό ταμείο<select value={sessionId} disabled={busy||done||submitted} onChange={e=>setSessionId(e.target.value)}><option value="">Επίλεξε ταμείο</option>{sessions.map(s=><option key={s.id} value={s.id}>{s.terminalPos} · {s.shiftLabel}</option>)}</select></label>:<p>Ταμείο: {session?.terminalPos||"Δεν υπάρχει ενεργή βάρδια"}</p>}
  {!incoming&&<label>Παραλήπτης<select aria-label="Παραλήπτης μεταφοράς" value={destination} disabled={busy||done||submitted} onChange={e=>setDestination(e.target.value)}><option value="OWNER">Ιδιοκτήτης</option>{destinations.map(s=><option key={s.id} value={s.id}>{s.terminalPos} · {s.shiftLabel}</option>)}</select>{destinations.length===0&&<small>Δεν υπάρχει άλλη ενεργή βάρδια στο κατάστημα.</small>}</label>}
  <label>Ποσό (€)<input inputMode="decimal" value={amount} disabled={busy||done||submitted} onChange={e=>setAmount(e.target.value)} placeholder="0,00"/></label>
  <label>Αιτιολογία<input value={reason} maxLength={400} disabled={busy||done||submitted} onChange={e=>setReason(e.target.value)}/></label>
  {(context?.shiftTransfers||[]).filter(row=>row.sessionId===sessionId).length>0&&<section aria-label="Μεταφορές ενεργής βάρδιας"><h3>Μεταφορές ενεργής βάρδιας</h3><ul>{(context.shiftTransfers||[]).filter(row=>row.sessionId===sessionId).map(row=><li key={row.id}><b>{row.type==="TRANSFER_AMOUNT"?"Παραλαβή":"Παράδοση"} {Number(row.amount).toLocaleString("el-GR",{style:"currency",currency:"EUR"})}</b> · {row.counterpartTerminalPos} · {row.counterpartShiftLabel} · {row.actorName}{row.occurredAt?` · ${new Date(row.occurredAt).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false})}`:""}<br/>{row.description}</li>)}</ul></section>}
  {error&&<div role="alert">{error}{submitted&&<p>Τα στοιχεία της υποβολής παραμένουν κλειδωμένα. Η επανάληψη από αυτή τη φόρμα στέλνει την ίδια μεταφορά.</p>}</div>}{done&&<div role="status">Η μεταφορά καταχωρίστηκε.</div>}
  <button type="submit" disabled={!allowed||(!session&&!request.current)||request.current&&request.current.storeId!==store.id||busy||done}>{busy?"Καταχώριση…":"Καταχώριση μεταφοράς"}</button><button type="button" disabled={busy} onClick={onClose}>{done?"Κλείσιμο":"Άκυρο"}</button>
 </form></section></div>;
}
