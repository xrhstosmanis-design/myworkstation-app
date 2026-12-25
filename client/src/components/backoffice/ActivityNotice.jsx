import React,{useEffect,useState} from "react";

// Ενημέρωση εργαζομένου πριν αρχίσει η καταγραφή δραστηριότητας, και σήμα «ανοιχτή σελίδα» ανά 5′.
export default function ActivityNotice({api}){
  const [notice,setNotice]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
  useEffect(()=>{let live=true;setNotice(null);
    Promise.resolve().then(()=>api("/api/backoffice-staff/activity-notice")).then(d=>{if(live)setNotice(d)}).catch(()=>{});
    return()=>{live=false}},[api]);
  useEffect(()=>{
    const beat=()=>{if(document.visibilityState==="visible")Promise.resolve().then(()=>api("/api/backoffice-staff/activity-presence",{method:"POST",body:"{}"})).catch(()=>{})};
    const timer=setInterval(beat,5*60*1000);return()=>clearInterval(timer);
  },[api]);
  const stores=Array.isArray(notice?.stores)?notice.stores:[];
  if(!stores.length)return null;
  const accept=async()=>{setBusy(true);setError("");
    try{await api("/api/backoffice-staff/activity-notice",{method:"POST",body:"{}"});setNotice(null)}
    catch(e){setError(e.message||"Δεν αποθηκεύτηκε. Δοκίμασε ξανά.")}finally{setBusy(false)}};
  return <div className="activity-notice" role="dialog" aria-modal="true" aria-labelledby="activity-notice-title">
    <div>
      <h2 id="activity-notice-title">Ενημέρωση για την καταγραφή εργασίας στο BackOffice</h2>
      <p>Ο ιδιοκτήτης ενεργοποίησε εβδομαδιαία αναφορά για: <b>{stores.map(s=>s.name).join(", ")}</b>.</p>
      <ul>
        <li><b>Τι καταγράφεται:</b> ποια ώρα κάνεις ενέργειες στο BackOffice, πόση ώρα έχεις τη σελίδα ανοιχτή χωρίς ενέργεια και πόσες καταχωρίσεις ή αλλαγές έκανες.</li>
        <li><b>Τι δεν καταγράφεται:</b> η οθόνη σου, τι πληκτρολογείς και τι κάνεις σε άλλες σελίδες ή προγράμματα.</li>
        <li><b>Ποιος τα βλέπει:</b> ο ιδιοκτήτης και, μόνο για τεχνική υποστήριξη, το MyWorkStation. Ο χρόνος ανά ημέρα διαγράφεται από το πρόγραμμα μετά από {notice.retentionDays} ημέρες.</li>
        <li><b>Γιατί:</b> για να οργανώνεται η δουλειά στο BackOffice. Ένα κενό δεν σημαίνει ότι δεν εργαζόσουν.</li>
      </ul>
      <p>Για ερωτήσεις ή για τα δικαιώματά σου στα στοιχεία που σε αφορούν, μίλησε με τον ιδιοκτήτη. Η καταγραφή αρχίζει αφού πατήσεις το κουμπί.</p>
      {error&&<p role="alert">{error}</p>}
      <button type="button" disabled={busy} onClick={accept}>Το διάβασα</button>
    </div>
  </div>;
}
