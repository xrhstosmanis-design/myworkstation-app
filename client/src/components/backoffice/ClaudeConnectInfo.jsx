import React,{useState} from "react";

// Οδηγίες σύνδεσης με Claude για τους συνεργάτες (αίτημα ιδιοκτήτη 21/12/2026).
// Κάθε χρήστης συνδέεται με τον ΔΙΚΟ του λογαριασμό MyWorkStation· το Claude κάνει μόνο ό,τι
// επιτρέπουν τα δικαιώματά του. Ο ιδιοκτήτης δίνει «Χρήση του Claude» ανά χρήστη και κατάστημα.
export default function ClaudeConnectInfo(){
  const [open,setOpen]=useState(false),[copied,setCopied]=useState(false);
  const origin=typeof window!=="undefined"&&window.location?window.location.origin:"";
  const url=`${origin}/claude-workstation/mcp`;
  const copy=async()=>{try{await navigator.clipboard.writeText(url);setCopied(true);setTimeout(()=>setCopied(false),2000)}catch{}};
  return <details className="claude-connect-info" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Σύνδεση συνεργατών με Claude — οδηγίες</summary>
    <p>Το Claude λειτουργεί μόνο σε καταστήματα με ενεργό module «Σύνδεση με Claude». Για κάθε συνεργάτη, ενεργοποίησε παρακάτω
      το «Χρήση του Claude σε αυτό το κατάστημα». Ο συνεργάτης συνδέεται με τον <b>δικό του</b> λογαριασμό MyWorkStation και το Claude
      κάνει μόνο ό,τι επιτρέπουν τα δικαιώματά του· κάθε αλλαγή θέλει δική του επιβεβαίωση και καταγράφεται.</p>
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
