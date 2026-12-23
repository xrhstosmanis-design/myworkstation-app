import React,{useEffect,useRef,useState} from "react";
import "./efood-event-preview.css";

const statuses={READY_FOR_PICKUP:"Έτοιμη για παραλαβή",DELIVERED:"Παραδόθηκε",CANCELLED:"Ακυρώθηκε"};
const attention={CONTENT_CHANGED:"Ήρθε ξανά με διαφορετικά είδη ή ποσό. Κρατήθηκε η πρώτη μορφή.",CANCELLED_AFTER_DELIVERED:"Ακυρώθηκε μετά την παράδοση.",DELIVERED_AFTER_CANCELLED:"Δηλώθηκε παράδοση μετά την ακύρωση."};
const outcomes={ACCEPTED:"Δεκτό",DUPLICATE:"Επανάληψη, αγνοήθηκε",REJECTED:"Απορρίφθηκε"};
const codes={EFOOD_TEST_SECRET_REQUIRED:"έλειπε το Authorization secret",EFOOD_TEST_SECRET_INVALID:"λάθος Authorization secret",EFOOD_FAIL_CLOSED:"ο δέκτης ήταν κλειστός",EFOOD_TEST_WINDOW_CONSUMED:"ο δέκτης ήταν κλειστός",EFOOD_TEST_WINDOW_EXPIRED:"ο δέκτης είχε λήξει",VENDOR_MISMATCH:"άλλο κατάστημα efood",IDEMPOTENCY_HASH_CONFLICT:"ίδια παραγγελία με άλλο περιεχόμενο",LAB_WEBHOOK_IGNORED_UNSUPPORTED:"κατάσταση που δεν χρησιμοποιούμε"};
const when=value=>new Intl.DateTimeFormat("el-GR",{timeZone:"Europe/Athens",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(new Date(value));
const money=value=>value===null||value===undefined?"—":new Intl.NumberFormat("el-GR",{style:"currency",currency:"EUR"}).format(value/100);

export default function EfoodLabReceiver({url,request,webhookTest,onSession}){
  const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
  const open=webhookTest?.accepting===true&&webhookTest?.oneShot===false;
  const run=async task=>{
    setBusy(true);setError("");
    try{await task()}catch(err){if(alive.current)setError(err.message||"Η ενέργεια δεν ολοκληρώθηκε.")}
    finally{if(alive.current)setBusy(false)}
  };
  const load=async()=>{const result=await request(`${url}/lab-orders`);if(alive.current)setData(result)};
  const start=()=>run(async()=>{const result=await request(`${url}/receiver-session`,{method:"POST",body:JSON.stringify({ttlSeconds:86400})});if(alive.current)onSession(result);await load()});
  const stop=()=>run(async()=>{const result=await request(`${url}/webhook-test-window`,{method:"DELETE"});if(alive.current)onSession(result)});
  return <section className="efood-lab-receiver" aria-label="Δέκτης παραγγελιών efood LAB">
    <h3>Δέκτης παραγγελιών efood (LAB)</h3>
    <p>{open?<><b>ΑΝΟΙΧΤΟΣ</b> έως {when(webhookTest.expiresAt)}. Δέχεται πολλές παραγγελίες.</>:<><b>ΚΛΕΙΣΤΟΣ.</b> Ό,τι στείλει η efood απορρίπτεται, αλλά φαίνεται στις κλήσεις παρακάτω.</>}<br/>Οι παραγγελίες μπαίνουν μόνο σε αυτή τη λίστα. Δεν γίνεται πώληση, αλλαγή αποθέματος, πληρωμή ή απόδειξη.</p>
    {open?<button type="button" onClick={stop} disabled={busy}>Κλείσιμο δέκτη</button>:<button type="button" onClick={start} disabled={busy||!webhookTest?.secretConfigured}>Άνοιγμα δέκτη για 24 ώρες</button>}
    <button type="button" onClick={()=>run(load)} disabled={busy}>{busy?"Ανάγνωση…":"Εμφάνιση παραγγελιών"}</button>
    {error&&<p role="alert">{error}</p>}
    {data&&<>
      {!data.orders.length&&<p>Δεν έχει καταχωριστεί παραγγελία από τον δέκτη.</p>}
      {data.orders.map(order=><article key={order.id}><div><strong>{order.displayCode||order.externalOrderId}</strong><b>{statuses[order.status]||order.status}</b></div>
        <p>{when(order.receivedAt)} · {money(order.totalCents)}{order.paymentType?` · ${order.paymentType}`:""}</p>
        {order.attention&&<p role="alert">{attention[order.attention]||order.attention}</p>}
        {order.lines.map(line=><p key={line.line} className={line.productName?"matched":"unmatched"}>{line.quantity} × {line.name||line.externalSku||line.externalProductId}<br/>{line.productName?`Αντιστοίχιση: ${line.productName}`:"Χωρίς αντιστοίχιση"}</p>)}
      </article>)}
      <h3>Τελευταίες κλήσεις της efood</h3>
      {!data.attempts.length&&<p>Δεν έχει φτάσει καμία κλήση.</p>}
      {data.attempts.map(row=><p key={row.id} className={row.outcome==="REJECTED"?"unmatched":"matched"}>{when(row.receivedAt)} · {outcomes[row.outcome]||row.outcome}{codes[row.code]?` — ${codes[row.code]}`:row.outcome==="REJECTED"&&row.code?` — ${row.code}`:""}{row.externalStatus?` · ${row.externalStatus}`:""}</p>)}
    </>}
  </section>;
}
