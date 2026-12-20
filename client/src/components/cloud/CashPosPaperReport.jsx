import React,{useEffect,useRef,useState} from 'react';

const labels={NOT_READ:'Αναμονή ανάγνωσης',PENDING:'Ανάγνωση σε εξέλιξη',REQUIRES_REVIEW:'Χρειάζεται έλεγχο',EXTRACTED_UNVERIFIED:'Αναγνώστηκε · προς συμφωνία'};

function CashPaperPhoto({photo}){
  const dialog=useRef(null), viewport=useRef(null);
  const [open,setOpen]=useState(false);
  const [angle,setAngle]=useState(0), [zoom,setZoom]=useState(1);
  const [size,setSize]=useState(null), [area,setArea]=useState(null);
  const src=`data:${photo.mimeType};base64,${photo.data}`;
  function reset(){setAngle(0);setZoom(1);}
  useEffect(()=>{
    if(!open)return;
    const frame=viewport.current;
    const observer=new ResizeObserver(([entry])=>setArea(entry.contentRect));
    observer.observe(frame);
    return ()=>observer.disconnect();
  },[open]);
  const sideways=angle%180!==0;
  const w=size&&(sideways?size.height:size.width);
  const h=size&&(sideways?size.width:size.height);
  const scale=area&&w&&h?Math.min(area.width/w,area.height/h)*zoom:0;
  React.useLayoutEffect(()=>{
    if(!open||!scale)return;
    const frame=viewport.current;
    frame.scrollLeft=(frame.scrollWidth-frame.clientWidth)/2;
    frame.scrollTop=(frame.scrollHeight-frame.clientHeight)/2;
  },[open,angle,scale]);
  const control={minHeight:42,minWidth:44,padding:'6px 12px',border:'1px solid #c5d6e5',borderRadius:8,background:'white',color:'#123756',fontSize:16,cursor:'pointer'};
  return <>
    <button type="button" aria-label={`Μεγέθυνση φωτογραφίας ${photo.filename}`}
      style={{display:'grid',gap:6,justifyItems:'start',maxWidth:'100%',height:'auto',padding:0,border:0,background:'transparent',color:'#123756',cursor:'zoom-in'}}
      onClick={()=>{reset();setOpen(true);dialog.current.showModal();}}>
      <img src={src} alt={photo.filename} loading="lazy"
        onLoad={({currentTarget:img})=>setSize({width:img.naturalWidth,height:img.naturalHeight})}
        style={{maxWidth:'100%',maxHeight:'60vh',objectFit:'contain'}}/>
      <span>Μεγέθυνση και περιστροφή</span>
    </button>
    <dialog ref={dialog} aria-label="Προβολή χειρογράφου" onClose={()=>setOpen(false)}
      onKeyDown={event=>{if(event.key==='Escape')event.stopPropagation();}}
      style={{position:'fixed',inset:0,margin:'auto',width:'96vw',height:'94dvh',maxWidth:'96vw',maxHeight:'94dvh',padding:0,border:0,borderRadius:12,background:'#132a40'}}>
      {open&&<div style={{display:'flex',flexDirection:'column',height:'100%'}}>
        <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'center',gap:6,padding:8,background:'#eef4fa'}}>
          <button type="button" style={control} disabled={zoom<=1} aria-label="Σμίκρυνση" onClick={()=>setZoom(z=>z/1.5)}>−</button>
          <output style={{color:'#123756',minWidth:50,textAlign:'center'}}>{Math.round(zoom*100)}%</output>
          <button type="button" style={control} disabled={zoom>=5} aria-label="Μεγέθυνση" onClick={()=>setZoom(z=>z*1.5)}>+</button>
          <button type="button" style={control} aria-label="Περιστροφή αριστερά" onClick={()=>setAngle(a=>(a+270)%360)}>↶ 90°</button>
          <button type="button" style={control} aria-label="Περιστροφή δεξιά" onClick={()=>setAngle(a=>(a+90)%360)}>↷ 90°</button>
          <button type="button" style={control} onClick={reset}>Επαναφορά</button>
          <button type="button" style={{...control,background:'#123756',color:'white'}} onClick={()=>dialog.current.close()}>Κλείσιμο</button>
        </div>
        <div ref={viewport} tabIndex={0} style={{flex:1,minHeight:0,overflow:'auto',overscrollBehavior:'contain'}}>
          {scale>0&&<div style={{position:'relative',overflow:'hidden',width:w*scale,height:h*scale,minWidth:'100%',minHeight:'100%'}}>
            <img src={src} alt={photo.filename} style={{position:'absolute',top:'50%',left:'50%',maxWidth:'none',maxHeight:'none',
              width:size.width*scale,height:size.height*scale,transform:`translate(-50%, -50%) rotate(${angle}deg)`}}/>
          </div>}
        </div>
      </div>}
    </dialog>
  </>;
}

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
  async function retryPhoto(photo){
    if(staff||busy||photo.retry?.status!=='READY'||!window.confirm('Νέα ανάγνωση της φωτογραφίας με πιθανή χρέωση AI. Επιτρέπεται μία προσπάθεια. Συνέχεια;'))return;
    const id=++sequence.current;
    const current=()=>id===sequence.current&&scope.current.api===api&&scope.current.storeId===storeId&&scope.current.cashDay===cashDay;
    setBusy(true);setError('');
    try{
      await api(`/api/cash-papers/stores/${encodeURIComponent(storeId)}/retry`,{method:'POST',
        body:JSON.stringify({messageId:photo.messageId,checksum:photo.checksum,generation:view.generation,confirmCharge:true})});
      if(!current())return;
      const data=await api(`${path}?cashDay=${encodeURIComponent(cashDay)}`);
      if(current())setView(data.storeId===storeId&&data.cashDay===cashDay?data:null);
    }catch{
      if(current()){setView(null);setError('Δεν επιβεβαιώθηκε το αποτέλεσμα. Πάτησε «Προβολή» για έλεγχο της κατάστασης.');}
    }finally{if(current())setBusy(false);}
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
        <CashPaperPhoto photo={photo}/>
        {!staff&&photo.retry?.status==='REVIEW_PENDING'&&<p>Εκκρεμεί έλεγχος της προηγούμενης χρέωσης AI.
          {photo.retry.reference&&<code style={{display:'block',overflowWrap:'anywhere'}}>{photo.retry.reference}</code>}</p>}
        {!staff&&photo.retry?.status==='MODEL_REQUIRED'&&<p>Απαιτείται ρύθμιση νέου μοντέλου ανάγνωσης AI.</p>}
        {!staff&&photo.retry?.providerAccount&&<p>Η ανάγνωση δεν έγινε γιατί ο λογαριασμός AI της πλατφόρμας δεν είχε υπόλοιπο. Η αποτυχημένη προσπάθεια δεν χρεώθηκε.</p>}
        {!staff&&photo.retry?.status==='READY'&&<button type="button" disabled={busy} onClick={()=>retryPhoto(photo)}>Νέα ανάγνωση AI · πιθανή χρέωση</button>}
        {photo.reading?.retryUsed&&<p>Έχει ήδη ζητηθεί νέα ανάγνωση.</p>}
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
