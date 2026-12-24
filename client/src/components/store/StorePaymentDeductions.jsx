import React,{useEffect,useRef,useState} from 'react';
import {prepareDocumentFile} from '../../lib/document-image-quality.js';
import {fastInvoiceHeaderRequest} from '../../lib/invoice-fast-header-request.js';
import {nearbyCredits,suggestedCreditIds} from '../../lib/pos-payment-deductions.js';

const euro=v=>Number(v||0).toLocaleString('el-GR',{style:'currency',currency:'EUR'});
const shortDate=v=>String(v||'').slice(0,10).split('-').reverse().join('/');
const amountOf=text=>/^\d+(?:[,.]\d{1,2})?$/.test(text.trim())?Number(text.trim().replace(',','.')):0;
const readFile=file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error('Δεν διαβάστηκε η φωτογραφία.'));r.readAsDataURL(file)});
const token=v=>String(v||'').toUpperCase().replace(/[^A-ZΑ-Ω0-9]/g,'');

export default function StorePaymentDeductions({api,storeId,supplierId,invoiceDate,grossCents,emptiesInput,onEmptiesInput,emptiesError,cash,summary,credits,onCredits,busy}){
 const [available,setAvailable]=useState([]),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const [draft,setDraft]=useState(null),[reading,setReading]=useState(false);
 const callback=useRef(onCredits),request=useRef(api);callback.current=onCredits;request.current=api;
 useEffect(()=>{
  let cancelled=false;setAvailable([]);setDraft(null);setError('');setLoading(false);callback.current([]);
  if(!cash||!supplierId||!invoiceDate)return;
  setLoading(true);
  request.current(`/api/transactions/stores/${encodeURIComponent(storeId)}/supplier-credit-cash?supplierId=${encodeURIComponent(supplierId)}`).then(context=>{
   if(cancelled)return;
   const list=nearbyCredits(context.credits,invoiceDate),ids=suggestedCreditIds(list,invoiceDate);
   setAvailable(list);callback.current(list.filter(c=>ids.includes(c.id)));
  }).catch(e=>{if(!cancelled)setError(e.message||'Δεν φορτώθηκαν τα πιστωτικά.')}).finally(()=>{if(!cancelled)setLoading(false)});
  return()=>{cancelled=true};
 },[storeId,supplierId,invoiceDate,cash]);
 const toggle=credit=>onCredits(credits.some(c=>c.id===credit.id)?credits.filter(c=>c.id!==credit.id):[...credits,credit]);
 const photo=async file=>{
  if(!file)return;setReading(true);setError('');
  try{
   const prepared=await prepareDocumentFile(file,{strict:true,maxSide:3000,enhance:true}),page={file:prepared.file,dataUrl:await readFile(prepared.file),originalFile:file,originalDataUrl:prepared.changed?await readFile(file):null};
   let header=null;
   try{header=await api('/api/commerce/ai-reader/fast-header',{method:'POST',timeoutMs:100000,body:JSON.stringify(fastInvoiceHeaderRequest({storeId,sourcePage:page}))})}catch{}
   setDraft({page,header,number:header?.documentNumber||'',date:String(header?.documentDate||invoiceDate).slice(0,10),amount:Number(header?.totalGross)>0?Number(header.totalGross).toFixed(2).replace('.',','):''});
  }catch(e){setError(e.message||'Δεν διαβάστηκε η φωτογραφία.')}finally{setReading(false)}
 };
 const add=()=>{
  const total=amountOf(draft.amount),number=draft.number.trim();
  const known=available.find(c=>token(c.documentNumber)===token(number));
  if(known){if(!credits.some(c=>c.id===known.id))onCredits([...credits,known]);setDraft(null);return}
  if(credits.some(c=>token(c.documentNumber)===token(number))){setDraft(null);return}
  onCredits([...credits,{id:`photo:${token(number)}`,isNew:true,documentNumber:number,documentDate:draft.date,totalGross:total,page:draft.page,header:draft.header}]);setDraft(null);
 };
 const list=[...available,...credits.filter(c=>c.isNew)];
 return <section className="pos-payment-deductions" aria-label="Τι αφαιρείται από την πληρωμή">
  <div className="pos-deduction-row"><span>Τιμολόγιο</span><b>{euro(grossCents/100)}</b></div>
  <label className="pos-deduction-row"><span>− Κενά / τελάρα</span><input aria-label="Κενά / τελάρα (€)" inputMode="decimal" placeholder="0,00" value={emptiesInput} disabled={busy} onChange={e=>onEmptiesInput(e.target.value)}/></label>
  {emptiesError&&<small role="alert">{emptiesError}</small>}
  {cash&&<>
   {loading&&<small role="status">Ψάχνω πιστωτικά του προμηθευτή…</small>}
   {list.map(c=><label key={c.id} className="pos-deduction-row pos-deduction-credit"><span><input type="checkbox" checked={credits.some(x=>x.id===c.id)} disabled={busy} onChange={()=>toggle(c)}/> − Πιστωτικό {c.documentNumber} · {shortDate(c.documentDate)}</span><b>{euro(c.totalGross)}</b></label>)}
   {!draft&&<label className="pos-deduction-photo">{reading?'Διαβάζω το πιστωτικό…':'+ Φωτογραφία πιστωτικού που δεν είναι στη λίστα'}<input type="file" accept="image/*,application/pdf" hidden disabled={busy||reading||loading} onChange={e=>{const f=e.target.files?.[0];e.target.value='';photo(f)}}/></label>}
   {draft&&<div className="pos-deduction-new">
    <label>Ποσό πιστωτικού<input inputMode="decimal" value={draft.amount} onChange={e=>setDraft({...draft,amount:e.target.value})}/></label>
    <label>Αριθμός<input value={draft.number} onChange={e=>setDraft({...draft,number:e.target.value})}/></label>
    <label>Ημερομηνία<input type="date" value={draft.date} onChange={e=>setDraft({...draft,date:e.target.value})}/></label>
    <button type="button" disabled={!(amountOf(draft.amount)>0)||!/\d/.test(draft.number)||!draft.date} onClick={add}>Αφαίρεσέ το</button>
    <button type="button" onClick={()=>setDraft(null)}>Άκυρο</button>
   </div>}
   {error&&<small role="alert">{error}</small>}
  </>}
  {!cash&&<small>Πιστωτικό αφαιρείται εδώ μόνο όταν πληρώνεις με μετρητά από τη βάρδια.</small>}
  <div className="pos-deduction-total" role="status"><span>{cash?'Δίνεις στον πωλητή':'Πληρώνεις'}</span><b>{summary.valid?euro(summary.netCents/100):'Έλεγξε τα ποσά'}</b></div>
 </section>;
}
