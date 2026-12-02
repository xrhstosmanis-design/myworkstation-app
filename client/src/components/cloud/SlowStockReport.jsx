import React,{useEffect,useRef,useState} from 'react';
import {greeceDateInput} from '../../../../shared/greece-time.mjs';
import {formatSlowStockPurchaseDate,previousClosedMonth,slowStockPrintHtml} from '../../../../shared/slow-stock-report.mjs';
const n=value=>Number(value).toLocaleString('el-GR',{maximumFractionDigits:3});
export default function SlowStockReport({api,store,filterControls,version=0}){
 const [filters,setFilters]=useState(()=>({...previousClosedMonth(greeceDateInput()),maxSold:2,search:''}));
 const [result,setResult]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[recipients,setRecipients]=useState(''),[message,setMessage]=useState('');
 const sequence=useRef(0),operation=useRef(null),sending=useRef(false),identity=useRef(null);identity.current={api,storeId:store.id};
 const [refresh,setRefresh]=useState(0),[page,setPage]=useState(0);
 const key=JSON.stringify(filters);
 useEffect(()=>{setPage(0);setResult(null);setMessage('');operation.current=null;const controller=new AbortController(),id=++sequence.current;setBusy(true);setError('');
  const timer=setTimeout(()=>{api('/api/commerce/sales/financial-reports/slow-stock?'+new URLSearchParams({storeId:store.id,...filters}),{signal:controller.signal,cache:'no-store'}).then(data=>{
   if(id!==sequence.current||controller.signal.aborted)return;
   if(data.storeId!==store.id||!Array.isArray(data.rows)||!data.reportHash)throw Error('Δεν επιβεβαιώθηκε το επιλεγμένο κατάστημα.');setResult({...data,key,api,version,refresh});
  }).catch(e=>{if(!controller.signal.aborted&&id===sequence.current)setError(e.message||'Δεν φορτώθηκε η αναφορά.')}).finally(()=>{if(!controller.signal.aborted&&id===sequence.current)setBusy(false)});},250);
  return()=>{sequence.current++;controller.abort();clearTimeout(timer)};
 },[api,store.id,key,version,refresh]);
 const data=result?.key===key&&result.api===api&&result.storeId===store.id&&result.version===version&&result.refresh===refresh?result:null;
 function month(value){if(!value)return;const d=new Date(value+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);d.setUTCDate(0);setFilters({...filters,from:value+'-01',to:d.toISOString().slice(0,10)})}
 function print(){if(!data)return;const w=window.open('','_blank');if(!w)return setError('Επίτρεψε τα αναδυόμενα παράθυρα για εκτύπωση.');w.document.write(slowStockPrintHtml(data));w.document.close();w.focus();w.print();}
 async function email(){
  if(!data||sending.current)return;const scope={api,storeId:store.id},id=sequence.current;const current=()=>identity.current.api===scope.api&&identity.current.storeId===scope.storeId&&id===sequence.current;
  const to=[...new Set(recipients.split(/[;,\s]+/).filter(Boolean).map(x=>x.toLowerCase()))].sort();
  if(!to.length||to.length>10||to.some(x=>!/^\S+@\S+\.\S+$/.test(x)))return setError('Συμπλήρωσε έως 10 έγκυρα emails.');
  if(!window.confirm(`Αποστολή της αναφοράς ${store.name}, ${data.from} έως ${data.to}, σε: ${to.join(', ')};`))return;
  sending.current=true;setBusy(true);setError('');setMessage('');
  const payloadKey=JSON.stringify([data.reportHash,to]);if(operation.current?.key!==payloadKey)operation.current={key:payloadKey,id:crypto.randomUUID()};
  try{const response=await api('/api/commerce/sales/financial-reports/slow-stock/email',{method:'POST',body:JSON.stringify({storeId:store.id,...filters,maxSold:Number(filters.maxSold),recipients:to,reportHash:data.reportHash,operationId:operation.current.id})});
   if(current())setMessage(response.status==='SENT'?'Ο διακομιστής email δέχτηκε την αναφορά.':response.status==='PARTIAL'?'Μερική αποδοχή email. Ζήτησε έλεγχο· μην επαναλάβεις την αποστολή.':'Η αποστολή εκκρεμεί ή δεν επιβεβαιώθηκε. Ζήτησε έλεγχο· δεν γίνεται αυτόματη επανάληψη.');
  }catch(e){if(current())setError(e.message||'Δεν επιβεβαιώθηκε η αποστολή.')}finally{sending.current=false;if(current())setBusy(false)}
 }
 return <div className="slow-stock-report">
  <div className="store-financial-filters">{filterControls}<label>Μήνας<input type="month" value={filters.from.slice(0,7)} max={greeceDateInput().slice(0,7)} onChange={e=>month(e.target.value)}/></label>
   <label>Από<input type="date" value={filters.from} max={filters.to} onChange={e=>setFilters({...filters,from:e.target.value})}/></label><label>Έως<input type="date" value={filters.to} min={filters.from} max={greeceDateInput()} onChange={e=>setFilters({...filters,to:e.target.value})}/></label>
   <label>Πωλήσεις έως (μονάδες είδους)<input type="number" min="0" max="10000" step="0.001" value={filters.maxSold} onChange={e=>setFilters({...filters,maxSold:e.target.value})}/></label>
   <label>Όνομα, SKU ή barcode<input type="search" value={filters.search} maxLength={120} onChange={e=>setFilters({...filters,search:e.target.value})}/></label>
   <button type="button" disabled={busy} onClick={()=>setRefresh(x=>x+1)}>Ανανέωση</button>
   <button type="button" disabled={!data||busy} onClick={print}>Εκτύπωση</button>
  </div>
  <p>Τρέχον απόθεμα &gt; 5 · Πωλήσεις της επιλεγμένης περιόδου. Οι επιστροφές εμφανίζονται χωριστά και δεν μειώνουν το κριτήριο πωλήσεων. Οι ποσότητες είναι στη μονάδα του είδους, όχι σε κιβώτια αγοράς.</p>
  <p>Για αξιολόγηση μεταφοράς σε άλλο κατάστημα ή επιστροφής σε προμηθευτή. Δεν εκτελείται αυτόματη ενέργεια.</p>
  {busy&&<p role="status">Επεξεργασία…</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  {data&&<><p>{data.rows.length} είδη · Απόθεμα κατά τον υπολογισμό: {new Date(data.asOf).toLocaleString('el-GR',{timeZone:'Europe/Athens',hourCycle:'h23'})}. Δεν είναι απόθεμα τέλους μήνα.</p>
   {data.excluded>0&&<p role="status">{data.excluded} είδη εξαιρέθηκαν λόγω άγνωστης μονάδας ή ασυνεπών στοιχείων.</p>}
   <div className="store-financial-table slow-stock-table" role="region" aria-label="Πίνακας υψηλού αποθέματος" tabIndex={0}><table><thead><tr>{['Είδος','Κωδικός','Μονάδα','Τελευταία αγορά','Απόθεμα','Πωλήσεις','Επιστροφές','Καθαρή κίνηση'].map(x=><th key={x} scope="col">{x}</th>)}</tr></thead><tbody>{data.rows.slice(page*50,page*50+50).map(r=><tr key={r.productId}><td className="slow-stock-name">{r.name}</td><td className="slow-stock-code">{r.sku}</td><td>{r.unit}</td><td className="slow-stock-purchase">{formatSlowStockPurchaseDate(r.lastPurchaseDate)}</td><td><span className="slow-stock-quantity">{n(r.stock)}</span></td><td className={r.sold===0?'slow-stock-zero-sales':undefined}>{n(r.sold)}</td><td>{n(r.returned)}</td><td>{n(r.net)}</td></tr>)}</tbody></table></div>
   {data.rows.length>50&&<nav className="store-financial-pagination" aria-label="Σελίδες αναφοράς"><button type="button" disabled={page===0} onClick={()=>setPage(x=>x-1)}>Προηγούμενα</button><span> {page+1} / {Math.ceil(data.rows.length/50)} </span><button type="button" disabled={(page+1)*50>=data.rows.length} onClick={()=>setPage(x=>x+1)}>Επόμενα</button></nav>}
   {!data.rows.length&&<p>Δεν βρέθηκαν είδη με τα επιλεγμένα κριτήρια.</p>}
   {data.canEmail&&<div className="store-financial-filters"><label>Παραλήπτες email<input type="text" placeholder="Διαχωρισμός με κόμμα" value={recipients} onChange={e=>setRecipients(e.target.value)} maxLength={2540}/></label><button type="button" disabled={busy} onClick={email}>Αποστολή με email</button></div>}
  </>}
  <p>Η μηνιαία σύνοψη προστίθεται στο ήδη ενεργό μηνιαίο email ταμείων, όπου η άδεια και οι παραλήπτες το επιτρέπουν: προηγούμενος κλεισμένος μήνας, απόθεμα &gt; 5 και πωλήσεις έως 2. Η αλλαγή φίλτρων εδώ αφορά τη χειροκίνητη αναφορά.</p>
 </div>;
}
