import React,{useEffect,useRef,useState} from 'react';

const labels={NOT_READ:'Αναμονή ανάγνωσης',PENDING:'Ανάγνωση σε εξέλιξη',REQUIRES_REVIEW:'Χρειάζεται έλεγχο',EXTRACTED_UNVERIFIED:'Αναγνώστηκε · προς συμφωνία'};

export default function CashPosPaperReport({api,storeId,staff=false,standalone=false}){
  const [available,setAvailable]=useState(false),[cashDay,setCashDay]=useState('');
  const [view,setView]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const scope=useRef(null),sequence=useRef(0);
  scope.current={api,storeId,cashDay};
  const base=staff?'/api/backoffice-staff/cash':'/api/cash-papers';
  const path=`${base}/stores/${encodeURIComponent(storeId)}/pos-submission`;
  useEffect(()=>{
    let current=true;
    sequence.current++;setView(null);setBusy(false);setError('');setAvailable(false);
    if(!standalone)api(path).then(result=>{if(current&&result?.storeId===storeId)setAvailable(result.available===true);}).catch(()=>{});
    return()=>{current=false;sequence.current++;};
  },[api,path,storeId,standalone]);
  async function load(event){
    event.preventDefault();
    if(!cashDay||busy)return;
    const id=++sequence.current;
    const current=()=>id===sequence.current&&scope.current.api===api&&scope.current.storeId===storeId&&scope.current.cashDay===cashDay;
    setBusy(true);setError('');setView(null);
    try{
      const data=await api(`${path}?cashDay=${encodeURIComponent(cashDay)}`);
      if(current()&&data.storeId===storeId&&data.cashDay===cashDay)setView(data);
    }catch(err){
      if(current())setError(err.status===404?'Η προβολή φωτογραφιών δεν είναι διαθέσιμη για αυτό το κατάστημα.':err.message||'Δεν φορτώθηκαν οι φωτογραφίες.');
    }finally{
      if(current())setBusy(false);
    }
  }
  if(!standalone&&!available)return null;
  const content=<>
    <form onSubmit={load}>
      <label>Ημερομηνία ταμείου <input type="date" required value={cashDay} onChange={event=>{
        sequence.current++;setView(null);setBusy(false);setError('');setCashDay(event.target.value);
      }}/></label>
      <button type="submit" disabled={!cashDay||busy}>{busy?'Φόρτωση…':'Προβολή'}</button>
    </form>
    {error&&<p role="alert">{error}</p>}
    {view?.storeId===storeId&&view.cashDay===cashDay&&<>
      {view.photos.length===0&&<p>Δεν έχει υποβληθεί φωτογραφία από το POS για αυτή την ημερομηνία.</p>}
      {view.photos.map(photo=><details key={photo.messageId}>
        <summary>{photo.filename} · {labels[photo.reading?.status]||'Χρειάζεται έλεγχο'}</summary>
        <img src={`data:${photo.mimeType};base64,${photo.data}`} alt={photo.filename} loading="lazy"
          style={{maxWidth:'100%',maxHeight:'60vh',objectFit:'contain'}}/>
        {photo.reading?.extraction?.operatorText&&<p>{photo.reading?.extraction.operatorText}</p>}
        {photo.reading?.extraction?.lines?.length>0&&<ul>{photo.reading?.extraction.lines.map((line,index)=>
          <li key={index}>{[line.label,line.timeText,line.amountText,line.requiresReview?'Προς έλεγχο':null].filter(Boolean).join(' · ')}</li>
        )}</ul>}
      </details>)}
    </>}
  </>;
  if(standalone)return <section className="panel cash-paper-photos"><h3>Φωτογραφίες χειρογράφων</h3>{content}</section>;
  return <details className="cash-paper-photos"><summary>Φωτογραφίες χειρογράφων</summary>{content}</details>;
}
