import React,{useEffect,useRef,useState} from 'react';
import DispatchExchangePanel from '../commerce/DispatchExchangePanel.jsx';
import {greeceDateTimeInput,greeceDateTimeToIso} from '../../../../shared/greece-time.mjs';
import './store-supplier-return.css';

const base='/api/logistics/store-pos/supplier-return-drafts';
const pendingKey=(storeId,actorId)=>`myworkstation:pos-supplier-return:${JSON.stringify([storeId,actorId||'owner'])}`;
function readPending(key,storeId){try{const value=JSON.parse(sessionStorage.getItem(key)||'null');return value?.body?.storeId===storeId&&/^[a-f0-9-]{36}$/i.test(value.body.requestId||'')&&Array.isArray(value.body.lines)&&value.body.lines.length?value:null}catch{return null}}
const when=value=>value?new Date(value).toLocaleString('el-GR',{timeZone:'Europe/Athens',hour12:false}):'';

function SupplierReturnSession({api,store,actorId,items=[],allowed=false,staffMode=false,onClose,onFinalized}){
 const authority=useRef(null),mounted=useRef(false),lock=useRef(false),detailVersion=useRef(0);
 if(authority.current?.api!==api||authority.current?.storeId!==store.id||authority.current?.actorId!==actorId||authority.current?.allowed!==allowed)authority.current={api,storeId:store.id,actorId,allowed};
 const owner=authority.current,current=()=>mounted.current&&authority.current===owner&&owner.allowed;
 const storageKey=pendingKey(store.id,actorId),pending=useRef(readPending(storageKey,store.id));
 const [picked,setPicked]=useState([]),[query,setQuery]=useState(''),[matches,setMatches]=useState([]),[searchBusy,setSearchBusy]=useState(false);
 const searchVersion=useRef(0);
 const availableItems=staffMode?picked:items;
 const payloadItems=availableItems.map(({productId,description,quantity,unit})=>({productId,description,quantity:Number(quantity),unit}));
 const [mode,setMode]=useState(pending.current||items.length?'NEW':'LIST'),[suppliers,setSuppliers]=useState([]),[notes,setNotes]=useState([]),[detail,setDetail]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[submitted,setSubmitted]=useState(Boolean(pending.current)),[completed,setCompleted]=useState(false);
 const [draft,setDraft]=useState(()=>pending.current?{...pending.current.body,dispatchedAt:pending.current.body.dispatchedAt?greeceDateTimeInput(pending.current.body.dispatchedAt):''}:{supplierId:'',destinationAddress:'',reason:'',dispatchedAt:greeceDateTimeInput()});
 const scoped=path=>`${path}?${new URLSearchParams({storeId:store.id})}`;
 function verifyScope(data){if(data?.storeId!==undefined&&data.storeId!==store.id||data?.note?.storeId!==undefined&&data.note.storeId!==store.id)throw Error('Η απάντηση δεν αντιστοιχεί στο επιλεγμένο κατάστημα.');return data}
 function remember(value){pending.current=value;setSubmitted(Boolean(value));try{value?sessionStorage.setItem(storageKey,JSON.stringify(value)):sessionStorage.removeItem(storageKey)}catch{}}
 async function load(){const result=verifyScope(await api(scoped(base)));if(current())setNotes(result.items||[]);}
 async function inspect(noteId){if(lock.current||!current())return;const version=++detailVersion.current;setDetail(null);setError('');try{const value=verifyScope(await api(scoped(`${base}/${encodeURIComponent(noteId)}`)));if(current()&&version===detailVersion.current){if(value.note?.id!==noteId)throw Error('Το δελτίο άλλαξε. Ανανέωσε τη λίστα.');setDetail(value)}}catch(e){if(current()&&version===detailVersion.current)setError(e.message)}}
 useEffect(()=>{
  mounted.current=true;let active=true;
  if(!allowed){onClose?.();return()=>{mounted.current=false}}
  setLoading(true);
  Promise.all([api(`/api/logistics/store-pos/suppliers?${new URLSearchParams({storeId:store.id})}`),api(scoped(base))]).then(([supplierRows,result])=>{verifyScope(result);if(active&&current()){setSuppliers(Array.isArray(supplierRows)?supplierRows:[]);setNotes(result.items||[])}}).catch(e=>{if(active&&current())setError(e.message)}).finally(()=>{if(active&&current())setLoading(false)});
  return()=>{active=false;mounted.current=false;detailVersion.current++};
 },[api,store.id,actorId,allowed]);
 async function searchProducts(){
  if(!staffMode||lock.current||!current()||pending.current||completed)return;
  const value=query.trim();if(value.length<2)return setError('Γράψε τουλάχιστον δύο χαρακτήρες αναζήτησης.');
  const version=++searchVersion.current;setSearchBusy(true);setMatches([]);setError('');
  try{const result=await api(`/api/inventory-archive?${new URLSearchParams({storeId:store.id,q:value,status:'ACTIVE',page:'1',pageSize:'25'})}`);if(!current()||version!==searchVersion.current||pending.current)return;if(result.store?.id!==store.id)throw Error('Τα είδη δεν αντιστοιχούν στο επιλεγμένο κατάστημα.');setMatches((result.items||[]).slice(0,25));}catch(e){if(current()&&version===searchVersion.current)setError(e.message)}finally{if(current()&&version===searchVersion.current)setSearchBusy(false)}
 }
 function addProduct(product){
  if(!current()||pending.current||completed||picked.some(line=>line.productId===product.productId))return;
  const stock=Number(product.currentStock),unit=product.unit||'PIECE';
  if(!['PIECE','KG','LITER'].includes(unit)||!Number.isFinite(stock)||stock<=0||unit==='PIECE'&&stock<1)return setError('Το είδος δεν έχει διαθέσιμη ποσότητα σε υποστηριζόμενη μονάδα αποθήκης.');
  setPicked(value=>[...value,{productId:product.productId,description:product.name,quantity:Math.min(1,stock),unit,currentStock:stock}]);
 }
 async function save(finalize){
  if(lock.current||!current()||completed)return;
  if(!navigator.onLine)return setError('Απαιτείται Online σύνδεση για αποθήκευση δελτίου.');
  if(!pending.current){
   if(staffMode&&picked.some(line=>!Number.isFinite(Number(line.quantity))||Number(line.quantity)<=0||Number(line.quantity)>line.currentStock||line.unit==='PIECE'&&!Number.isInteger(Number(line.quantity))))return setError('Έλεγξε τις ποσότητες σε σχέση με το διαθέσιμο απόθεμα.');
   if(!availableItems.length)return setError('Χτύπησε πρώτα τα είδη που επιστρέφονται στον προμηθευτή.');
   if(!draft.supplierId||draft.destinationAddress.trim().length<3||draft.reason.trim().length<3)return setError('Συμπλήρωσε προμηθευτή, διεύθυνση και αιτιολογία.');
   remember({body:{requestId:crypto.randomUUID(),storeId:store.id,supplierId:draft.supplierId,destinationAddress:draft.destinationAddress.trim(),reason:draft.reason.trim(),dispatchedAt:draft.dispatchedAt?greeceDateTimeToIso(draft.dispatchedAt):null,lines:payloadItems},finalize,created:null,uncertain:false});
  }
  const request=pending.current,priorUncertainty=request.uncertain===true;lock.current=true;setBusy(true);setError('');
  try{
   let created=request.created;
   if(!created){remember({...request,uncertain:true});created=verifyScope(await api(base,{method:'POST',body:JSON.stringify(request.body)}));if(!current())return;if(!created.id)throw Error('Δεν επιβεβαιώθηκε το δελτίο. Επανάλαβε τον έλεγχο.');remember({...request,created,uncertain:false});}
   let result=created;
   if(request.finalize){result=verifyScope(await api(`${base}/${encodeURIComponent(created.id)}/finalize`,{method:'POST',body:JSON.stringify({storeId:store.id})}));if(!current())return;}
   if(!current())return;
   remember(null);setCompleted(true);setMessage(`${request.finalize?'Το δελτίο οριστικοποιήθηκε τοπικά.':'Το πρόχειρο αποθηκεύτηκε.'} Αριθμός δελτίου: ${result.documentNumber||created.documentNumber}. Δεν αφαιρέθηκε απόθεμα.`);
   if(request.finalize)onFinalized?.({id:created.id,documentNumber:result.documentNumber||created.documentNumber,lines:request.body.lines});
   setMode('LIST');await load();
   const value=verifyScope(await api(scoped(`${base}/${encodeURIComponent(created.id)}`)));if(current())setDetail(value);
  }catch(e){if(current()){
   // A first, definite rollback may be edited. Any prior/in-flight ambiguity
   // or accepted note keeps the immutable request, even after a later 4xx.
   if(!priorUncertainty&&!pending.current?.created&&[400,401,403,404,409,422].includes(Number(e.status)))remember(null);
   setError(e.message||'Δεν επιβεβαιώθηκε η αποθήκευση. Επανάλαβε από την ίδια φόρμα.');
  }}finally{lock.current=false;if(current())setBusy(false)}
 }
 async function finalizeExisting(){
  if(lock.current||!current()||detail?.note?.status!=='DRAFT')return;
  const noteId=detail.note.id;lock.current=true;setBusy(true);setError('');
  try{await api(`${base}/${encodeURIComponent(noteId)}/finalize`,{method:'POST',body:JSON.stringify({storeId:store.id})});if(!current())return;const value=verifyScope(await api(scoped(`${base}/${encodeURIComponent(noteId)}`)));if(current()){setDetail(value);setMessage('Το δελτίο οριστικοποιήθηκε τοπικά. Δεν αφαιρέθηκε απόθεμα.');await load()}}catch(e){if(current())setError(e.message)}finally{lock.current=false;if(current())setBusy(false)}
 }
 if(!allowed)return null;
 return <div className="category-product-overlay pos-supplier-return" role="dialog" aria-modal="true" aria-label="Επιστροφές και ανταλλαγές προμηθευτή"><section><header><div><h2>Επιστροφές και ανταλλαγές προμηθευτή</h2><p>{store.name}</p></div><button type="button" disabled={busy} onClick={onClose} aria-label="Κλείσιμο επιστροφών">×</button></header><div className="pos-supplier-return-body"><nav aria-label="Επιλογή εργασίας"><button type="button" disabled={busy||submitted||completed} onClick={()=>setMode('NEW')}>Νέο δελτίο</button><button type="button" disabled={busy||submitted} onClick={()=>setMode('LIST')}>Δελτία & αντικαταστάσεις</button></nav><p className="pos-supplier-provider-notice">Η αποθήκευση και η τοπική οριστικοποίηση δεν εκδίδουν φορολογικό δελτίο. Μέχρι να συνδεθεί πιστοποιημένος πάροχος δεν εμφανίζεται MARK και δεν αφαιρείται stock.</p>{loading&&<p role="status">Φόρτωση…</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}{mode==='NEW'?<form onSubmit={e=>{e.preventDefault();save(false)}}><h3>Είδη επιστροφής</h3>{staffMode&&!submitted&&!completed&&<fieldset disabled={busy}><legend>Επιλογή ειδών καταστήματος</legend><label>Αναζήτηση είδους<input aria-label="Αναζήτηση είδους επιστροφής" value={query} maxLength={200} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();searchProducts()}}}/></label><button type="button" disabled={searchBusy} onClick={searchProducts}>Αναζήτηση ειδών</button><p>Έως 25 αποτελέσματα. Για περισσότερα, γράψε πιο συγκεκριμένη περιγραφή ή barcode.</p><ul>{matches.map(product=><li key={product.productId}>{product.name} · Απόθεμα {product.currentStock} {product.unit||'PIECE'} <button type="button" disabled={picked.some(line=>line.productId===product.productId)} onClick={()=>addProduct(product)}>Προσθήκη {product.name}</button></li>)}</ul></fieldset>}<ul>{(pending.current?.body.lines||availableItems).map((line,index)=><li key={line.productId||index}>{line.description}: {staffMode&&!submitted&&!completed?<><input aria-label={`Ποσότητα ${line.description}`} type="number" min={line.unit==='PIECE'?1:0.001} step={line.unit==='PIECE'?1:0.001} max={line.currentStock} value={line.quantity} onChange={e=>setPicked(value=>value.map(row=>row.productId===line.productId?{...row,quantity:e.target.value}:row))}/><button type="button" disabled={busy} onClick={()=>setPicked(value=>value.filter(row=>row.productId!==line.productId))}>Αφαίρεση {line.description}</button></>:line.quantity} {line.unit}</li>)}</ul>{!availableItems.length&&!submitted&&!staffMode&&<p>Το καλάθι είναι κενό. Μπορείς να δεις υπάρχοντα δελτία από «Δελτία & αντικαταστάσεις».</p>}<fieldset disabled={busy||submitted||completed}><label>Προμηθευτής<select value={draft.supplierId} onChange={e=>{const supplier=suppliers.find(row=>row.id===e.target.value);setDraft(value=>({...value,supplierId:e.target.value,destinationAddress:supplier?.address||supplier?.city||value.destinationAddress}))}}><option value="">Επίλεξε προμηθευτή</option>{suppliers.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label><p>Ο αριθμός δελτίου αποδίδεται αυτόματα κατά την αποθήκευση.</p><label>Ημερομηνία διακίνησης<input lang="en-GB" type="datetime-local" value={draft.dispatchedAt} onChange={e=>setDraft(value=>({...value,dispatchedAt:e.target.value}))}/></label><label>Διεύθυνση προορισμού<input value={draft.destinationAddress} maxLength={300} onChange={e=>setDraft(value=>({...value,destinationAddress:e.target.value}))}/></label><label>Αιτιολογία<textarea value={draft.reason} maxLength={300} onChange={e=>setDraft(value=>({...value,reason:e.target.value}))}/></label></fieldset>{submitted?<><p>Υπάρχει εκκρεμής επιβεβαίωση. Τα στοιχεία παραμένουν κλειδωμένα και η επανάληψη ελέγχει το ίδιο δελτίο.</p><button type="button" disabled={busy} onClick={()=>save(pending.current.finalize)}>Επανάληψη ελέγχου ίδιου δελτίου</button></>:<><button type="submit" disabled={busy||completed||!availableItems.length}>Αποθήκευση πρόχειρου</button><button type="button" disabled={busy||completed||!availableItems.length} onClick={()=>save(true)}>Οριστικοποίηση δελτίου</button></>}</form>:<><div className="pos-supplier-notes"><button type="button" disabled={busy||loading} onClick={()=>load().catch(e=>current()&&setError(e.message))}>Ανανέωση δελτίων</button>{notes.map(note=><button type="button" key={note.id} disabled={busy} onClick={()=>inspect(note.id)}>{note.documentNumber} · {note.recipientName} · {note.status} {when(note.createdAt)}</button>)}{!loading&&!notes.length&&<p>Δεν υπάρχουν δελτία σε αυτό το κατάστημα.</p>}</div>{detail&&<section aria-label="Στοιχεία δελτίου"><h3>{detail.note.documentNumber}</h3>{detail.note.status==='DRAFT'&&<button type="button" disabled={busy} onClick={finalizeExisting}>Τοπική οριστικοποίηση δελτίου</button>}<DispatchExchangePanel key={`${store.id}:${actorId}:${detail.note.id}`} api={api} note={detail.note} storeId={store.id} endpointBase={base} mayWrite={allowed&&!busy}/></section>}</>}</div></section></div>;
}

export default function StoreSupplierReturnModal(props){return <SupplierReturnSession key={JSON.stringify([props.store.id,props.actorId||'owner'])} {...props}/>}
