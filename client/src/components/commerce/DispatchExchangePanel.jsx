import React,{useEffect,useRef,useState} from 'react';

export default function DispatchExchangePanel(props){return <ExchangeSession key={`${props.storeId}:${props.note.id}:${props.endpointBase||''}`} {...props}/>}
function ExchangeSession({api,note,storeId,endpointBase='/api/logistics/dispatch-notes',mayWrite=true}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[selected,setSelected]=useState([]),[invoiceId,setInvoiceId]=useState(''),[busy,setBusy]=useState(false),[pending,setPending]=useState(false),[message,setMessage]=useState('');
 const authority=useRef(null),mounted=useRef(false),lock=useRef(false),submission=useRef(null);
 if(authority.current?.api!==api||authority.current?.storeId!==storeId||authority.current?.noteId!==note.id||authority.current?.base!==endpointBase||authority.current?.mayWrite!==mayWrite)authority.current={api,storeId,noteId:note.id,base:endpointBase,mayWrite};
 const owner=authority.current,current=()=>mounted.current&&authority.current===owner;
 const endpoint=`${endpointBase}/${encodeURIComponent(note.id)}/exchange`;
 const read=async()=>{
  const result=await api(`${endpoint}?${new URLSearchParams({storeId})}`);
  if(result.storeId!==undefined&&result.storeId!==storeId||result.noteId!==undefined&&result.noteId!==note.id)throw Error('Η επιλογή καταστήματος ή δελτίου άλλαξε.');
  return result;
 };
 useEffect(()=>{mounted.current=true;let active=true;read().then(value=>{if(active&&current())setData(value)}).catch(e=>{if(active&&current())setError(e.message)});return()=>{active=false;mounted.current=false}},[api,note.id,storeId,endpointBase,mayWrite]);
 const groups=[...new Map((data?.candidates||[]).map(line=>{const id=line.orderId||line.invoiceNumber||'invoice';return [id,{id,label:line.invoiceNumber||'Χωρίς αριθμό'}]})).values()];
 const chosenInvoice=invoiceId||(groups.length===1?groups[0].id:'');
 const candidates=(data?.candidates||[]).filter(line=>(line.orderId||line.invoiceNumber||'invoice')===chosenInvoice);
 const canLink=mayWrite&&Boolean(note.supplierId)&&!['DRAFT','CANCELLED_LOCAL'].includes(note.status);
 async function link(){
  if(lock.current||!current()||!canLink||!selected.length)return;
  const body=submission.current||{storeId,lineIds:[...selected]};submission.current=body;lock.current=true;setPending(true);setBusy(true);setError('');
  try{await api(endpoint,{method:'POST',body:JSON.stringify(body)});if(!current()||!owner.mayWrite)return;const fresh=await read();if(current()&&owner.mayWrite){setData(fresh);submission.current=null;setPending(false);setSelected([]);setMessage('Η σύνδεση αποθηκεύτηκε. Δεν δημιουργήθηκε δεύτερη κίνηση αποθήκης.')}}catch(e){if(current())setError(e.message)}finally{lock.current=false;if(current())setBusy(false)}
 }
 return <section aria-label="Επιστροφή και ανταλλαγή προμηθευτή"><h3>Επιστροφή χωρίς πιστωτικό / ανταλλαγή</h3>{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}<h4>Τι έφυγε — γραμμές δελτίου</h4><ul>{data?.outgoing.map(line=><li key={line.id}>{line.description}: {Number(line.quantity)} {line.unit}</li>)}</ul><p>{data?.stockPosted?'Η αφαίρεση αποθέματος έχει ήδη καταγραφεί μία φορά.':'Για την αφαίρεση αποθέματος απαιτείται σύνδεση πραγματικού παρόχου έκδοσης δελτίου.'}</p><button type="button" disabled title="Απαιτείται σύνδεση πραγματικού παρόχου έκδοσης Δ.Α.">Οριστικοποίηση και αφαίρεση χωρίς πιστωτικό</button><h4>Τι παραλήφθηκε — μηδενικές γραμμές τιμολογίου</h4>{data?.received.length?<ul>{data.received.map(line=><li key={line.lineId}>{line.invoiceNumber} — {line.description}: {Number(line.quantity)}{line.requiresReview&&<strong> — ΠΡΟΣ ΕΛΕΓΧΟ: το τιμολόγιο άλλαξε</strong>}</li>)}</ul>:<><p>Επίλεξε μηδενικές γραμμές από ένα καταχωρισμένο τιμολόγιο του ίδιου προμηθευτή. Μπορούν να είναι διαφορετικά προϊόντα από αυτά που επιστράφηκαν.</p>{!note.supplierId&&<p>Το δελτίο δεν έχει επιβεβαιωμένο προμηθευτή. Δεν γίνεται αντιστοίχιση από το όνομα.</p>}<fieldset disabled={busy||!canLink||pending}><legend>Μηδενικές γραμμές</legend><label>Τιμολόγιο<select aria-label="Τιμολόγιο αντικατάστασης" value={chosenInvoice} onChange={e=>{setInvoiceId(e.target.value);setSelected([])}}><option value="">Επίλεξε τιμολόγιο</option>{groups.map(group=><option key={group.id} value={group.id}>{group.label}</option>)}</select></label>{candidates.map(line=><label key={line.id} style={{display:'block'}}><input type="checkbox" checked={selected.includes(line.id)} onChange={e=>setSelected(value=>e.target.checked?[...value,line.id]:value.filter(id=>id!==line.id))}/>{line.invoiceNumber} — {line.description}: {Number(line.quantity)} — 0,00 €</label>)}{data&&!data.candidates.length&&<p>Δεν υπάρχουν διαθέσιμες καταχωρισμένες μηδενικές γραμμές.</p>}</fieldset>{pending&&<p>Η επιβεβαίωση εκκρεμεί. Η επανάληψη στέλνει τις ίδιες γραμμές για το ίδιο δελτίο.</p>}<button type="button" disabled={!selected.length||busy||!canLink} onClick={link}>{pending?'Επανάληψη ελέγχου ίδιας σύνδεσης':'Σύνδεση χωρίς νέα κίνηση αποθήκης'}</button></>}</section>;
}
