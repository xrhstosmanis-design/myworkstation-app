import React,{useEffect,useMemo,useState} from "react";
import {Copy,Download,FileText,Monitor,Plus,RefreshCw,X} from "lucide-react";
import "./invoicepass-center.css";

// InvoicePass (29/12/2026, εντολή ιδιοκτήτη): ο Super Admin ανοίγει καταστήματα και βγάζει κωδικούς σύνδεσης μόνος του.
const BASE="/api/invoicepass";
const stamp=value=>value?new Date(value).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false,day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):"ποτέ";
const READ={READY:"περιμένει το «Ναι» στον υπολογιστή",RUNNING:"τρέχει τώρα",DONE:"έγινε",FAILED:"δεν ολοκληρώθηκε",CANCELLED:"ακυρώθηκε"};
const BATCH={READY:"Περιμένει",RUNNING:"Περνάει τώρα",DONE:"Πέρασε",PARTIAL:"Έμειναν κάποια",CANCELLED:"Ακυρώθηκε"};

export default function InvoicePassCenter({companies,request,onClose}){
 const [clients,setClients]=useState([]),[storeIds,setStoreIds]=useState([]),[selectedId,setSelectedId]=useState(""),[view,setView]=useState(null);
 const [form,setForm]=useState({name:"",taxId:""}),[device,setDevice]=useState("Υπολογιστής ταμείου"),[code,setCode]=useState(null),[busy,setBusy]=useState(""),[error,setError]=useState(""),[message,setMessage]=useState("");
 const names=useMemo(()=>new Map(companies.flatMap(company=>(company.stores||[]).map(store=>[store.id,store.name]))),[companies]);
 const rows=[...storeIds.map(id=>({storeId:id,name:names.get(id)||id,note:"Κατάστημα MyWorkStation",active:true,own:true})),...clients.map(client=>({...client,note:`Μόνο InvoicePass · ΑΦΜ ${client.taxId}`}))];
 const selected=rows.find(row=>row.storeId===selectedId);
 const act=async(key,work)=>{if(busy)return;setBusy(key);setError("");setMessage("");try{await work()}catch(e){setError(e.message)}finally{setBusy("")}};
 const loadList=async()=>{const result=await request(`${BASE}/clients`);setClients(result.clients||[]);setStoreIds(result.stores||[]);return result};
 const loadStore=async id=>setView(await request(`${BASE}/stores/${id}/overview`));
 useEffect(()=>{act("load",loadList)},[]);
 const open=id=>act("open",async()=>{setSelectedId(id);setView(null);setCode(null);await loadStore(id)});
 const create=event=>{event.preventDefault();act("create",async()=>{
  const made=await request(`${BASE}/clients`,{method:"POST",body:JSON.stringify({name:form.name.trim(),taxId:form.taxId.trim()})});
  setForm({name:"",taxId:""});await loadList();setSelectedId(made.storeId);setCode(null);await loadStore(made.storeId);setMessage(`Άνοιξε το «${made.name}». Βγάλε τώρα κωδικό σύνδεσης.`);
 })};
 const addDevice=()=>act("device",async()=>{const made=await request(`${BASE}/stores/${selectedId}/devices`,{method:"POST",body:JSON.stringify({name:device.trim()})});setCode(made);await loadStore(selectedId)});
 const removeDevice=row=>{if(window.confirm(`Να αποσυνδεθεί ο υπολογιστής «${row.name}» από το «${selected.name}»; Για να ξανασυνδεθεί θέλει νέο κωδικό.`))act("remove",async()=>{await request(`${BASE}/stores/${selectedId}/devices/${row.deviceId}/revoke`,{method:"POST",body:"{}"});await loadStore(selectedId);setMessage("Ο υπολογιστής αποσυνδέθηκε.")})};
 const toggle=()=>{const to=selected.active?"close":"open";if(selected.active&&!window.confirm(`Να σταματήσει το InvoicePass στο «${selected.name}»; Οι υπολογιστές του δεν θα περνάνε τιμολόγια μέχρι να το ξανανοίξεις.`))return;act("toggle",async()=>{await request(`${BASE}/clients/${selectedId}/${to}`,{method:"POST",body:"{}"});await loadList();setMessage(to==="open"?"Το κατάστημα άνοιξε ξανά.":"Το κατάστημα σταμάτησε.")})};
 const saveStart=startDate=>act("start",async()=>{await request(`${BASE}/clients/${selectedId}/start-date`,{method:"POST",body:JSON.stringify({startDate:startDate||null})});await loadList();setMessage(startDate?"Τα παλιότερα τιμολόγια δεν θα εμφανίζονται πια.":"Χωρίς ημερομηνία αρχής: κοιτά 45 μέρες πίσω.")});
 const askRead=()=>act("read",async()=>{await request(`${BASE}/stores/${selectedId}/reads`,{method:"POST",body:JSON.stringify({what:["history","items"]})});await loadStore(selectedId);setMessage("Στον υπολογιστή του καταστήματος πάτα «Έλεγχος τώρα» και μετά «Ναι, διάβασε».")});
 const setup=()=>act("setup",async()=>{
  const file=await request(`${BASE}/clients/setup`),bytes=Uint8Array.from(atob(file.content),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:"application/zip"})),link=document.createElement("a");
  link.href=url;link.download=file.name;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);setMessage(`Κατέβηκε η εγκατάσταση, έκδοση ${file.version}.`);
 });
 const copy=()=>act("copy",async()=>{await navigator.clipboard.writeText(code.pairingCode);setMessage("Ο κωδικός αντιγράφηκε.")});
 return <div className="platform-modal"><section className="platform-security-dialog invoicepass-center" role="dialog" aria-modal="true" aria-label="InvoicePass">
  <button type="button" className="modal-close" aria-label="Κλείσιμο" onClick={onClose}><X/></button>
  <h2><FileText/> InvoicePass</h2>
  {error&&<div className="platform-alert error" role="alert">{error}</div>}{message&&<div className="platform-alert success" role="status">{message}</div>}
  <div className="invoicepass-top">
   <form onSubmit={create}><strong>Νέο κατάστημα</strong><input aria-label="Όνομα καταστήματος" placeholder="Όνομα, π.χ. Εκάλη" maxLength={120} value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required/><input aria-label="ΑΦΜ" placeholder="ΑΦΜ, 9 ψηφία" inputMode="numeric" pattern="[0-9]{9}" maxLength={9} value={form.taxId} onChange={e=>setForm({...form,taxId:e.target.value.replace(/\D/g,"")})} required/><button disabled={Boolean(busy)}><Plus/> Άνοιγμα</button></form>
   <button type="button" onClick={setup} disabled={Boolean(busy)}><Download/> Κατέβασμα εγκατάστασης</button>
  </div>
  <div className="invoicepass-body">
   <nav aria-label="Καταστήματα InvoicePass">{rows.map(row=><button type="button" key={row.storeId} className={row.storeId===selectedId?"on":""} aria-current={row.storeId===selectedId} onClick={()=>open(row.storeId)}><b>{row.name}</b><small>{row.note}{!row.active&&" · σταματημένο"}</small></button>)}{!rows.length&&busy!=="load"&&<p>Δεν υπάρχουν καταστήματα.</p>}</nav>
   <div className="invoicepass-store">{!selected?<p>Διάλεξε κατάστημα.</p>:<>
    <header><h3>{selected.name}</h3><button type="button" onClick={()=>open(selectedId)} disabled={Boolean(busy)}><RefreshCw/> Ανανέωση</button>{!selected.own&&<button type="button" onClick={toggle} disabled={Boolean(busy)}>{selected.active?"Διακοπή":"Άνοιγμα ξανά"}</button>}</header>
    {!selected.own&&<label className="invoicepass-start">Τιμολόγια από<input key={selectedId+(selected.startDate||"")} type="date" defaultValue={selected.startDate||""} disabled={Boolean(busy)} onBlur={e=>{if((e.target.value||null)!==(selected.startDate||null))saveStart(e.target.value)}}/><small>π.χ. η επόμενη μέρα της απογραφής</small></label>}
    <h4>Υπολογιστές</h4>
    {(view?.devices||[]).map(row=><article key={row.deviceId}><Monitor/><div><b>{row.name}</b><small>{row.paired?`Συνδεμένος · έκδοση ${row.version||"—"} · τελευταία φορά ${stamp(row.lastSeenAt)}`:"Περιμένει τον κωδικό σύνδεσης"}</small></div><button type="button" onClick={()=>removeDevice(row)} disabled={Boolean(busy)}>{row.paired?"Αποσύνδεση":"Ακύρωση κωδικού"}</button></article>)}
    {view&&!view.devices.length&&<p>Κανένας υπολογιστής ακόμα.</p>}
    <div className="invoicepass-row"><input aria-label="Όνομα υπολογιστή" maxLength={64} value={device} onChange={e=>setDevice(e.target.value)}/><button type="button" onClick={addDevice} disabled={Boolean(busy)||!device.trim()||!selected.active}><Plus/> Κωδικός σύνδεσης</button></div>
    {code&&<div className="invoicepass-code"><strong>{code.pairingCode}</strong><button type="button" onClick={copy}><Copy/> Αντιγραφή</button><p>Για μία χρήση, μέχρι {stamp(code.expiresAt)}. Στον υπολογιστή άνοιξε το Kiosk Manager του καταστήματος. Στο InvoicePass διάλεξε πάνω δεξιά «Προσθήκη καταστήματος...» και γράψε τον κωδικό.</p></div>}
    <h4>Διάβασμα ειδών και αγορών</h4>
    <p>Χρειάζεται μία φορά σε κάθε νέο κατάστημα, για να βρίσκει τις κάρτες. {view?.reads?.[0]&&`Τελευταίο: ${stamp(view.reads[0].createdAt)}, ${READ[view.reads[0].status]||view.reads[0].status}.`}</p>
    <button type="button" onClick={askRead} disabled={Boolean(busy)||!selected.active||!view?.devices?.some(row=>row.paired)}>Ζήτησε διάβασμα</button>
    {Boolean(view?.batches?.length)&&<><h4>Τελευταία περάσματα</h4><ul>{view.batches.slice(0,8).map(row=><li key={row.batchId}>{stamp(row.createdAt)} · {row.doneCount??0} από {row.invoiceCount} τιμολόγια · {Number(row.gross).toLocaleString("el-GR",{minimumFractionDigits:2,maximumFractionDigits:2})} € · {BATCH[row.status]||row.status}</li>)}</ul></>}
   </>}</div>
  </div>
 </section></div>;
}
