import React,{useEffect,useRef,useState} from 'react';

const maxBytes=3*1024*1024;
const readPhoto=file=>new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onerror=()=>reject(new Error('Δεν άνοιξε η φωτογραφία.'));
  reader.onload=()=>resolve({filename:file.name,mimeType:file.type,data:String(reader.result).split(',',2)[1]});
  reader.readAsDataURL(file);
});

export default function PosCashPaperSubmission({api,store,initial,onClose,onSubmitted}){
  const [files,setFiles]=useState([]),[status,setStatus]=useState(initial),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const dialog=useRef(null),active=useRef(false),running=useRef(false);
  useEffect(()=>{
    active.current=true;
    const element=dialog.current;
    element?.showModal();
    return()=>{active.current=false;element?.close();};
  },[]);
  const submit=async event=>{
    event.preventDefault();
    if(running.current||status.submitted||!files.length)return;
    if(files.length>3||files.reduce((total,file)=>total+file.size,0)>maxBytes){
      setError('Επίλεξε έως τρεις φωτογραφίες, συνολικά έως 3 MB.');
      return;
    }
    running.current=true;
    setBusy(true);
    setError('');
    try{
      const photos=await Promise.all(files.map(readPhoto));
      if(!active.current)return;
      const result=await api(`/api/store-pos/stores/${encodeURIComponent(store.id)}/cash-papers`,{method:'POST',
        body:JSON.stringify({cashDay:initial.cashDay,generation:initial.generation,photos})});
      if(!active.current)return;
      if(result?.storeId!==store.id||result.cashDay!==initial.cashDay||result.generation!==initial.generation||!result.submitted){
        throw new Error('Δεν επιβεβαιώθηκε η υποβολή.');
      }
      setStatus(result);onSubmitted(result);
    }catch(err){
      if(active.current)setError(err.message||'Δεν επιβεβαιώθηκε η υποβολή. Ανανέωσε πριν ξαναδοκιμάσεις.');
    }finally{
      running.current=false;
      if(active.current)setBusy(false);
    }
  };
  return <dialog ref={dialog} aria-labelledby="pos-cash-paper-title" onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <h3 id="pos-cash-paper-title">Χειρόγραφα ημέρας</h3>
    <p>{store.name} · {initial.cashDay}</p>
    {status.submitted?<p role="status">{status.reading?.every(value=>value==='EXTRACTED_UNVERIFIED')
      ?'Οι φωτογραφίες καταχωρίστηκαν. Ο Έλεγχος Ταμείων εμφανίζει την ανάγνωση προς συμφωνία.'
      :'Οι φωτογραφίες καταχωρίστηκαν. Η ανάγνωση εκκρεμεί ή χρειάζεται έλεγχο στο BackOffice.'}</p>:
      <form onSubmit={submit}>
        <label>Φωτογραφίες <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy}
          onChange={event=>setFiles(Array.from(event.target.files||[]))}/></label>
        <p>Έως τρεις φωτογραφίες, συνολικά έως 3 MB.</p>
        <button type="submit" disabled={busy||!files.length}>{busy?'Υποβολή…':'Ολοκλήρωση υποβολής'}</button>
      </form>}
    {error&&<p role="alert">{error}</p>}
    <button type="button" disabled={busy} onClick={onClose}>Κλείσιμο</button>
  </dialog>;
}
