import React,{useEffect,useRef,useState} from 'react';
import {greeceDateInput} from '../../../../shared/greece-time.mjs';
import './operator-activity.css';

const money=value=>Number(value).toLocaleString('el-GR',{style:'currency',currency:'EUR'});
const day=value=>new Date(value).toLocaleDateString('el-GR',{timeZone:'Europe/Athens',weekday:'long',day:'numeric',month:'long',year:'numeric'});
const time=value=>new Date(value).toLocaleTimeString('el-GR',{timeZone:'Europe/Athens',hour:'2-digit',minute:'2-digit',hour12:false});

export default function OperatorActivityPage({api}){
  const [filters,setFilters]=useState(()=>({from:greeceDateInput(new Date(Date.now()-7*86400000)),to:greeceDateInput(new Date()),userId:'',storeId:''}));
  const [applied,setApplied]=useState(filters),[data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const sequence=useRef(0);
  const load=async(next,before)=>{
    const id=++sequence.current;setBusy(true);setError('');
    const query=new URLSearchParams(Object.entries({...next,before}).filter(([,value])=>value));
    try{
      const result=await api(`/api/backoffice-staff/admin/activity?${query}`);
      if(id!==sequence.current)return;
      setData(current=>before&&current?{...result,items:[...current.items,...result.items]}:result);setApplied(next);
    }catch(failure){if(id===sequence.current){setError(failure.message||'Το ιστορικό δεν φορτώθηκε.');if(!before)setData(null)}}
    finally{if(id===sequence.current)setBusy(false)}
  };
  useEffect(()=>{load(filters);return()=>{sequence.current++}},[api]);
  const change=key=>event=>setFilters(current=>({...current,[key]:event.target.value}));
  const days=[];
  for(const item of data?.items||[]){const label=day(item.at);if(days.at(-1)?.label!==label)days.push({label,items:[]});days.at(-1).items.push(item)}
  return <section className="operator-activity" aria-label="Ιστορικό χειριστών">
    <h2>Ποιος έκανε τι</h2>
    <p>Αλλαγές και πληρωμές που έκαναν οι χειριστές του BackOffice.</p>
    <form onSubmit={event=>{event.preventDefault();load(filters)}}>
      <label>Από<input type="date" required value={filters.from} max={filters.to} onChange={change('from')}/></label>
      <label>Έως<input type="date" required value={filters.to} min={filters.from} onChange={change('to')}/></label>
      <label>Χειριστής<select value={filters.userId} onChange={change('userId')}><option value="">Όλοι</option>{(data?.operators||[]).map(row=><option key={row.id} value={row.id}>{row.fullName}</option>)}</select></label>
      <label>Κατάστημα<select value={filters.storeId} onChange={change('storeId')}><option value="">Όλα</option>{(data?.stores||[]).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      <button type="submit" disabled={busy}>{busy?'Φόρτωση…':'Εμφάνιση'}</button>
    </form>
    {error&&<p role="alert">{error}</p>}
    {data&&!data.items.length&&!busy&&<p role="status">Δεν υπάρχουν ενέργειες σε αυτό το διάστημα.</p>}
    {days.map(group=><React.Fragment key={group.label}><h3>{group.label}</h3><ul>{group.items.map(item=><li key={item.id}>
      <time dateTime={item.at}>{time(item.at)}</time>
      <div><b>{item.operator}</b><small>{item.store||'Όλη η εταιρεία'}</small></div>
      <div>{item.label}{item.count>1&&<b> × {item.count}</b>}{item.status==='REQUESTED'&&<em>Ζητήθηκε</em>}{item.status==='REVERSED'&&<em>Ακυρώθηκε</em>}
        <small>{[item.action,item.subject,item.document&&`Αρ. ${item.document}`,item.note].filter(Boolean).join(' · ')}</small></div>
      <strong>{item.amount===null?'':money(item.amount)}</strong>
    </li>)}</ul></React.Fragment>)}
    {data?.nextBefore&&<p><button type="button" disabled={busy} onClick={()=>load(applied,data.nextBefore)}>Παλιότερες ενέργειες</button></p>}
    {data?.items.some(item=>item.status==='REQUESTED')&&<p>«Ζητήθηκε» σημαίνει ότι ο χειριστής έστειλε την αλλαγή. Αν η οθόνη τού έδειξε σφάλμα, δεν έγινε.</p>}
  </section>;
}
