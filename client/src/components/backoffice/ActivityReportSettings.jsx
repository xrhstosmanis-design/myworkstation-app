import React,{useEffect,useRef,useState} from "react";

const hm=m=>`${Math.floor(m/60)}ω ${String(m%60).padStart(2,"0")}λ`;
const day=d=>d.split("-").reverse().join("/");

// Εβδομαδιαία αναφορά BackOffice (26/12/2026): μόνο ο Ιδιοκτήτης, ανά κατάστημα με «Σύνδεση με Claude».
export default function ActivityReportSettings({api,stores:rows}){
  const stores=(rows||[]).filter(s=>s.active!==false),[storeId,setStoreId]=useState(""),[state,setState]=useState(null),[email,setEmail]=useState("");
  const [informed,setInformed]=useState(false),[busy,setBusy]=useState(false),[note,setNote]=useState(""),[preview,setPreview]=useState(null),current=useRef("");
  current.current=storeId;
  const path=`/api/backoffice-staff/admin/stores/${encodeURIComponent(storeId)}/activity-report`;
  const show=s=>{setState(s);setEmail(s.email||"")};
  useEffect(()=>{setState(null);setPreview(null);setNote("");setInformed(false);if(!storeId)return;let live=true;
    api(path).then(s=>{if(live)show(s)}).catch(e=>{if(live)setNote(e.message)});return()=>{live=false}},[storeId,api]);
  const run=async fn=>{const own=storeId;setBusy(true);setNote("");try{const r=await fn();if(current.current===own)return r}catch(e){if(current.current===own)setNote(e.message||"Δεν ολοκληρώθηκε.")}finally{setBusy(false)}};
  const save=async enabled=>{const s=await run(()=>api(path,{method:"PUT",body:JSON.stringify({enabled,...(email.trim()?{email:email.trim()}:{}),...(enabled?{staffInformed:informed||state.enabled}:{})})}));
    if(s){show(s);setInformed(false);setPreview(null);setNote(enabled?"Αποθηκεύτηκε. Κάθε χρήστης θα δει την ενημέρωση όταν ξανανοίξει το BackOffice.":"Η καταγραφή σταμάτησε.")}};
  const load=async()=>{const p=await run(()=>api(`${path}/preview`));if(p)setPreview(p)};
  if(!stores.length)return null;
  return <details className="claude-connect-info">
    <summary>Εβδομαδιαία αναφορά BackOffice — χρόνος και εργασίες</summary>
    <p>Κάθε Δευτέρα πρωί έρχεται στο email σου PDF: τι έκανε κάθε χρήστης του BackOffice, πόσο χρόνο είχε ενέργειες και πόσο ήταν συνδεδεμένος χωρίς καταγεγραμμένη ενέργεια. Τα στοιχεία τα βλέπεις μόνο εσύ. Η δουλειά στο ταμείο δεν μετράει.</p>
    <label>Κατάστημα<select value={storeId} disabled={busy} onChange={e=>setStoreId(e.target.value)}><option value="">Επίλεξε κατάστημα</option>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    {state&&!state.moduleActive&&<p>Χρειάζεται ενεργό module «Σύνδεση με Claude» σε αυτό το κατάστημα.</p>}
    {state?.moduleActive&&<>
      <p><b>{state.enabled?`Ενεργή από ${new Date(state.enabledAt).toLocaleDateString("el-GR",{timeZone:"Europe/Athens"})}`:"Κλειστή"}</b></p>
      <label>Email ιδιοκτήτη<input type="email" value={email} disabled={busy} onChange={e=>setEmail(e.target.value)}/></label>
      {!state.enabled&&<label><input type="checkbox" checked={informed} disabled={busy} onChange={e=>setInformed(e.target.checked)}/> Θα ενημερώσω τους εργαζόμενους ότι καταγράφεται ο χρόνος τους στο BackOffice. Θα δουν και οι ίδιοι σχετικό μήνυμα πριν αρχίσει η καταγραφή.</label>}
      <div className="staff-actions">
        <button type="button" disabled={busy||!email.trim()||(!state.enabled&&!informed)} onClick={()=>save(true)}>{state.enabled?"Αποθήκευση email":"Ενεργοποίηση"}</button>
        {state.enabled&&<button type="button" disabled={busy} onClick={()=>save(false)}>Απενεργοποίηση</button>}
        {state.enabled&&<button type="button" disabled={busy} onClick={load}>Τελευταίες 7 ημέρες</button>}
      </div>
      {state.enabled&&state.people.some(p=>!p.informed)&&<p>Δεν έχουν δει ακόμη την ενημέρωση, άρα δεν καταγράφονται: {state.people.filter(p=>!p.informed).map(p=>p.name).join(", ")}.</p>}
    </>}
    {note&&<p role="status">{note}</p>}
    {preview&&<div className="activity-preview"><table><caption>{day(preview.from)} – {day(preview.to)}</caption>
      <thead><tr><th>Χρήστης</th><th>Ενεργός χρόνος</th><th>Χωρίς καταγεγραμμένη ενέργεια</th><th>Τι έκανε</th></tr></thead>
      <tbody>{preview.people.map((p,i)=><tr key={i}><td>{p.name}</td><td>{p.informed?hm(p.activeMinutes):"—"}</td><td>{p.informed?hm(p.idleMinutes):"—"}</td><td>{p.work.slice(0,8).map(w=>`${w.label} ${w.count}`).join(" · ")||"—"}</td></tr>)}</tbody></table>
      <p><small>Το κενό δεν σημαίνει ότι κάποιος δεν εργαζόταν: μπορεί να παραλάμβανε εμπόρευμα ή να εξυπηρετούσε πελάτη. Ρώτησε πριν βγάλεις συμπέρασμα.</small></p></div>}
  </details>;
}
