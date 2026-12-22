import React,{useEffect,useState} from "react";

// Owner/manager: a payment given in cash from the drawer but recorded as bank
// transfer or corporate card is moved to the shift it came from. Same transaction,
// no second payment. A closed shift is offered only to the owner level, and its
// expected cash and close difference are recomputed on the server.
const money=value=>Number(value||0).toLocaleString("el-GR",{style:"currency",currency:"EUR"});
const when=new Intl.DateTimeFormat("el-GR",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Athens",hour12:false});
const at=value=>value?when.format(new Date(value)):"—";
const methods={BANK_TRANSFER:"Τραπεζική μεταφορά",CORPORATE_CARD:"Εταιρική κάρτα"};
const newKey=()=>`pmc-${Date.now()}-${Math.random().toString(36).slice(2,12)}`;
const base=storeId=>`/api/transactions/stores/${encodeURIComponent(storeId)}/payments`;

export default function PaymentMethodCorrectionPanel({api,store,onClose,onChanged}){
  const [items,setItems]=useState(null),[error,setError]=useState(""),[selected,setSelected]=useState(null),[context,setContext]=useState(null);
  const [sessionId,setSessionId]=useState(""),[reason,setReason]=useState(""),[busy,setBusy]=useState(false),[done,setDone]=useState(null),[key,setKey]=useState(newKey);
  const load=async()=>{setError("");try{const data=await api(`${base(store.id)}/method-correction-candidates?days=14`);setItems(data.items||[])}catch(e){setItems([]);setError(e.message)}};
  useEffect(()=>{load()},[store.id]);
  const open=async row=>{
    setSelected(row);setContext(null);setSessionId("");setReason("");setDone(null);setError("");setKey(newKey());
    try{const data=await api(`${base(store.id)}/${encodeURIComponent(row.transactionId)}/method-correction-context`);setContext(data);
      const shifts=data.shifts||[];if(shifts.length===1)setSessionId(shifts[0].sessionId)}
    catch(e){setError(e.message)}
  };
  const shift=(context?.shifts||[]).find(s=>s.sessionId===sessionId);
  const submit=async event=>{
    event.preventDefault();if(!context||!shift||reason.trim().length<5)return;
    const effect=shift.status==="CLOSED"
      ?`Η βάρδια είναι ΚΛΕΙΣΤΗ: τα αναμενόμενα μετρητά της μειώνονται κατά ${money(context.amount)} και η διαφορά κλεισίματος ξαναϋπολογίζεται.`
      :`Αφαιρούνται ${money(context.amount)} από τα μετρητά της ανοιχτής βάρδιας.`;
    if(!window.confirm(`${context.supplierName||"Πληρωμή"} ${context.invoiceDocumentNumber||""} · ${money(context.amount)}\n${methods[context.paymentMethod]||context.paymentMethod} → Μετρητά βάρδιας (${shift.terminalPos} · ${shift.openedByName||""})\n\n${effect}\nΗ ίδια κίνηση, χωρίς δεύτερη πληρωμή. Συνέχεια;`))return;
    setBusy(true);setError("");
    try{
      const result=await api(`${base(store.id)}/${encodeURIComponent(context.transactionId)}/correct-method`,{method:"POST",body:JSON.stringify({paymentMethod:"CASH_SHIFT",sessionId,expectedPaymentMethod:context.paymentMethod,reason:reason.trim(),idempotencyKey:key})});
      setDone(result);setSelected(null);setContext(null);await load();onChanged?.();
    }catch(e){setError(e.message)}finally{setBusy(false)}
  };
  return <div className="pos-sale-actions-overlay" role="dialog" aria-modal="true" aria-label="Διόρθωση τρόπου πληρωμής">
    <section className="pos-sale-actions-modal">
      <header><h3>Διόρθωση τρόπου πληρωμής · {store.name}</h3><button type="button" style={{width:"auto",padding:"8px 14px"}} onClick={onClose}>Κλείσιμο</button></header>
      <p>Για πληρωμή που δόθηκε <strong>μετρητά από το ταμείο</strong> αλλά καταχωρίστηκε ως τραπεζική μεταφορά ή εταιρική κάρτα. Η ίδια κίνηση μεταφέρεται στη βάρδια από την οποία βγήκαν τα μετρητά. Δεν δημιουργείται νέα πληρωμή.</p>
      {error&&<p role="alert">{error}</p>}
      {done&&<p role="status">Έγινε: {money(done.amount)} → μετρητά βάρδιας {done.terminalPos}.{done.closedShift?` Νέα διαφορά κλειστής βάρδιας: ${money(done.closedShift.after.variance)} (πριν ${money(done.closedShift.before.variance)}).`:""}</p>}
      {items===null&&<p role="status">Φόρτωση…</p>}
      {items?.length===0&&<p>Δεν υπάρχουν πληρωμές τραπεζικής/κάρτας των τελευταίων 14 ημερών χωρίς βάρδια.</p>}
      {items?.length>0&&!selected&&<div style={{overflowX:"auto"}}><table style={{width:"100%",textAlign:"left"}}>
        <thead><tr><th scope="col">Ημερομηνία</th><th scope="col">Προμηθευτής / παραστατικό</th><th scope="col">Ποσό</th><th scope="col">Τρόπος</th><th scope="col"></th></tr></thead>
        <tbody>{items.map(row=><tr key={row.transactionId}>
          <td>{at(row.occurredAt)}</td>
          <td>{row.supplierName||(row.type==="OTHER_EXPENSE"?"Λοιπό έξοδο":"Πληρωμή προμηθευτή")}{row.invoiceDocumentNumber&&<small style={{display:"block"}}>{row.invoiceDocumentNumber}</small>}{row.actorName&&<small style={{display:"block"}}>Από: {row.actorName}</small>}</td>
          <td>{money(row.amount)}</td><td>{methods[row.paymentMethod]||row.paymentMethod}</td>
          <td><button type="button" onClick={()=>open(row)}>Δόθηκαν μετρητά</button></td>
        </tr>)}</tbody></table></div>}
      {selected&&<form onSubmit={submit}>
        <p><strong>{selected.supplierName||"Πληρωμή"}</strong> {selected.invoiceDocumentNumber||""} · {money(selected.amount)} · {at(selected.occurredAt)}</p>
        {!context&&!error&&<p role="status">Έλεγχος…</p>}
        {context&&!context.correctable&&<p role="alert">{context.reason}</p>}
        {context?.correctable&&<>
          <label>Βάρδια από την οποία βγήκαν τα μετρητά
            <select value={sessionId} onChange={e=>setSessionId(e.target.value)} required>
              <option value="">Επίλεξε βάρδια</option>
              {context.shifts.map(s=><option key={s.sessionId} value={s.sessionId}>{s.terminalPos} · {s.openedByName||"—"} · {at(s.openedAt)}–{s.closedAt?at(s.closedAt):"ανοιχτή"}{s.status==="CLOSED"?" (κλειστή)":""}</option>)}
            </select>
          </label>
          {shift?.status==="CLOSED"&&<p>Η βάρδια έχει κλείσει: θα ξαναϋπολογιστούν τα αναμενόμενα μετρητά και η διαφορά της. Τα μετρημένα μετρητά δεν αλλάζουν.</p>}
          <label>Αιτιολογία<textarea value={reason} onChange={e=>setReason(e.target.value)} minLength={5} maxLength={500} required placeholder="π.χ. Τα χρήματα δόθηκαν μετρητά από το συρτάρι"/></label>
          <button type="submit" disabled={busy||!shift||reason.trim().length<5}>{busy?"Καταχώριση…":"Διόρθωση σε μετρητά βάρδιας"}</button>
        </>}
        <button type="button" onClick={()=>{setSelected(null);setContext(null);setError("")}}>Πίσω</button>
      </form>}
    </section>
  </div>;
}
