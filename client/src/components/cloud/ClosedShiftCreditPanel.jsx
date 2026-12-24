import React,{useEffect,useState} from "react";

// Owner: the salesman took the invoice minus a credit note, but the shift closed
// before the credit was applied. One offset on the original payment; the counted
// cash stays and the server recomputes the close difference.
const money=value=>Number(value||0).toLocaleString("el-GR",{style:"currency",currency:"EUR"});
const when=new Intl.DateTimeFormat("el-GR",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Athens",hour12:false});
const at=value=>value?when.format(new Date(value)):"—";
const difference=value=>Number(value)<0?`έλλειμμα ${money(-value)}`:Number(value)>0?`πλεόνασμα ${money(value)}`:"χωρίς διαφορά";
const newKey=()=>`csc-${Date.now()}-${Math.random().toString(36).slice(2,12)}`;

export default function ClosedShiftCreditPanel({api,store,onClose,onChanged}){
  const [items,setItems]=useState(null),[error,setError]=useState(""),[selected,setSelected]=useState(null),[reason,setReason]=useState("");
  const [busy,setBusy]=useState(false),[done,setDone]=useState(null),[key,setKey]=useState(newKey);
  const path=`/api/transactions/stores/${encodeURIComponent(store.id)}/closed-shift-credits`;
  const load=async()=>{try{const data=await api(`${path}?days=31`);setItems(data.items||[])}catch(e){setItems([]);setError(e.message)}};
  useEffect(()=>{load()},[store.id]);
  const open=row=>{setSelected(row);setReason("");setError("");setDone(null);setKey(newKey())};
  const submit=async event=>{
    event.preventDefault();if(busy||reason.trim().length<5)return;
    setBusy(true);setError("");
    try{
      const result=await api(path,{method:"POST",body:JSON.stringify({supplierId:selected.supplierId,creditDocumentId:selected.creditDocumentId,invoicePaymentId:selected.invoicePaymentId,sessionId:selected.shift.sessionId,
        expectedCreditAmount:selected.creditAmount,expectedCreditUpdatedAt:selected.creditUpdatedAt,expectedCreditVersion:selected.creditVersion,expectedPaymentAmount:selected.paymentAmount,expectedAppliedAmount:selected.appliedAmount,
        expectedVariance:selected.shift.varianceBefore,reason:reason.trim(),idempotencyKey:key})});
      setDone(result);setSelected(null);await load();onChanged?.();
    }catch(e){setError(e.message)}finally{setBusy(false)}
  };
  return <div className="pos-sale-actions-overlay" role="dialog" aria-modal="true" aria-label="Πιστωτικό σε κλειστή βάρδια">
    <section className="pos-sale-actions-modal">
      <header><h3>Πιστωτικό σε κλειστή βάρδια · {store.name}</h3><button type="button" style={{width:"auto",padding:"8px 14px"}} onClick={onClose}>Κλείσιμο</button></header>
      <p>Όταν ο πωλητής πήρε <strong>λιγότερα μετρητά λόγω πιστωτικού</strong>, αλλά το πιστωτικό δεν πέρασε πριν κλείσει η βάρδια.</p>
      {error&&<p role="alert">{error}</p>}
      {done&&<p role="status">Έγινε. Μετρητά στον πωλητή: {money(done.netCashAmount)}. Βάρδια: {difference(done.closedShift?.after?.variance)}.</p>}
      {items===null&&<p role="status">Φόρτωση…</p>}
      {items?.length===0&&!error&&<p>Δεν υπάρχει ανοιχτό πιστωτικό που να ταιριάζει με πληρωμή κλειστής βάρδιας των τελευταίων 31 ημερών.</p>}
      {items?.length>0&&!selected&&<div style={{overflowX:"auto"}}><table style={{width:"100%",textAlign:"left"}}>
        <thead><tr><th scope="col">Πιστωτικό</th><th scope="col">Πληρωμή</th><th scope="col">Βάρδια</th><th scope="col"></th></tr></thead>
        <tbody>{items.map(row=><tr key={`${row.creditDocumentId}:${row.invoicePaymentId}`}>
          <td>{row.supplierName}<small style={{display:"block"}}>{row.creditNumber} · {money(row.creditAmount)}</small></td>
          <td>{money(row.paymentAmount)}<small style={{display:"block"}}>{row.invoiceNumber} · {at(row.occurredAt)}</small></td>
          <td>{row.shift.openedByName||"—"}<small style={{display:"block"}}>{difference(row.shift.varianceBefore)}</small></td>
          <td><button type="button" onClick={()=>open(row)}>Επιλογή</button></td>
        </tr>)}</tbody></table></div>}
      {selected&&<form onSubmit={submit}>
        <p><strong>{selected.supplierName}</strong> · τιμολόγιο {selected.invoiceNumber} · πιστωτικό {selected.creditNumber}</p>
        <p>Πληρωμή {money(selected.paymentAmount-selected.appliedAmount)} − πιστωτικό {money(selected.creditAmount)} = <strong>πήρε ο πωλητής {money(selected.netCash)}</strong></p>
        <p>Βάρδια {selected.shift.openedByName||""}: {difference(selected.shift.varianceBefore)} → <strong>{difference(selected.shift.varianceAfter)}</strong>. Τα μετρημένα μετρητά δεν αλλάζουν.</p>
        {selected.warning&&<p role="alert">{selected.warning}</p>}
        <label>Αιτιολογία<textarea value={reason} onChange={e=>setReason(e.target.value)} minLength={5} maxLength={500} required placeholder="π.χ. Ο πωλητής αφαίρεσε το πιστωτικό"/></label>
        <button type="submit" disabled={busy||reason.trim().length<5}>{busy?"Καταχώριση…":`Ναι, πήρε ${money(selected.netCash)}`}</button>
        <button type="button" disabled={busy} onClick={()=>{setSelected(null);setError("")}}>Πίσω</button>
      </form>}
    </section>
  </div>;
}
