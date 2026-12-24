import React,{useEffect,useRef,useState} from 'react';
import {greeceDateTimeToIso} from '../../../../shared/greece-time.mjs';
import './ticket-ledger.css';

const euro=n=>Number(n).toLocaleString('el-GR',{style:'currency',currency:'EUR'});
const fmt=d=>new Date(d).toLocaleString('el-GR',{timeZone:'Europe/Athens',hour12:false});
const localNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Athens',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date()).replace(' ','T');
const labels={OPEN:'Αρχική απογραφή',TOP_UP:'Φόρτιση',PRINT:'Εκτύπωση',ADJUST:'Διόρθωση ποσού',REVERSE:'Αντιλογισμός'};

export default function TicketLedgerPanel({api,storeId,storeName}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const [kind,setKind]=useState('TOP_UP'),[options,setOptions]=useState([]),[payments,setPayments]=useState([]),[q,setQ]=useState('εισι');
 const [rows,setRows]=useState([{productId:'',faceValue:''}]),[form,setForm]=useState({when:localNow(),note:'',machineBalance:'',transactionId:'',creditedAmount:'',reference:'',machineDelta:'0',eventId:''});
 const [pending,setPending]=useState(null),[attempted,setAttempted]=useState(false),[success,setSuccess]=useState('');
 const epoch=useRef(0),retry=useRef(null),storageKey=useRef(null),identity=useRef({api,storeId});
 // Changing store/API invalidates even a response delivered before effect cleanup.
 identity.current={api,storeId};
 const base=`/api/ticket-ledger/stores/${encodeURIComponent(storeId)}`;
 useEffect(()=>{
  const version=++epoch.current;let active=true;
  setData(null);setStale(false);setError('');setOptions([]);setPayments([]);setPending(null);retry.current=null;
  setRows([{productId:'',faceValue:''}]);setForm({when:localNow(),note:'',machineBalance:'',transactionId:'',creditedAmount:'',reference:'',machineDelta:'0',eventId:''});
  setBusy(true);
  api(base).then(result=>{
   if(!active||version!==epoch.current||identity.current.api!==api||identity.current.storeId!==storeId)return;
   if(result.storeId!==storeId||!result.snapshot||!result.lifecycleGeneration)throw Error('Δεν επιβεβαιώθηκε το επιλεγμένο κατάστημα.');
   if(result.snapshot.initialized&&!Number.isFinite(result.snapshot.salesBalance))throw Error('Το υπόλοιπο POS δεν είναι ακόμη διαθέσιμο. Πάτησε Ανανέωση.');
   setData(result);setKind(result.snapshot.initialized?'TOP_UP':'OPEN');
   storageKey.current=`mws-ticket-pending:${result.companyId}:${storeId}:${result.actorId}:${result.lifecycleGeneration}`;
   try{const saved=JSON.parse(sessionStorage.getItem(storageKey.current)||'null');if(saved?.payload?.idempotencyKey&&saved.payload.lifecycleGeneration===result.lifecycleGeneration){retry.current=saved.payload;setPending(saved.payload);setAttempted(Boolean(saved.attempted))}}catch{}
  }).catch(e=>{if(active&&version===epoch.current)setError(e.message||'Δεν φορτώθηκε η καρτέλα.');}).finally(()=>{if(active&&version===epoch.current)setBusy(false)});
  return ()=>{active=false;epoch.current++};
 },[api,base,storeId,revision]);
 const live=data?.storeId===storeId?data:null,snapshot=live?.snapshot;
 // Re-read only while visible. Never reset a draft or overwrite a pending write.
 const [stale,setStale]=useState(false);
 useEffect(()=>{
  if(!snapshot?.initialized||busy||pending)return;
  let active=true,inFlight=false;
  async function refresh(){
   if(inFlight||document.visibilityState==='hidden')return;
   inFlight=true;
   try{
    const next=await api(base);
    if(!active||identity.current.storeId!==storeId||identity.current.api!==api)return;
    if(next.storeId!==storeId||next.companyId!==live.companyId||next.actorId!==live.actorId||
       next.lifecycleGeneration!==live.lifecycleGeneration||!next.snapshot?.initialized||!Number.isFinite(next.snapshot.salesBalance)){
     setRevision(n=>n+1);return;
    }
    setData(next);setStale(false);
   }catch{if(active)setStale(true)}
   finally{inFlight=false}
  }
  const timer=window.setInterval(refresh,60000);
  document.addEventListener('visibilitychange',refresh);
  return ()=>{active=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh)};
 },[api,base,storeId,busy,pending,live]);
 const set=(name,value)=>{if(!pending)setForm(old=>({...old,[name]:value}))};
 async function lookup(type){
  const version=epoch.current;setError('');
  try{
   const result=await api(`${base}/${type}${type==='products'?`?q=${encodeURIComponent(q)}`:''}`);
   if(version!==epoch.current||identity.current.storeId!==storeId||identity.current.api!==api)return;
   if(result.storeId!==storeId)throw Error('Δεν επιβεβαιώθηκε το κατάστημα.');
   if(type==='products')setOptions(old=>[...new Map([...old,...result.products].map(p=>[p.id,p])).values()]);else setPayments(result.payments);
  }catch(e){if(version===epoch.current)setError(e.message)}
 }
 function preview(e){
  e.preventDefault();setError('');setSuccess('');
  try{
   const when=greeceDateTimeToIso(form.when),dated={occurredAt:when,note:form.note.trim()};let operation;
   if(kind==='OPEN')operation={kind,baseline:when,machineBalance:Number(form.machineBalance),products:rows.map(r=>({productId:r.productId,faceValue:Number(r.faceValue),quantity:0})),note:dated.note};
   if(kind==='TOP_UP')operation={kind,transactionId:form.transactionId,creditedAmount:Number(form.creditedAmount),reference:form.reference.trim(),...dated};
   if(kind==='ADJUST')operation={kind,quantityDelta:0,machineDelta:Number(form.machineDelta),...dated};
   if(kind==='REVERSE')operation={kind,eventId:form.eventId,...dated};
   if(!when||dated.note.length<3)throw Error('Συμπλήρωσε ημερομηνία και αιτιολογία.');
   const payload={idempotencyKey:crypto.randomUUID(),lifecycleGeneration:live.lifecycleGeneration,operation};
   retry.current=payload;setPending(payload);setAttempted(false);
   sessionStorage.setItem(storageKey.current,JSON.stringify({payload,attempted:false}));
  }catch(e){setError(e.message)}
 }
 async function submit(){
  const payload=retry.current,version=epoch.current;if(!payload||!live)return;
  setBusy(true);setError('');setAttempted(true);
  try{
   sessionStorage.setItem(storageKey.current,JSON.stringify({payload,attempted:true}));
   const result=await api(`${base}/events`,{method:'POST',body:JSON.stringify(payload)});
   if(version!==epoch.current||identity.current.storeId!==storeId||identity.current.api!==api)return;
   if(result.storeId!==storeId||!result.id)throw Error('Δεν επιβεβαιώθηκε η αποθήκευση.');
   sessionStorage.removeItem(storageKey.current);retry.current=null;setPending(null);setSuccess('Η κίνηση καταχωρίστηκε. Δεν έγινε νέα πληρωμή ή κίνηση γενικής αποθήκης.');setRevision(n=>n+1);
  }catch(e){if(version===epoch.current){
   const rejected=e.status>=400&&e.status<500&&![408,429].includes(e.status);
   if(rejected){setAttempted(false);try{sessionStorage.setItem(storageKey.current,JSON.stringify({payload,attempted:false}))}catch{}}
   setError(`${e.message||'Αβέβαιο αποτέλεσμα.'} ${rejected?'Η καταχώριση απορρίφθηκε. Μπορείς να διορθώσεις τη φόρμα.':'Η επανάληψη χρησιμοποιεί την ίδια υποβολή.'}`);
  }}
  finally{if(version===epoch.current)setBusy(false)}
 }
 const field=(name,label,{type='number',step='0.01',min,...rest}={})=><label>{label}<input required name={name} type={type} step={step} min={min} {...rest} value={form[name]} onChange={e=>set(name,e.target.value)}/></label>;
 const reversable=snapshot?.events?.filter(e=>!['OPEN','REVERSE'].includes(e.kind)&&!snapshot.events.some(r=>r.reversesEventId===e.id))||[];
 const selectedPayment=payments.find(p=>p.id===pending?.operation.transactionId);
 return <section className="ticket-ledger" aria-label="Παρακολούθηση εισιτηρίων">
  <header><div><h2>Εισιτήρια · {storeName||live?.store?.name}</h2><p>Το υπόλοιπο μειώνεται αυτόματα με την τελική αξία κάθε πώλησης εισιτηρίων στο POS.</p></div><button type="button" disabled={busy||Boolean(pending)} onClick={()=>setRevision(n=>n+1)}>Ανανέωση</button></header>
  {error&&<p role="alert" className="ticket-error">{error}</p>}{success&&<p role="status">{success}</p>}{busy&&<p role="status">Φόρτωση…</p>}
  {snapshot&&!snapshot.initialized&&<p>Δεν έχει οριστεί αρχικό υπόλοιπο. Βάλε το συνολικό ποσό μαζί με την αξία τυχόν αδιάθετων εισιτηρίων και επίλεξε τους κωδικούς του POS.</p>}
  {snapshot?.initialized&&<>
   <p>Αρχική απογραφή: {fmt(snapshot.baseline)}. Οι παλαιότερες πωλήσεις δεν αφαιρούνται ξανά από την απογραφή.</p>
   {stale&&<p role="alert" className="ticket-warning">Η ενημέρωση απέτυχε. Εμφανίζονται οι τελευταίες διαθέσιμες τιμές.</p>}
   <div className="ticket-cards">
    <article><small>Υπόλοιπο εισιτηρίων</small><strong>{euro(snapshot.salesBalance)}</strong></article>
    <article><small>Αρχική αξία</small><strong>{euro(snapshot.openingValue)}</strong></article>
    <article><small>Φορτίσεις και διορθώσεις</small><strong>{euro(snapshot.funding)}</strong></article>
    <article><small>Πωλήσεις POS μείον επιστροφές</small><strong>{euro(snapshot.receipts)}</strong></article>
   </div>
   <p>Οι επιστροφές προστίθενται στο υπόλοιπο. Οι εκτυπώσεις δεν αφαιρούνται ξανά. Αυτόματη ενημέρωση κάθε λεπτό.</p>
   {(snapshot.salesWarnings||[]).map(w=><p role="status" className="ticket-warning" key={w}>{w}</p>)}
   {snapshot.products.some(p=>p.relatedFare)&&<p>Συνυπολογίζονται όλα τα εισιτήρια και οι κάρτες της ίδιας υποκατηγορίας, ολόκληρα και μειωμένα.</p>}
   <div className="ticket-scroll"><table><thead><tr><th>Είδος</th><th>Πωλημένα</th><th>Επιστροφές (τεμ.)</th><th>Καθαρές πωλήσεις</th></tr></thead>
    <tbody>{snapshot.products.map(p=><tr key={p.productId}><td>{p.name}</td><td>{p.soldQuantity}</td><td>{p.refundQuantity}</td><td>{euro(p.receipts)}</td></tr>)}</tbody></table></div>
  </>}
  {live?.canManage&&<form onSubmit={preview}>
   <fieldset disabled={busy||Boolean(pending)}><legend>Νέα κίνηση</legend>
    {snapshot?.initialized&&<label>Ενέργεια<select value={kind} onChange={e=>setKind(e.target.value)}>{Object.entries(labels).filter(([k])=>k!=='OPEN'&&k!=='PRINT').map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>}
    {field('when',kind==='OPEN'?'Χρόνος αρχικής απογραφής (Ελλάδα)':'Ημερομηνία και ώρα (Ελλάδα)',{type:'datetime-local',step:'1'})}
    {kind==='OPEN'&&<>
     {field('machineBalance','Αρχικό συνολικό υπόλοιπο (€)',{min:0})}
     <label>Αναζήτηση υπάρχοντος είδους<input aria-label="Αναζήτηση υπάρχοντος είδους" value={q} onChange={e=>setQ(e.target.value)}/></label><button type="button" onClick={()=>lookup('products')}>Αναζήτηση ειδών</button>
     {rows.map((row,index)=><div className="ticket-opening-row" key={index}><label>Είδος<select required value={row.productId} onChange={e=>setRows(old=>old.map((r,i)=>i===index?{...r,productId:e.target.value,faceValue:options.find(o=>o.id===e.target.value)?.price||''}:r))}><option value="">Επίλεξε είδος</option>{options.map(p=><option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label><label>Τιμή αναφοράς (€)<input required type="number" min="0.01" step="0.01" value={row.faceValue} onChange={e=>setRows(old=>old.map((r,i)=>i===index?{...r,faceValue:e.target.value}:r))}/></label>{rows.length>1&&<button type="button" onClick={()=>setRows(old=>old.filter((_,i)=>i!==index))}>Αφαίρεση γραμμής</button>}</div>)}
     <button type="button" onClick={()=>setRows(old=>[...old,{productId:'',faceValue:''}])}>Προσθήκη είδους</button>
    </>}
    {kind==='TOP_UP'&&<><p>Καταχώρισε και επιβεβαίωσε την πληρωμή από «Πληρωμή προμηθευτή». Εδώ συνδέεται η ίδια πληρωμή με την πραγματική πίστωση. Η σύνδεση δεν αφαιρεί ξανά χρήματα από το ταμείο.</p><button type="button" onClick={()=>lookup('payments')}>Εμφάνιση διαθέσιμων πληρωμών</button><label>Ήδη καταχωρισμένη πληρωμή<select required value={form.transactionId} onChange={e=>set('transactionId',e.target.value)}><option value="">Επίλεξε πληρωμή</option>{payments.map(p=><option key={p.id} value={p.id}>{fmt(p.occurredAt)} · {p.supplierName} · {euro(p.amount)} · {p.subtractFromShift?'Μετρητά βάρδιας':'Εξωτερική πληρωμή'} · {p.id}</option>)}</select></label>{field('creditedAmount','Πραγματική πίστωση μηχανήματος (€)',{min:'0.01'})}{field('reference','Αναφορά αποδεικτικού φόρτισης',{type:'text',maxLength:200})}</>}
    {kind==='ADJUST'&&field('machineDelta','Διόρθωση υπολοίπου (+ / − €)')}
    {kind==='REVERSE'&&<><label>Κίνηση προς αντιλογισμό<select required value={form.eventId} onChange={e=>set('eventId',e.target.value)}><option value="">Επίλεξε εγγραφή</option>{reversable.map(e=><option key={e.id} value={e.id}>{fmt(e.occurredAt)} · {labels[e.kind]} · {e.operation.note} · {e.id}</option>)}</select></label><p>Οι παλιές εκτυπώσεις δεν επηρεάζουν το χρηματικό υπόλοιπο. Δεν αντιλογίζεται η πληρωμή.</p></>}
    {field('note','Αιτιολογία / παρατήρηση',{type:'text',minLength:3,maxLength:500})}<button type="submit">Προεπισκόπηση καταχώρισης</button>
   </fieldset>
  </form>}
  {pending&&<aside className="ticket-confirm" aria-label="Επιβεβαίωση κίνησης"><h3>{labels[pending.operation.kind]}</h3><p>{fmt(pending.operation.occurredAt||pending.operation.baseline)} · {pending.operation.note}</p>
   {pending.operation.kind==='OPEN'&&<><p>Αρχικό υπόλοιπο: {euro(pending.operation.machineBalance)}</p>{pending.operation.products.map(p=><p key={p.productId}>{options.find(o=>o.id===p.productId)?.name||p.productId}: {p.quantity>0? p.quantity+" τεμ. × ":""}{euro(p.faceValue)}</p>)}</>}
   {pending.operation.kind==='TOP_UP'&&<p>Πληρωμή: {selectedPayment?euro(selectedPayment.amount):pending.operation.transactionId} · πίστωση: {euro(pending.operation.creditedAmount)} · αποδεικτικό: {pending.operation.reference}</p>}
   {pending.operation.kind==='PRINT'&&<p>{snapshot.products.find(p=>p.productId===pending.operation.productId)?.name}: +{pending.operation.quantity} τεμ. · χρέωση μηχανήματος {euro(pending.operation.machineCharge)}</p>}
   {pending.operation.kind==='ADJUST'&&<p>Διόρθωση: {euro(pending.operation.machineDelta)} {pending.operation.quantityDelta!==0&&' · '+pending.operation.quantityDelta+' τεμ.'}</p>}
   {pending.operation.kind==='REVERSE'&&<p>Αντιλογισμός εγγραφής {pending.operation.eventId}</p>}
   <button type="button" disabled={busy} onClick={submit}>Επιβεβαίωση και καταχώριση</button>{!attempted&&<button type="button" disabled={busy} onClick={()=>{sessionStorage.removeItem(storageKey.current);retry.current=null;setPending(null)}}>Επιστροφή στη φόρμα</button>}{attempted&&<p>Η υποβολή διατηρείται μέχρι να επιβεβαιωθεί. Αν η απάντηση διακόπηκε, πάτησε ξανά επιβεβαίωση με τα ίδια στοιχεία.</p>}</aside>}
  {snapshot?.historical?.length>0&&<details><summary>Πωλήσεις πριν από την αρχική απογραφή</summary><p>Ιστορική ενημέρωση. Δεν αφαιρούνται από τα αρχικά καταμετρημένα τεμάχια.</p><div className="ticket-scroll"><table><thead><tr><th>Είδος</th><th>Πωλημένα τεμάχια</th><th>Επιστροφές τεμαχίων</th><th>Εισπράξεις μείον επιστροφές</th></tr></thead><tbody>{snapshot.historical.map(p=><tr key={p.productId}><td>{p.name}</td><td>{p.soldQuantity}</td><td>{p.refundQuantity}</td><td>{euro(p.receipts)}</td></tr>)}</tbody></table></div></details>}
  {snapshot?.events?.length>0&&<details><summary>Ιστορικό κινήσεων · {snapshot.events.length}</summary><div className="ticket-scroll"><table><thead><tr><th>Χρόνος κίνησης</th><th>Καταχωρίστηκε</th><th>Ενέργεια / χρήστης</th><th>Κίνηση μηχανήματος</th><th>Μεταβολή τεμαχίων</th><th>Παρατήρηση / πληρωμή</th></tr></thead><tbody>{[...snapshot.events].reverse().map(e=><tr key={e.id}><td>{fmt(e.occurredAt)}</td><td>{fmt(e.createdAt)}</td><td>{labels[e.kind]} · {e.actorName}</td><td>{euro(Number(e.machineDeltaCents)/100)}</td><td>{e.quantityDelta}</td><td>{e.operation.note}{e.operation.payment&&<small>Πληρώθηκε {euro(e.operation.payment.paidAmount)} · {e.operation.payment.source==='CASH_SHIFT'?'Βάρδια':'Εξωτερική'} · {e.transactionId}</small>}{e.paymentReversedAt&&<small>Η πληρωμή έχει αντιλογιστεί.</small>}</td></tr>)}</tbody></table></div></details>}
 </section>;
}
