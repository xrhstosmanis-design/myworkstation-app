import React,{useCallback,useEffect,useRef,useState} from 'react';

const BASE='/api/platform/ai-model-test';
const STATUS={RUNNING:'Τρέχει',COMPLETED:'Ολοκληρώθηκε',CANCELLED:'Σταμάτησε',FAILED:'Απέτυχε'};
const percent=(part,whole)=>whole?`${Math.round(part/whole*100)}%`:'—';
const usd=value=>`$${Number(value||0).toFixed(value&&value<.01?4:3)}`;
const cell={border:'1px solid #c9d6e2',padding:'6px 8px',textAlign:'left'};

export default function AiModelTest({api,onClose}){
  const [data,setData]=useState(null),[chosen,setChosen]=useState([]),[sample,setSample]=useState(20),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true);
  const load=useCallback(async signal=>{const value=await api(BASE,{cache:'no-store',signal});if(alive.current)setData(value);return value},[api]);
  useEffect(()=>{
    alive.current=true;const controller=new AbortController();
    load(controller.signal).catch(failure=>{if(alive.current&&!controller.signal.aborted)setError(failure.message)});
    return()=>{alive.current=false;controller.abort()};
  },[load]);
  const running=data?.run?.status==='RUNNING';
  useEffect(()=>{
    if(!running)return;
    const timer=setInterval(()=>{load().catch(failure=>{if(alive.current)setError(failure.message)})},5000);
    return()=>clearInterval(timer);
  },[running,load]);
  const act=async(path,body)=>{
    setBusy(true);setError('');
    try{await api(BASE+path,{method:'POST',body:JSON.stringify(body)});if(alive.current)setConfirmed(false);await load()}
    catch(failure){if(alive.current)setError(failure.message)}
    finally{if(alive.current)setBusy(false)}
  };
  const toggle=id=>setChosen(list=>list.includes(id)?list.filter(value=>value!==id):list.length<(data?.maxModels||3)?[...list,id]:list);
  const run=data?.run;
  return <div role="dialog" aria-modal="true" aria-label="Δοκιμή μοντέλου AI" style={{position:'fixed',inset:0,zIndex:1500,background:'#fff',padding:16,overflow:'auto',color:'#173550'}}>
    <button type="button" onClick={onClose}>Κλείσιμο</button>
    <h1>Δοκιμή μοντέλου AI</h1>
    <p>Διαβάζει ξανά πραγματικά τιμολόγια των τελευταίων 30 ημερών με όποιο μοντέλο διαλέξεις και συγκρίνει το αποτέλεσμα. Δεν αλλάζει τιμολόγια, απόθεμα ή πληρωμές, δεν χρεώνει πελάτες και δεν αλλάζει το μοντέλο που χρησιμοποιούν τα καταστήματα.</p>
    {error&&<p role="alert">{error}</p>}
    {data&&<>
      <p>Μοντέλο των καταστημάτων τώρα: <b>{data.current}</b></p>
      <form onSubmit={event=>{event.preventDefault();act('/start',{models:chosen,sample,costConfirmed:true})}}>
        <fieldset disabled={busy||running}><legend>Μοντέλα (έως {data.maxModels})</legend>
          {data.models.map(model=><label key={model.id} style={{display:'block',padding:'6px 0'}}><input type="checkbox" checked={chosen.includes(model.id)} disabled={!model.available||!chosen.includes(model.id)&&chosen.length>=data.maxModels} onChange={()=>toggle(model.id)}/> {model.label}{!model.available&&<small> · χρειάζεται {model.keyName} στον server</small>}</label>)}
        </fieldset>
        <label>Τιμολόγια <select value={sample} disabled={busy||running} onChange={event=>setSample(Number(event.target.value))}>{data.samples.map(value=><option key={value} value={value}>{value}</option>)}</select></label>
        <label style={{display:'block',padding:'8px 0'}}><input type="checkbox" checked={confirmed} disabled={busy||running} onChange={event=>setConfirmed(event.target.checked)}/> Η δοκιμή χρεώνεται στον δικό μου λογαριασμό στον πάροχο (σταματά περίπου στα ${data.maxUsd}) και στέλνει τις φωτογραφίες των τιμολογίων σε αυτόν.</label>
        <button disabled={busy||running||!confirmed||!chosen.length}>Έναρξη δοκιμής</button>
        {running&&<button type="button" disabled={busy} onClick={()=>act('/cancel',{})}>Διακοπή</button>}
      </form>
    </>}
    {run&&<section aria-label="Αποτελέσματα δοκιμής">
      <h2 role="status">{STATUS[run.status]||run.status} · {run.done} από {run.total} τιμολόγια</h2>
      {run.error&&<p role="alert">{run.error}</p>}
      <div style={{overflowX:'auto'}}><table style={{borderCollapse:'collapse'}}><thead><tr>{['Μοντέλο','Πέρασαν τον έλεγχο','Διάβασε όσα είχαν αποτύχει','Σωστά ποσά γραμμών','Σωστές ποσότητες','Σωστοί κωδικοί','Κόστος ανά τιμολόγιο','Μέσος χρόνος'].map(title=><th key={title} style={cell}>{title}</th>)}</tr></thead>
        <tbody>{run.models.map(model=><tr key={model.id}><td style={cell}>{model.label}</td><td style={cell}>{model.passed} / {model.tested}</td><td style={cell}>{model.recovered} / {model.previouslyFailed}</td><td style={cell}>{percent(model.amounts,model.expected)}</td><td style={cell}>{percent(model.quantities,model.expected)}</td><td style={cell}>{percent(model.codes,model.expected)}</td><td style={cell}>{model.tested?usd(model.usd/model.tested):'—'}</td><td style={cell}>{model.tested?`${Math.round(model.seconds/model.tested)}″`:'—'}</td></tr>)}</tbody></table></div>
      <p><small>Οι γραμμές συγκρίνονται με τα τιμολόγια που είχαν ήδη ολοκληρωθεί. Το κόστος είναι εκτίμηση χωρίς ΦΠΑ. Τα αποτελέσματα χάνονται αν γίνει επανεκκίνηση του server.</small></p>
      <details><summary>Ανά τιμολόγιο ({run.results.length})</summary><ul>{run.results.map(row=><li key={row.model+row.invoice}>{row.documentNumber||row.invoice} · {row.model} · {row.passed?`πέρασε, ${row.read} γραμμές`:`απέτυχε: ${row.error}`}</li>)}</ul></details>
    </section>}
  </div>;
}
