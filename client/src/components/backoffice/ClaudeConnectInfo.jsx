import React,{useEffect,useRef,useState} from "react";

// Οδηγίες σύνδεσης με Claude για τους συνεργάτες (αίτημα ιδιοκτήτη 21/12/2026).
// Κάθε χρήστης συνδέεται με τον ΔΙΚΟ του λογαριασμό MyWorkStation· το Claude κάνει μόνο ό,τι
// επιτρέπουν τα δικαιώματά του. Ο ιδιοκτήτης δίνει «Χρήση του Claude» ανά χρήστη και κατάστημα.
// Μαζικά: «όλοι οι συνεργάτες αυτού του καταστήματος» (μόνο το δικαίωμα claude.use· τα άλλα μένουν ίδια).
function StoreBulkAccess({api,data,reload}){
  const stores=data?.stores||[],[storeId,setStoreId]=useState(""),[busy,setBusy]=useState(false),[note,setNote]=useState("");
  const accounts=(data?.accounts||[]).filter(a=>a.active!==false);
  const withStore=accounts.filter(a=>(a.grants||[]).some(g=>g.storeId===storeId));
  const withClaude=withStore.filter(a=>(a.grants||[]).some(g=>g.storeId===storeId&&(g.capabilities||[]).includes("claude.use")));
  const run=async enabled=>{
    const store=stores.find(s=>s.id===storeId);if(!store||busy)return;
    if(!window.confirm(`${enabled?"Δίνεις":"Αφαιρείς"} το «Χρήση του Claude» ${enabled?"σε":"από"} όλους τους συνεργάτες του καταστήματος «${store.name}» (${withStore.length}). Τα υπόλοιπα δικαιώματά τους δεν αλλάζουν. Συνέχεια;`))return;
    setBusy(true);setNote("");
    try{const r=await api(`/api/backoffice-staff/admin/stores/${encodeURIComponent(storeId)}/claude-access`,{method:"PUT",body:JSON.stringify({enabled})});
      setNote(`Ολοκληρώθηκε: άλλαξαν ${r.changed}, ήταν ήδη έτσι ${r.unchanged}.`);await reload?.();}
    catch(e){setNote(e.message||"Δεν ολοκληρώθηκε.")}finally{setBusy(false)}
  };
  if(!api||!stores.length)return null;
  return <div className="claude-connect-bulk">
    <label>Κατάστημα<select value={storeId} onChange={e=>{setStoreId(e.target.value);setNote("")}}><option value="">Επίλεξε κατάστημα</option>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    {storeId&&<><span>{withClaude.length} από {withStore.length} συνεργάτες έχουν το Claude εδώ.</span>
      <button type="button" disabled={busy||!withStore.length||withClaude.length===withStore.length} onClick={()=>run(true)}>Δώσε σε όλους</button>
      <button type="button" disabled={busy||!withClaude.length} onClick={()=>run(false)}>Αφαίρεσε από όλους</button></>}
    {note&&<small>{note}</small>}
  </div>;
}

// Βρίσκεται στο «Προσωπικό & Πρόγραμμα» και φορτώνει τους συνεργάτες μόνο όταν ανοίξει (26/12/2026).
export default function ClaudeConnectInfo({api}){
  const [open,setOpen]=useState(false),[copied,setCopied]=useState(false),[data,setData]=useState(null),[error,setError]=useState("");
  const live=useRef(true);useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
  const reload=async()=>{
    try{const next=await api("/api/backoffice-staff/admin");if(live.current){setData(next);setError("")}}
    catch(e){if(live.current)setError(e.message||"Δεν φορτώθηκαν οι συνεργάτες.")}
  };
  useEffect(()=>{if(open&&!data)reload()},[open]);
  const origin=typeof window!=="undefined"&&window.location?window.location.origin:"";
  const url=`${origin}/claude-workstation/mcp`;
  const copy=async()=>{try{await navigator.clipboard.writeText(url);setCopied(true);setTimeout(()=>setCopied(false),2000)}catch{}};
  return <details className="claude-connect-info" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Σύνδεση συνεργατών με Claude — οδηγίες</summary>
    <p>Το Claude λειτουργεί μόνο σε καταστήματα με ενεργό module «Σύνδεση με Claude». Διάλεξε κατάστημα και δώσε το
      «Χρήση του Claude» σε όλους μαζί, ή σε έναν μόνο από την κάρτα του εργαζομένου → «Δικαιώματα» → «Backoffice». Ο συνεργάτης συνδέεται με τον <b>δικό του</b> λογαριασμό MyWorkStation και το Claude
      κάνει μόνο ό,τι επιτρέπουν τα δικαιώματά του· κάθε αλλαγή θέλει δική του επιβεβαίωση και καταγράφεται.</p>
    {error?<p role="alert">{error} <button type="button" onClick={reload}>Δοκίμασε ξανά</button></p>:!data&&<p role="status">Φόρτωση συνεργατών…</p>}
    <StoreBulkAccess api={api} data={data} reload={reload}/>
    <p className="claude-connect-url"><span>Διεύθυνση σύνδεσης:</span> <code>{url}</code> <button type="button" onClick={copy}>{copied?"Αντιγράφηκε":"Αντιγραφή"}</button></p>
    <ol>
      <li><b>Claude Team / Enterprise:</b> ο κάτοχος του οργανισμού στο Claude πηγαίνει Ρυθμίσεις οργανισμού → Connectors → Add → Custom,
        δίνει όνομα «MyWorkStation» και την παραπάνω διεύθυνση. Μετά κάθε μέλος πηγαίνει Customize → Connectors, βρίσκει το MyWorkStation και πατά «Connect».</li>
      <li><b>Claude Pro / Max (ατομικά):</b> ο χρήστης πηγαίνει Customize → Connectors → «+» → Add custom connector και βάζει την παραπάνω διεύθυνση.</li>
      <li>Στη σύνδεση ανοίγει η σελίδα του MyWorkStation: ο χρήστης μπαίνει με το δικό του όνομα χρήστη και κωδικό (όχι με του ιδιοκτήτη).</li>
    </ol>
    <p><small>Μην μοιράζεστε τον λογαριασμό του ιδιοκτήτη: όποιος τον χρησιμοποιεί αποκτά όλα τα δικαιώματα και το ιστορικό δεν δείχνει ποιος έκανε τι.</small></p>
  </details>;
}
