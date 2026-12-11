import React,{useEffect,useRef,useState} from 'react';
import {greeceDateTimeToIso} from '../../../../shared/greece-time.mjs';
import './ticket-ledger.css';

const euro=n=>Number(n).toLocaleString('el-GR',{style:'currency',currency:'EUR'});
const fmt=d=>new Date(d).toLocaleString('el-GR',{timeZone:'Europe/Athens',hour12:false});
const localNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Athens',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date()).replace(' ','T');
const labels={OPEN:'Αρχική απογραφή',TOP_UP:'Φόρτιση',PRINT:'Εκτύπωση',ADJUST:'Διόρθωση απογραφής',REVERSE:'Αντιλογισμός'};

export default function TicketLedgerPanel({api,storeId,storeName}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const [kind,setKind]=useState('TOP_UP'),[options,setOptions]=useState([]),[payments,setPayments]=useState([]),[q,setQ]=useState('εισι');
 const [rows,setRows]=useState([{productId:'',faceValue:'',quantity:'0'}]),[form,setForm]=useState({when:localNow(),note:'',machineBalance:'',transactionId:'',creditedAmount:'',reference:'',productId:'',quantity:'',machineCharge:'',quantityDelta:'0',machineDelta:'0',eventId:''});
 const [pending,setPending]=useState(null),[attempted,setAttempted]=useState(false),[success,setSuccess]=useState('');
 const epoch=useRef(0),retry=useRef(null),storageKey=useRef(null),identity=useRef({api,storeId});
 // Changing store/API invalidates even a response delivered before effect cleanup.
 identity.current={api,storeId};
 const base=`/api/ticket-ledger/stores/${encodeURIComponent(storeId)}`;
 useEffect(()=>{
  const version=++epoch.current;let active=true;
  setData(null);setError('');setOptions([]);setPayments([]);setPending(null);retry.current=null;
  setRows([{productId:'',faceValue:'',quantity:'0'}]);setForm({when:localNow(),note:'',machineBalance:'',transactionId:'',creditedAmount:'',reference:'',productId:'',quantity:'',machineCharge:'',quantityDelta:'0',machineDelta:'0',eventId:''});
  setBusy(true);
  api(base).then(result=>{
   if(!active||version!==epoch.current||identity.current.api!==api||identity.current.storeId!==storeId)return;
   if(result.storeId!==storeId||!result.snapshot||!result.lifecycleGeneration)throw Error('Δεν επιβεβαιώθηκε το επιλεγμένο κατάστημα.');
   setData(result);setKind(result.snapshot.initialized?'TOP_UP':'OPEN');
   storageKey.current=`mws-ticket-pending:${result.companyId}:${storeId}:${result.actorId}:${result.lifecycleGeneration}`;
   try{const saved=JSON.parse(sessionStorage.getItem(storageKey.current)||'null');if(saved?.payload?.idempotencyKey&&saved.payload.lifecycleGeneration===result.lifecycleGeneration){retry.current=saved.payload;setPending(saved.payload);setAttempted(Boolean(saved.attempted))}}catch{}
  }).catch(e=>{if(active&&version===epoch.current)setError(e.message||'Δεν φορτώθηκε η καρτέλα.');}).finally(()=>{if(active&&version===epoch.current)setBusy(false)});
  return ()=>{active=false;epoch.current++};
 },[api,base,storeId,revision]);
 const live=data?.storeId===storeId?data:null,snapshot=live?.snapshot;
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
   if(kind==='OPEN')operation={kind,baseline:when,machineBalance:Number(form.machineBalance),products:rows.map(r=>({productId:r.productId,faceValue:Number(r.faceValue),quantity:Number(r.quantity)})),note:dated.note};
   if(kind==='TOP_UP')operation={kind,transactionId:form.transactionId,creditedAmount:Number(form.creditedAmount),reference:form.reference.trim(),...dated};
   if(kind==='PRINT')operation={kind,productId:form.productId,quantity:Number(form.quantity),machineCharge:Number(form.machineCharge),...dated};
   if(kind==='ADJUST')operation={kind,...(form.productId?{productId:form.productId}:{}),quantityDelta:Number(form.quantityDelta),machineDelta:Number(form.machineDelta),...dated};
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
 const productSelect=<label>Είδος εισιτηρίου<select required={kind==='PRINT'} value={form.productId} onChange={e=>set('productId',e.target.value)}><option value="">Επίλεξε είδος</option>{snapshot?.products.map(p=><option key={p.productId} value={p.productId}>{p.name} · {euro(p.faceCents/100)}</option>)}</select></label>;
 const reversable=snapshot?.events?.filter(e=>!['OPEN','REVERSE'].includes(e.kind)&&!snapshot.events.some(r=>r.reversesEventId===e.id))||[];
 const selectedPayment=payments.find(p=>p.id===pending?.operation.transactionId);
 return <section className="ticket-ledger" aria-label="Παρακολούθηση εισιτηρίων">
  <header><div><h2>Εισιτήρια · {storeName||live?.store?.name}</h2><p>Υπόλοιπο μηχανήματος, τυπωμένα τεμάχια και πραγματικές πωλήσεις POS.</p></div><button type="button" disabled={busy||Boolean(pending)} onClick={()=>setRevision(n=>n+1)}>Ανανέωση</button></header>
  {error&&<p role="alert" className="ticket-error">{error}</p>}{success&&<p role="status">{success}</p>}{busy&&<p role="status">Φόρτωση…</p>}
  {snapshot&&!snapshot.initialized&&<p>Δεν έχει οριστεί αρχικό υπόλοιπο. Καταμέτρησε το πραγματικό υπόλοιπο μηχανήματος και τα ήδη τυπωμένα εισιτήρια στην ίδια ώρα.</p>}
  {snapshot?.initialized&&<>
   <p>Αρχική απογραφή: {fmt(snapshot.baseline)}. Οι παλαιότερες πωλήσεις δεν αφαιρούνται ξανά από την απογραφή.</p>
   <div className="ticket-cards"><article><small>Υπόλοιπο μηχανήματος</small><strong>{euro(snapshot.machineBalance)}</strong></article><article><small>Ονομαστική αξία τυπωμένων</small><strong>{euro(snapshot.printedFaceValue)}</strong></article><article><small>Πωλημένα από απογραφή</small><strong>{snapshot.soldQuantity} τεμ.</strong></article><article><small>Εισπράξεις πωλήσεων μείον επιστροφές</small><strong>{euro(snapshot.receipts)}</strong></article></div>
   {snapshot.warnings.map(w=><p role="status" className="ticket-warning" key={w}>{w}</p>)}
   <div className="ticket-scroll"><table><thead><tr><th>Είδος</th><th>Ονομαστική αξία</th><th>Πωλημένα</th><th>Επιστροφές χρημάτων (τεμ.)</th><th>Διαθέσιμα τυπωμένα</th></tr></thead><tbody>{snapshot.products.map(p=><tr key={p.productId}><td>{p.name}</td><td>{euro(p.faceCents/100)}</td><td>{p.soldQuantity}</td><td>{p.refundQuantity}</td><td>{p.printedQuantity}</td></tr>)}</tbody></table></div>
  </>}
  {live?.canManage&&<form onSubmit={preview}>
   <fieldset disabled={busy||Boolean(pending)}><legend>Νέα κίνηση</legend>
    {snapshot?.initialized&&<label>Ενέργεια<select value={kind} onChange={e=>setKind(e.target.value)}>{Object.entries(labels).filter(([k])=>k!=='OPEN').map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>}
    {field('when',kind==='OPEN'?'Χρόνος αρχικής απογραφής (Ελλάδα)':'Ημερομηνία και ώρα (Ελλάδα)',{type:'datetime-local',step:'1'})}
    {kind==='OPEN'&&<>
     {field('machineBalance','Πραγματικό υπόλοιπο μηχανήματος (€)',{min:0})}
     <label>Αναζήτηση υπάρχοντος είδους<input aria-label="Αναζήτηση υπάρχοντος είδους" value={q} onChange={e=>setQ(e.target.value)}/></label><button type="button" onClick={()=>lookup('products')}>Αναζήτηση ειδών</button>
     {rows.map((row,index)=><div className="ticket-opening-row" key={index}><label>Είδος<select required value={row.productId} onChange={e=>setRows(old=>old.map((r,i)=>i===index?{...r,productId:e.target.value}:r))}><option value="">Επίλεξε είδος</option>{options.map(p=><option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label><label>Ονομαστική αξία (€)<input required type="number" min="0.01" step="0.01" value={row.faceValue} onChange={e=>setRows(old=>old.map((r,i)=>i===index?{...r,faceValue:e.target.value}:r))}/></label><label>Ήδη τυπωμένα τεμάχια<input required type="number" min="0" step="1" value={row.quantity} onChange={e=>setRows(old=>old.map((r,i)=>i===index?{...r,quantity:e.target.value}:r))}/></label>{rows.length>1&&<button type="button" onClick={()=>setRows(old=>old.filter((_,i)=>i!==index))}>Αφαίρεση γραμμής</button>}</div>)}
     <button type="button" onClick={()=>setRows(old=>[...old,{productId:'',faceValue:'',quantity:'0'}])}>Προσθήκη είδους</button>
    </>}
    {kind==='TOP_UP'&&<><p>Καταχώρισε και επιβεβαίωσε την πληρωμή από «Πληρωμή προμηθευτή». Εδώ συνδέεται η ίδια πληρωμή με την πραγματική πίστωση. Η σύνδεση δεν αφαιρεί ξανά χρήματα από το ταμείο.</p><button type="button" onClick={()=>lookup('payments')}>Εμφάνιση διαθέσιμων πληρωμών</button><label>Ήδη καταχωρισμένη πληρωμή<select required value={form.transactionId} onChange={e=>set('transactionId',e.target.value)}><option value="">Επίλεξε πληρωμή</option>{payments.map(p=><option key={p.id} value={p.id}>{fmt(p.occurredAt)} · {p.supplierName} · {euro(p.amount)} · {p.subtractFromShift?'Μετρητά βάρδιας':'Εξωτερική πληρωμή'} · {p.id}</option>)}</select></label>{field('creditedAmount','Πραγματική πίστωση μηχανήματος (€)',{min:'0.01'})}{field('reference','Αναφορά αποδεικτικού φόρτισης',{type:'text',maxLength:200})}</>}
    {kind==='PRINT'&&<>{productSelect}{field('quantity','Τυπωμένα τεμάχια',{min:1,step:1})}{field('machineCharge','Πραγματική χρέωση μηχανήματος (€)',{min:0})}<p>Καταχώρισε όσα τυπώθηκαν στο εξωτερικό μηχάνημα. Η ενέργεια δεν στέλνει εκτύπωση.</p></>}
    {kind==='ADJUST'&&<>{productSelect}{field('quantityDelta','Μεταβολή διαθέσιμων τεμαχίων (+ / −)',{step:1})}{field('machineDelta','Μεταβολή υπολοίπου μηχανήματος (+ / − €)')}<p>Για φυσική επιστροφή επαναπωλήσιμου εισιτηρίου πρόσθεσε τα ελεγμένα τεμάχια με αιτιολογία. Μη επαναπωλήσιμα εισιτήρια δεν προστίθενται στα διαθέσιμα.</p></>}
    {kind==='REVERSE'&&<><label>Κίνηση προς αντιλογισμό<select required value={form.eventId} onChange={e=>set('eventId',e.target.value)}><option value="">Επίλεξε εγγραφή</option>{reversable.map(e=><option key={e.id} value={e.id}>{fmt(e.occurredAt)} · {labels[e.kind]} · {e.operation.note} · {e.id}</option>)}</select></label><p>Επιβεβαίωσε ότι η αντίστροφη αλλαγή συμφωνεί με το πραγματικό μηχάνημα και τα διαθέσιμα τεμάχια. Δεν αντιλογίζεται η πληρωμή.</p></>}
    {field('note','Αιτιολογία / παρατήρηση',{type:'text',minLength:3,maxLength:500})}<button type="submit">Προεπισκόπηση καταχώρισης</button>
   </fieldset>
  </form>}
  {pending&&<aside className="ticket-confirm" aria-label="Επιβεβαίωση κίνησης"><h3>{labels[pending.operation.kind]}</h3><p>{fmt(pending.operation.occurredAt||pending.operation.baseline)} · {pending.operation.note}</p>
   {pending.operation.kind==='OPEN'&&<><p>Αρχικό μηχάνημα: {euro(pending.operation.machineBalance)}</p>{pending.operation.products.map(p=><p key={p.productId}>{options.find(o=>o.id===p.productId)?.name||p.productId}: {p.quantity} τεμ. × {euro(p.faceValue)}</p>)}</>}
   {pending.operation.kind==='TOP_UP'&&<p>Πληρωμή: {selectedPayment?euro(selectedPayment.amount):pending.operation.transactionId} · πίστωση: {euro(pending.operation.creditedAmount)} · αποδεικτικό: {pending.operation.reference}</p>}
   {pending.operation.kind==='PRINT'&&<p>{snapshot.products.find(p=>p.productId===pending.operation.productId)?.name}: +{pending.operation.quantity} τεμ. · χρέωση μηχανήματος {euro(pending.operation.machineCharge)}</p>}
   {pending.operation.kind==='ADJUST'&&<p>Μεταβολή: {pending.operation.quantityDelta} τεμ. · {euro(pending.operation.machineDelta)} μηχανήματος</p>}
   {pending.operation.kind==='REVERSE'&&<p>Αντιλογισμός εγγραφής {pending.operation.eventId}</p>}
   <button type="button" disabled={busy} onClick={submit}>Επιβεβαίωση και καταχώριση</button>{!attempted&&<button type="button" disabled={busy} onClick={()=>{sessionStorage.removeItem(storageKey.current);retry.current=null;setPending(null)}}>Επιστροφή στη φόρμα</button>}{attempted&&<p>Η υποβολή διατηρείται μέχρι να επιβεβαιωθεί. Αν η απάντηση διακόπηκε, πάτησε ξανά επιβεβαίωση με τα ίδια στοιχεία.</p>}</aside>}
  {snapshot?.historical?.length>0&&<details><summary>Πωλήσεις πριν από την αρχική απογραφή</summary><p>Ιστορική ενημέρωση. Δεν αφαιρούνται από τα αρχικά καταμετρημένα τεμάχια.</p><div className="ticket-scroll"><table><thead><tr><th>Είδος</th><th>Πωλημένα τεμάχια</th><th>Επιστροφές τεμαχίων</th><th>Εισπράξεις μείον επιστροφές</th></tr></thead><tbody>{snapshot.historical.map(p=><tr key={p.productId}><td>{p.name}</td><td>{p.soldQuantity}</td><td>{p.refundQuantity}</td><td>{euro(p.receipts)}</td></tr>)}</tbody></table></div></details>}
  {snapshot?.events?.length>0&&<details><summary>Ιστορικό κινήσεων · {snapshot.events.length}</summary><div className="ticket-scroll"><table><thead><tr><th>Χρόνος κίνησης</th><th>Καταχωρίστηκε</th><th>Ενέργεια / χρήστης</th><th>Μεταβολή μηχανήματος</th><th>Μεταβολή τεμαχίων</th><th>Παρατήρηση / πληρωμή</th></tr></thead><tbody>{[...snapshot.events].reverse().map(e=><tr key={e.id}><td>{fmt(e.occurredAt)}</td><td>{fmt(e.createdAt)}</td><td>{labels[e.kind]} · {e.actorName}</td><td>{euro(Number(e.machineDeltaCents)/100)}</td><td>{e.quantityDelta}</td><td>{e.operation.note}{e.operation.payment&&<small>Πληρώθηκε {euro(e.operation.payment.paidAmount)} · {e.operation.payment.source==='CASH_SHIFT'?'Βάρδια':'Εξωτερική'} · {e.transactionId}</small>}{e.paymentReversedAt&&<small>Η πληρωμή έχει αντιλογιστεί.</small>}</td></tr>)}</tbody></table></div></details>}
 </section>;
}
