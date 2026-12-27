import React,{useEffect,useRef,useState} from "react";

// Owner only: the same supplier paper was recorded twice, the second time as an
// advance without an invoice, and that shift has closed. The server voids the second
// record and recomputes the shift; the counted cash never changes.
const money=value=>Number(value||0).toLocaleString("el-GR",{style:"currency",currency:"EUR"});
const when=new Intl.DateTimeFormat("el-GR",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Athens",hour12:false});
const at=value=>value?when.format(new Date(value)):"—";
const newKey=()=>`dup-${Date.now()}-${Math.random().toString(36).slice(2,12)}`;
const base=storeId=>`/api/transactions/stores/${encodeURIComponent(storeId)}/payments`;

export default function DuplicatePaymentPanel({api,store,onClose,onChanged}){
  const [items,setItems]=useState(null),[error,setError]=useState(""),[selected,setSelected]=useState(null),[reason,setReason]=useState(""),[busy,setBusy]=useState(false),[done,setDone]=useState(null);
  const key=useRef(newKey());
  const load=async()=>{try{const data=await api(`${base(store.id)}/duplicate-candidates`);setItems(data.items||[])}catch(e){setItems([]);setError(e.message)}};
  useEffect(()=>{load()},[store.id]);
  const open=row=>{setSelected(row);setReason("");setError("");setDone(null);key.current=newKey()};
  const submit=async event=>{
    event.preventDefault();if(busy||!selected||reason.trim().length<5)return;
    if(!window.confirm(`Ακύρωση της δεύτερης εγγραφής ${money(selected.amount)} (${selected.supplierName||"—"}, ${at(selected.occurredAt)}).\nΗ πληρωμή του ${selected.original.invoiceNumber} (${at(selected.original.occurredAt)}) μένει.\nΔιαφορά βάρδιας: ${money(selected.shift.varianceBefore)} → ${money(selected.shift.varianceAfter)}.\n\nΣυνέχεια;`))return;
    setBusy(true);setError("");
    try{
      const result=await api(`${base(store.id)}/${encodeURIComponent(selected.transactionId)}/cancel-duplicate`,{method:"POST",body:JSON.stringify({originalTransactionId:selected.original.transactionId,expectedAmount:selected.amount,expectedVariance:selected.shift.varianceBefore,reason:reason.trim(),idempotencyKey:key.current})});
      setDone(result);setSelected(null);await load();onChanged?.();
    }catch(e){setError(e.message)}finally{setBusy(false)}
  };
  return <div className="pos-sale-actions-overlay" role="dialog" aria-modal="true" aria-label="Διπλή πληρωμή σε κλειστή βάρδια">
    <section className="pos-sale-actions-modal">
      <header><h3>Διπλή πληρωμή σε κλειστή βάρδια · {store.name}</h3><button type="button" style={{width:"auto",padding:"8px 14px"}} onClick={onClose}>Κλείσιμο</button></header>
      <p>Για παραστατικό που πληρώθηκε <strong>μία φορά</strong> αλλά γράφτηκε δεύτερη φορά ως έναντι. Ακυρώνεται η δεύτερη εγγραφή και ξαναϋπολογίζεται η διαφορά της βάρδιας. Τα μετρημένα μετρητά δεν αλλάζουν.</p>
      {error&&<p role="alert">{error}</p>}
      {done&&<p role="status">Ακυρώθηκε η δεύτερη εγγραφή {money(done.amount)} του {done.invoiceNumber}. Νέα διαφορά βάρδιας: {money(done.closedShift.after.variance)} (πριν {money(done.closedShift.before.variance)}).</p>}
      {items===null&&<p role="status">Φόρτωση…</p>}
      {items?.length===0&&!error&&<p>Δεν βρέθηκε διπλή πληρωμή των τελευταίων 62 ημερών.</p>}
      {items?.length>0&&!selected&&<div style={{overflowX:"auto"}}><table style={{width:"100%",textAlign:"left"}}>
        <thead><tr><th scope="col">Προμηθευτής</th><th scope="col">Ποσό</th><th scope="col">Πληρώθηκε</th><th scope="col">Γράφτηκε ξανά</th><th scope="col"></th></tr></thead>
        <tbody>{items.map(row=><tr key={`${row.transactionId}:${row.original.transactionId}`}>
          <td>{row.supplierName||"—"}</td><td>{money(row.amount)}</td>
          <td>{row.original.invoiceNumber}<small style={{display:"block"}}>{at(row.original.occurredAt)} · {row.original.actorName||"—"}</small></td>
          <td>Έναντι<small style={{display:"block"}}>{at(row.occurredAt)} · {row.actorName||"—"}</small></td>
          <td><button type="button" onClick={()=>open(row)}>Έλεγχος</button></td>
        </tr>)}</tbody></table></div>}
      {selected&&<form onSubmit={submit}>
        <p><strong>{selected.supplierName||"Πληρωμή"}</strong> · {money(selected.amount)}<br/>Μένει: {selected.original.invoiceNumber}, {at(selected.original.occurredAt)}, {selected.original.actorName||"—"}<br/>Ακυρώνεται: έναντι, {at(selected.occurredAt)}, {selected.actorName||"—"}</p>
        <p>Διαφορά βάρδιας {selected.shift.openedByName||selected.shift.terminalPos}: {money(selected.shift.varianceBefore)} → <strong>{money(selected.shift.varianceAfter)}</strong></p>
        {selected.warning&&<p role="alert">{selected.warning}</p>}
        <label>Αιτιολογία<textarea value={reason} onChange={e=>setReason(e.target.value)} minLength={5} maxLength={500} required placeholder="π.χ. Ίδιο τιμολόγιο, τα χρήματα δόθηκαν μία φορά"/></label>
        <button type="submit" disabled={busy||reason.trim().length<5}>{busy?"Ακύρωση…":"Ακύρωση δεύτερης εγγραφής"}</button>
        <button type="button" disabled={busy} onClick={()=>{setSelected(null);setError("")}}>Πίσω</button>
      </form>}
    </section>
  </div>;
}
