import React,{useEffect,useRef,useState} from 'react';

const fields=[
 ['name','Επωνυμία',180],['taxId','ΑΦΜ',30],['email','Email',254,'email'],
 ['phone','Τηλέφωνο',40,'tel'],['address','Διεύθυνση',250],['city','Πόλη',120]
];
const registryFields=fields.filter(([key])=>['name','address','city'].includes(key));
const normalizeGreekTaxId=value=>String(value??'').trim().toUpperCase().replace(/^(EL|GR)\s*/,'').replace(/[\s-]/g,'');

export default function SupplierCreateForm({companyId,title,description,saveSupplier,lookupAfm}){
 const active=useRef(null),pending=useRef(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState('');
 const activeLookup=useRef(null),autofilled=useRef([]);
 const [looking,setLooking]=useState(false),[lookupError,setLookupError]=useState(''),[lookupStatus,setLookupStatus]=useState('');
 const [existingTaxId,setExistingTaxId]=useState('');
 useEffect(()=>()=>{active.current?.abort();active.current=null;activeLookup.current?.abort();activeLookup.current=null},[]);

 function clearLookup(){
  activeLookup.current?.abort();activeLookup.current=null;
  for(const [input,value,previous] of autofilled.current)if(input.value===value)input.value=previous;
  autofilled.current=[];
  setLooking(false);setLookupError('');setLookupStatus('');setExistingTaxId('');
 }

 async function lookup(event){
  if(active.current||activeLookup.current||!lookupAfm)return;
  const form=event.currentTarget.form;
  const taxId=normalizeGreekTaxId(form.elements.taxId.value);
  clearLookup();
  if(!/^\d{9}$/.test(taxId)){
   setLookupError('Γράψε ελληνικό ΑΦΜ με 9 ψηφία.');
   return;
  }
  const before=Object.fromEntries(registryFields.map(([key])=>[key,form.elements[key].value]));
  const controller=new AbortController();
  activeLookup.current=controller;setLooking(true);
  try{
   const result=await lookupAfm(taxId,controller.signal);
   if(controller.signal.aborted||normalizeGreekTaxId(form.elements.taxId.value)!==taxId)return;
   if(result?.existingSupplier?.id){
    setExistingTaxId(taxId);setLookupError('Υπάρχει ήδη καρτέλα προμηθευτή με αυτό το ΑΦΜ.');
    return;
   }
   if(result?.valid!==true||result.source!=='AADE_BASIC_REGISTRY'||result.taxId!==taxId||typeof result.name!=='string'||!result.name.trim())throw Error('Η ΑΑΔΕ δεν επιβεβαίωσε τα στοιχεία για αυτό το ΑΦΜ.');
   for(const [key,,max] of registryFields){
    const value=typeof result[key]==='string'?result[key].trim().slice(0,max):'';
    const input=form.elements[key];
    if(value&&input.value===before[key]){input.value=value;autofilled.current.push([input,value,before[key]])}
   }
   setLookupStatus('Έλεγξε και συμπλήρωσε τα στοιχεία της ΑΑΔΕ πριν από την καταχώριση.');
  }catch(e){if(!controller.signal.aborted)setLookupError(e.message||'Η αναζήτηση στην ΑΑΔΕ απέτυχε.')}
  finally{if(activeLookup.current===controller){activeLookup.current=null;setLooking(false)}}
 }

 async function create(event){
  event.preventDefault();
  if(active.current||activeLookup.current)return;
  const form=event.currentTarget,data=new FormData(form);
  const body=Object.fromEntries(fields.map(([key])=>[key,String(data.get(key)).trim()||null]));
  if(existingTaxId&&normalizeGreekTaxId(body.taxId)===existingTaxId)return;
  const serialized=JSON.stringify(body);
  if(pending.current?.serialized!==serialized)pending.current={serialized,requestId:crypto.randomUUID()};
  const controller=new AbortController();
  active.current=controller;setError('');setSaved('');setBusy(true);
  try{
   const result=await saveSupplier({...body,requestId:pending.current.requestId},controller.signal);
   if(controller.signal.aborted)return;
   if(result?.ok!==true||result.companyId!==companyId||typeof result.supplierId!=='string'||!result.supplierId)throw Error('Δεν επιβεβαιώθηκε η δημιουργία προμηθευτή.');
   pending.current=null;setSaved(body.name);clearLookup();form.reset();
  }catch(e){if(!controller.signal.aborted)setError(e.message||'Η δημιουργία προμηθευτή απέτυχε.')}
  finally{if(!controller.signal.aborted){active.current=null;setBusy(false)}}
 }

 return <section aria-label={title}>
  <h3>{title}</h3>
  {description&&<p>{description}</p>}
  <form onSubmit={create}><fieldset disabled={busy}>
   {fields.map(([key,label,max,type])=><React.Fragment key={key}>
    <label>{label}<input name={key} maxLength={max} type={type||'text'} required={key==='name'} onInput={key==='taxId'&&lookupAfm?clearLookup:undefined}/></label>
    {key==='taxId'&&lookupAfm&&<>
     <button type="button" onClick={lookup} disabled={looking}>Εύρεση με ΑΦΜ στην ΑΑΔΕ</button>
     {lookupError&&<p role="alert">{lookupError}</p>}
     {lookupStatus&&<p role="status">{lookupStatus}</p>}
    </>}
   </React.Fragment>)}
   <button type="submit" disabled={looking||Boolean(existingTaxId)}>Δημιουργία προμηθευτή</button>
  </fieldset></form>
  {error&&<p role="alert">{error}</p>}
  {saved&&<p role="status">Δημιουργήθηκε ο προμηθευτής «{saved}».</p>}
 </section>;
}
