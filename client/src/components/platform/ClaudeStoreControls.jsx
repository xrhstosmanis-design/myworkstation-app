import React,{useEffect,useRef,useState} from "react";

// Super Admin (30/12/2026): τι επιτρέπεται να κάνει το Claude σε αυτό το κατάστημα και πώς το χρησιμοποιούν.
const when=value=>value?new Date(value).toLocaleString("el-GR",{timeZone:"Europe/Athens",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}):"—";
const OUTCOME={OK:"Έγινε",FAILED:"Δεν ολοκληρώθηκε",DENIED:"Δεν επιτράπηκε"};

export default function ClaudeStoreControls({base,request,moduleActive}){
  const [data,setData]=useState(null),[draft,setDraft]=useState([]),[usage,setUsage]=useState(null),[days,setDays]=useState(30),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[saved,setSaved]=useState(false);
  const live=useRef(true),call=useRef(0);
  useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
  const accept=result=>{setData(result);setDraft(result.permissions||[])};
  useEffect(()=>{setData(null);setUsage(null);setError("");request(`${base}/claude`).then(r=>{if(live.current)accept(r)}).catch(e=>{if(live.current)setError(e.message)})},[base]);
  useEffect(()=>{
    if(!open)return;const id=++call.current;setUsage(null);
    request(`${base}/claude/usage?days=${days}`).then(r=>{if(live.current&&id===call.current)setUsage(r)}).catch(e=>{if(live.current&&id===call.current)setError(e.message)});
  },[open,days,base]);
  const toggle=key=>{setSaved(false);setDraft(current=>current.includes(key)?current.filter(k=>k!==key):[...current,key])};
  const save=async()=>{
    setBusy(true);setError("");setSaved(false);
    try{const r=await request(`${base}/claude`,{method:"PUT",body:JSON.stringify({permissions:draft})});if(live.current){accept(r);setSaved(true)}}
    catch(e){if(live.current)setError(e.message)}finally{if(live.current)setBusy(false)}
  };
  const names=Object.fromEntries((data?.catalog||[]).map(p=>[p.key,p.name]));
  const changed=data&&[...draft].sort().join()!==[...(data.permissions||[])].sort().join();
  return <section className="claude-controls" aria-label="Τι επιτρέπεται στο Claude">
    <h3>Τι επιτρέπεται στο Claude</h3>
    <p>Ό,τι είναι κλειστό το αρνείται το MyWorkStation, ό,τι κι αν ζητήσει ο πελάτης.{!moduleActive&&" Θα ισχύσει όταν ενεργοποιηθεί το module."}</p>
    {error&&<div className="platform-alert error" role="alert">{error}</div>}
    {!data&&!error&&<p role="status">Φόρτωση…</p>}
    {data&&<><div className="claude-switches">{data.catalog.map(p=><label key={p.key} className={draft.includes(p.key)?"on":""}>
      <input type="checkbox" role="switch" checked={draft.includes(p.key)} onChange={()=>toggle(p.key)}/><span><b>{p.name}</b><small>{p.description}</small></span></label>)}</div>
    <div className="claude-actions"><button type="button" onClick={save} disabled={busy||!changed}>{busy?"Αποθήκευση…":"Αποθήκευση διακοπτών"}</button>{saved&&!changed&&<span role="status">Αποθηκεύτηκε.</span>}</div></>}
    <details open={open} onToggle={e=>setOpen(e.currentTarget.open)}><summary>Αναφορά χρήσης του Claude</summary>
      <label className="claude-days">Διάστημα<select value={days} onChange={e=>setDays(Number(e.target.value))}><option value={7}>7 ημέρες</option><option value={30}>30 ημέρες</option><option value={90}>90 ημέρες</option></select></label>
      {!usage&&<p role="status">Φόρτωση…</p>}
      {usage&&<>
        {usage.attention.length>0&&<div className="claude-attention"><b>Θέλει προσοχή</b><ul>{usage.attention.map((a,i)=><li key={i}><b>{a.userName||"Χρήστης"}:</b> {a.text}</li>)}</ul></div>}
        {usage.users.length?<div className="claude-table"><table><thead><tr><th>Χρήστης</th><th>Αναφορές</th><th>Αλλαγές</th><th>Δεν επιτράπηκαν</th><th>Όροι</th><th>Τελευταία χρήση</th></tr></thead>
          <tbody>{usage.users.map(u=><tr key={u.userId}><td>{u.userName||"—"}</td><td>{u.reads}</td><td>{u.actions}</td><td className={u.denied?"bad":""}>{u.denied}</td><td>{u.termsAccepted?"Ναι":"Όχι"}</td><td>{when(u.lastAt)}</td></tr>)}</tbody></table></div>:<p>Δεν υπάρχει χρήση σε αυτό το διάστημα.</p>}
        {usage.events.length>0&&<><h4>Αλλαγές και αρνήσεις</h4><div className="claude-table"><table><thead><tr><th>Πότε</th><th>Χρήστης</th><th>Ομάδα</th><th>Αποτέλεσμα</th></tr></thead>
          <tbody>{usage.events.map((e,i)=><tr key={i}><td>{when(e.at)}</td><td>{e.userName||"—"}</td><td>{names[e.permission]||"Άγνωστη ενέργεια"}</td><td className={e.outcome==="DENIED"?"bad":""}>{OUTCOME[e.outcome]||e.outcome}</td></tr>)}</tbody></table></div></>}
        <small>{usage.note}</small>
      </>}
    </details>
  </section>;
}
