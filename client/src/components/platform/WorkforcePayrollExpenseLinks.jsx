import React,{useEffect,useRef,useState} from "react";
import {Link2} from "lucide-react";
import {formatWorkforceMoney} from "./workforce-v2-ui-utils.js";

const KINDS={ADVANCE:"Προκαταβολή",REST_DAY:"Ρεπό",OVERTIME:"Υπερωρία",PAYROLL:"Μισθός"};
const when=value=>new Date(value).toLocaleString("el-GR",{timeZone:"Europe/Athens",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});

// Till expenses that are really someone's pay. Linking never moves money.
export default function WorkforcePayrollExpenseLinks({base,month,request,onLinked}){
  const [open,setOpen]=useState(false),[data,setData]=useState(null),[draft,setDraft]=useState(null),[onlyFree,setOnlyFree]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const key=`${base}|${month}`,current=useRef(key),sequence=useRef(0);current.current=key;
  const load=async()=>{
    const own=key,turn=++sequence.current;setBusy(true);setError("");setData(null);
    try{const result=await request(`${base}/till-expenses?month=${month}`);if(own===current.current&&turn===sequence.current)setData({...result,key:own})}
    catch(failure){if(own===current.current&&turn===sequence.current)setError(failure.message)}
    finally{if(turn===sequence.current)setBusy(false)}
  };
  useEffect(()=>{setDraft(null);setNotice("");if(open)load();return()=>{sequence.current++}},[open,key,request]);
  const rows=data?.key===key?data.items.filter(item=>!onlyFree||!item.employeeId):[];
  const start=item=>{setNotice("");setError("");setDraft({item,employeeId:item.employeeId||"",month:item.month||month,paymentType:KINDS[item.paymentType]?item.paymentType:"ADVANCE",reason:""})};
  const save=async(event,remove=false)=>{
    event.preventDefault();if(busy)return;
    if(draft.reason.trim().length<3)return setError("Γράψε αιτιολογία τουλάχιστον 3 χαρακτήρων.");
    const own=key;setBusy(true);setError("");
    try{
      const result=await request(`${base}/till-expenses/${encodeURIComponent(draft.item.id)}/link`,{method:"PUT",body:JSON.stringify({employeeId:remove?null:draft.employeeId,expectedEmployeeId:draft.item.employeeId||null,month:draft.month,paymentType:draft.paymentType,reason:draft.reason.trim(),confirmed:true})});
      if(own!==current.current)return;
      setDraft(null);await load();
      if(own!==current.current)return;
      setNotice(result.message);await onLinked?.();
    }catch(failure){if(own===current.current)setError(failure.message)}
    finally{setBusy(false)}
  };
  return <section className="workforce-payroll-links">
    <button type="button" className="secondary" aria-expanded={open} onClick={()=>setOpen(value=>!value)}><Link2/> Σύνδεση εξόδου με μισθοδοσία</button>
    {open&&<>
      <p>Έξοδα από το ταμείο τον μήνα {month}. Διάλεξε σε ποιον εργαζόμενο ανήκει το καθένα. Τα χρήματα του ταμείου δεν αλλάζουν.</p>
      <label className="workforce-payroll-links-filter"><input type="checkbox" checked={onlyFree} onChange={event=>setOnlyFree(event.target.checked)}/> Μόνο όσα δεν έχουν συνδεθεί</label>
      {error&&<div className="platform-alert error" role="alert">{error}</div>}{notice&&<div className="platform-alert success" role="status">{notice}</div>}
      {draft&&<form className="workforce-payroll-rate" onSubmit={save}>
        <b>{formatWorkforceMoney(draft.item.amount)} · {when(draft.item.occurredAt)} · {draft.item.description||"Χωρίς αιτιολογία"}</b>
        <label>Εργαζόμενος<select required value={draft.employeeId} onChange={event=>setDraft({...draft,employeeId:event.target.value})}><option value="">Επίλεξε</option>{(data?.employees||[]).map(row=><option key={row.id} value={row.id}>{row.fullName}{row.active?"":" (ανενεργός)"}</option>)}</select></label>
        <label>Για τον μήνα<input type="month" required value={draft.month} onChange={event=>setDraft({...draft,month:event.target.value})}/></label>
        <label>Είδος<select value={draft.paymentType} onChange={event=>setDraft({...draft,paymentType:event.target.value})}>{Object.entries(KINDS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label>Αιτιολογία<input required minLength="3" maxLength="300" value={draft.reason} onChange={event=>setDraft({...draft,reason:event.target.value})}/></label>
        <button type="submit" disabled={busy||!draft.employeeId}>Αποθήκευση σύνδεσης</button>
        {draft.item.canUnlink&&<button type="button" className="secondary" disabled={busy} onClick={event=>save(event,true)}>Αφαίρεση σύνδεσης</button>}
        <button type="button" className="secondary" disabled={busy} onClick={()=>setDraft(null)}>Ακύρωση</button>
      </form>}
      {busy&&!data?<p role="status">Φόρτωση εξόδων…</p>:<ul>{rows.map(item=><li key={item.id}><div><b>{formatWorkforceMoney(item.amount)}</b> <span>{when(item.occurredAt)} · {item.actorName||"—"}</span><p>{item.description||"Χωρίς αιτιολογία"}</p>{item.employeeId&&<small>{item.employeeName} · {KINDS[item.paymentType]||item.paymentType}{item.month?` · ${item.month}`:""}</small>}</div>{item.locked?<small>Κλειδωμένη περίοδος</small>:<button type="button" className="secondary" disabled={busy} onClick={()=>start(item)}>{item.employeeId?"Αλλαγή":"Σύνδεση"}</button>}</li>)}{data&&!rows.length&&<li>Δεν υπάρχουν έξοδα για σύνδεση.</li>}</ul>}
    </>}
  </section>;
}
