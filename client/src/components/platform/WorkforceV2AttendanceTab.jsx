import {printStaffAttendance} from "./staff-attendance-print.mjs";
import {buildStaffAttendanceCsv,attendanceStatusLabel} from "./staff-attendance-csv.mjs";
import {greeceDateInput} from "../../../../shared/greece-time.mjs";
import React,{useEffect,useMemo,useRef,useState} from "react";
import {CalendarDays,Clock3,LogIn,LogOut,RefreshCw,ShieldCheck,Timer,UsersRound} from "lucide-react";

const today=()=>greeceDateInput(new Date());
const duration=value=>{const total=Number(value||0),hours=Math.floor(total/60),minutes=total%60;return `${hours}ω ${minutes}λ`};
const difference=value=>value===null||value===undefined?"—":`${value>0?"+":value<0?"−":""}${duration(Math.abs(value))}`;
const money=value=>value===null||value===undefined?"—":new Intl.NumberFormat("el-GR",{style:"currency",currency:"EUR"}).format(Number(value));
const time=value=>value?new Intl.DateTimeFormat("el-GR",{...({hour:"2-digit",minute:"2-digit"}),timeZone:"Europe/Athens",hour12:false}).format(new Date(value)):"—";

export default function WorkforceV2AttendanceTab({company,store,request:sendRequest,readOnly=false,canExport=false,canPrint=false,canClock=false,canCorrect=false,canApproveReview=false,canApproveOvertime=false}){
  const base=`/api/platform/store-modules/companies/${company.id}/stores/${store.id}/workforce-v2`;
  const allowedActions={"correct-hours":canCorrect,reassign:canCorrect,"approve-review":canApproveReview,"approve-over-8-hours":canApproveOvertime};
  const request=(path,options={})=>{
    if(readOnly&&String(options.method||"GET").toUpperCase()!=="GET"){
      const parts=path.startsWith(base+"/attendance/")?path.slice((base+"/attendance/").length).split("/"):[];
      const clockAllowed=parts.length===1&&parts[0]==="clock"&&canClock;
      const reviewAllowed=parts.length===2&&Object.hasOwn(allowedActions,parts[1])&&allowedActions[parts[1]];
      if(options.method!=="POST"||(!clockAllowed&&!reviewAllowed))return Promise.reject(Error("Δεν υπάρχει δικαίωμα για την ενέργεια."));
    }
    return sendRequest(path,options);
  };
  const [date,setDate]=useState(today()),[storedData,setData]=useState(null),[employeeId,setEmployeeId]=useState(""),[approvalSessionId,setApprovalSessionId]=useState(""),[correctedHours,setCorrectedHours]=useState(""),[correctedExtraMinutes,setCorrectedExtraMinutes]=useState("0"),[note,setNote]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[dialog,setDialog]=useState(null),[reason,setReason]=useState(""),[newEmployeeId,setNewEmployeeId]=useState("");
  const sequence=useRef(0),currentScope=useRef(""),dialogRevision=useRef(null);
  const scope=JSON.stringify([company.id,store.id,date,readOnly]);currentScope.current=scope;
  const [loadedScope,setLoadedScope]=useState(null);
  const data=loadedScope?.scope===scope&&loadedScope.sendRequest===sendRequest?storedData:null;
  const mayClock=!readOnly||canClock;
  const mayCorrect=readOnly?canCorrect:data?.canApprove;
  const mayApproveReview=readOnly?canApproveReview:data?.canApprove;
  const mayApproveOvertime=readOnly?canApproveOvertime:data?.canApprove;
  const openByEmployee=useMemo(()=>new Set((data?.items||[]).filter(item=>item.status==="OPEN").map(item=>item.employee.id)),[data]);
  const load=async({keepNotice=false}={})=>{
    const current=++sequence.current,own=scope;
    setData(null);setLoadedScope(null);setBusy(true);setError("");if(!keepNotice)setNotice("");
    try{
      const result=await request(`${base}/attendance?date=${date}`);
      if(current!==sequence.current||own!==currentScope.current)return;
      if(readOnly&&(result?.companyId!==company.id||result.storeId!==store.id||result.date!==date||!Array.isArray(result.items)))throw Error("Δεν επιβεβαιώθηκε το κατάστημα και η ημέρα παρουσιών.");
      setData(result);setLoadedScope({scope:own,sendRequest});
    }catch(e){if(current===sequence.current&&own===currentScope.current)setError(e.message)}
    finally{if(current===sequence.current&&own===currentScope.current)setBusy(false)}
  };
  useEffect(()=>{setDialog(null);load();return()=>{sequence.current++}},[company.id,store.id,date,readOnly,sendRequest]);
  const ask=eventType=>{
    if(!employeeId||!data?.employees.some(item=>item.id===employeeId))return setError("Επίλεξε εργαζόμενο.");
    const open=data.items.find(item=>item.employee.id===employeeId&&item.status==="OPEN");
    if(readOnly&&eventType==="OUT"&&!open)return setError("Δεν υπάρχει ανοιχτή παρουσία στην επιλεγμένη ημέρα.");
    dialogRevision.current={scope,employeeId,expectedSessionId:open?.id};
    setReason("");setDialog(eventType);
  };
  const clock=async()=>{const value=reason.trim(),workedMinutes=Number(correctedHours)*60+Number(correctedExtraMinutes);if(value.length<3)return setError("Γράψε αιτιολογία τουλάχιστον 3 χαρακτήρων.");if(dialog==="REASSIGN"&&!newEmployeeId)return setError("Επίλεξε ποιος δούλεψε τη βάρδια.");if(dialog==="CORRECT"&&(!Number.isInteger(Number(correctedHours))||!Number.isInteger(Number(correctedExtraMinutes))||Number(correctedHours)<0||Number(correctedHours)>24||Number(correctedExtraMinutes)<0||Number(correctedExtraMinutes)>59||workedMinutes<1||workedMinutes>1440))return setError("Συμπλήρωσε πραγματικές ώρες και λεπτά (έως 24 ώρες).");const expectedUpdatedAt=readOnly&&dialogRevision.current?.scope===scope?dialogRevision.current.updatedAt:undefined;
  const clockEvent=dialog==="IN"||dialog==="OUT";
  const clockTarget=dialogRevision.current;
  if(clockEvent&&(!mayClock||clockTarget?.scope!==scope))return setError("Ανανέωσε τις παρουσίες πριν συνεχίσεις.");
  if(readOnly&&!clockEvent&&!expectedUpdatedAt)return setError("Ανανέωσε τις παρουσίες πριν συνεχίσεις.");
  setBusy(true);setError("");try{if(dialog==="APPROVE"||dialog==="REVIEW")await request(`${base}/attendance/${approvalSessionId}/${dialog==="APPROVE"?"approve-over-8-hours":"approve-review"}`,{method:"POST",body:JSON.stringify({confirmed:true,reason:value,expectedUpdatedAt})});else if(dialog==="REASSIGN")await request(`${base}/attendance/${approvalSessionId}/reassign`,{method:"POST",body:JSON.stringify({confirmed:true,reason:value,employeeId:newEmployeeId,expectedUpdatedAt})});else if(dialog==="CORRECT")await request(`${base}/attendance/${approvalSessionId}/correct-hours`,{method:"POST",body:JSON.stringify({confirmed:true,reason:value,workedMinutes,expectedUpdatedAt})});else await request(`${base}/attendance/clock`,{method:"POST",body:JSON.stringify({employeeId:clockTarget.employeeId,eventType:dialog,note:note.trim()||null,confirmed:true,reason:value,...(readOnly&&dialog==="OUT"?{expectedSessionId:clockTarget.expectedSessionId}:{})})});setNotice(dialog==="IN"?"Καταχωρίστηκε έναρξη παρουσίας.":dialog==="OUT"?"Καταχωρίστηκε λήξη παρουσίας και οι πραγματικές ώρες.":dialog==="CORRECT"?"Οι ώρες διορθώθηκαν· απαιτείται έγκριση πριν από τη μισθοδοσία.":dialog==="REASSIGN"?"Η παρουσία πέρασε στον σωστό εργαζόμενο.":"Η παρουσία εγκρίθηκε.");setDialog(null);setApprovalSessionId("");setReason("");setNote("");await load({keepNotice:true});}catch(e){setError(e.message)}finally{setBusy(false)}};
  const askApproval=(sessionId,type="APPROVE")=>{dialogRevision.current={scope,updatedAt:data?.items.find(item=>item.id===sessionId)?.updatedAt};setApprovalSessionId(sessionId);setReason("");setDialog(type)};
  const askCorrection=item=>{dialogRevision.current={scope,updatedAt:item.updatedAt};setApprovalSessionId(item.id);setCorrectedHours(String(Math.floor(item.workedMinutes/60)));setCorrectedExtraMinutes(String(item.workedMinutes%60));setReason("");setDialog("CORRECT")};
  const exportCsv=()=>{
    if(!canExport||busy||!data?.items?.length)return;
    const url=URL.createObjectURL(new Blob([buildStaffAttendanceCsv(date,data.items)],{type:"text/csv;charset=utf-8"}));
    const link=document.createElement("a");
    link.href=url;
    link.download=`parousies-${date}.csv`;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const printAttendance=()=>{
    if(!canPrint||busy||!data?.items?.length)return;
    if(!printStaffAttendance(window,store.name,date,data.items)){
      setError("Δεν άνοιξε η εκτύπωση. Έλεγξε αν επιτρέπονται τα αναδυόμενα παράθυρα.");
    }
  };
  const summary=data?.summary||{open:0,closed:0,workedMinutes:0,workedAmount:0,scheduledMinutes:0,varianceMinutes:0,scheduledSessions:0,review:0};
  return <section className="workforce-v2-tab workforce-attendance-workspace">
    <div className="workforce-v2-section-title"><div><h3><Clock3/> Παρουσίες και κάρτα εργασίας</h3><p>Ελεγχόμενη καταχώριση έναρξης/λήξης, πραγματικές ώρες και σύγκριση μόνο με δημοσιευμένο πρόγραμμα.</p></div><button className="secondary" onClick={()=>load()} disabled={busy}><RefreshCw/> Ανανέωση</button>{canExport&&<button type="button" className="secondary" onClick={exportCsv} disabled={busy||!data?.items?.length}>Εξαγωγή παρουσιών CSV</button>}{canPrint&&<button type="button" className="secondary" onClick={printAttendance} disabled={busy||!data?.items?.length}>Εκτύπωση παρουσιών</button>}</div>
    {error&&<div className="platform-alert error" role="alert">{error}</div>}{notice&&<div className="platform-alert success">{notice}</div>}
    {dialog&&<div className="workforce-reason-backdrop" role="dialog" aria-modal="true" aria-label="Αιτιολογία καταχώρισης παρουσίας"><div className="workforce-reason-dialog"><h4>{dialog==="IN"?"Έναρξη παρουσίας":dialog==="OUT"?"Λήξη παρουσίας":dialog==="CORRECT"?"Διόρθωση πραγματικών ωρών":dialog==="REASSIGN"?"Άλλος δούλεψε αυτή τη βάρδια":dialog==="REVIEW"?"Έγκριση παρουσίας":"Έγκριση υπέρβασης 8 ωρών"}</h4><p>{dialog==="REASSIGN"?"Οι ώρες περνούν στη μισθοδοσία του εργαζομένου που θα επιλέξεις. Οι πωλήσεις και το ταμείο μένουν στον χειριστή που ήταν συνδεδεμένος.":dialog==="CORRECT"?"Για ξεχασμένο κλείσιμο βάλε τις πραγματικές ώρες και λεπτά (π.χ. 15 ώρες και 0 λεπτά). Η αρχική εγγραφή διατηρείται στο Audit και η διόρθωση απαιτεί νέα έγκριση.":dialog==="APPROVE"||dialog==="REVIEW"?"Η έγκριση καταγράφεται στο Audit Workforce και αλλάζει την προεπισκόπηση μισθοδοσίας.":"Η χειροκίνητη κάρτα καταχωρίζεται με την τρέχουσα ώρα και καταγράφεται στο ιστορικό προσωπικού."}</p>{dialog==="REASSIGN"&&<label>Ποιος δούλεψε<select value={newEmployeeId} onChange={event=>setNewEmployeeId(event.target.value)}><option value="">Επίλεξε εργαζόμενο</option>{(data?.employees||[]).filter(item=>item.id!==data.items.find(row=>row.id===approvalSessionId)?.employee.id).map(item=><option key={item.id} value={item.id}>{item.fullName}</option>)}</select></label>}{dialog==="CORRECT"&&<><label>Πραγματικές ώρες<input type="number" min="0" max="24" step="1" value={correctedHours} onChange={event=>setCorrectedHours(event.target.value)}/></label><label>Επιπλέον λεπτά<input type="number" min="0" max="59" step="1" value={correctedExtraMinutes} onChange={event=>setCorrectedExtraMinutes(event.target.value)}/></label></>}<label>Υποχρεωτική αιτιολογία<textarea autoFocus value={reason} onChange={event=>setReason(event.target.value)} placeholder="Γράψε την αιτιολογία της καταχώρισης"/></label><div><button className="secondary" onClick={()=>setDialog(null)}>Ακύρωση</button><button className="primary" onClick={clock} disabled={busy}>Επιβεβαίωση</button></div></div></div>}
    <div className="workforce-attendance-control"><label>Ημερομηνία<input type="date" value={date} onChange={event=>setDate(event.target.value)}/></label>{mayClock&&<><label>Εργαζόμενος<select value={employeeId} onChange={event=>setEmployeeId(event.target.value)}><option value="">Επίλεξε εργαζόμενο</option>{(data?.employees||[]).map(item=><option key={item.id} value={item.id}>{item.fullName}{openByEmployee.has(item.id)?" · ανοιχτή παρουσία":""}</option>)}</select></label><label>Παρατήρηση<input value={note} onChange={event=>setNote(event.target.value)} placeholder="προαιρετική"/></label><button onClick={()=>ask("IN")} disabled={busy}><LogIn/> Έναρξη</button><button className="secondary" onClick={()=>ask("OUT")} disabled={busy}><LogOut/> Λήξη</button></>}</div>
    <div className="workforce-attendance-metrics"><article><UsersRound/><div><small>Ανοιχτές παρουσίες</small><b>{summary.open}</b></div></article><article><ShieldCheck/><div><small>Ολοκληρωμένες</small><b>{summary.closed}</b></div></article><article><Timer/><div><small>Προγραμματισμένες ώρες</small><b>{duration(summary.scheduledMinutes)}</b></div></article><article><Timer/><div><small>Πραγματικές ώρες</small><b>{duration(summary.workedMinutes)}</b></div></article><article><CalendarDays/><div><small>Απόκλιση προγράμματος</small><b>{difference(summary.varianceMinutes)}</b></div></article>{!readOnly&&<article><CalendarDays/><div><small>Αξία πραγματικών ωρών</small><b>{money(summary.workedAmount)}</b></div></article>}<article><CalendarDays/><div><small>Χρειάζονται έλεγχο</small><b>{summary.review}</b></div></article></div>
    <div className="workforce-attendance-list">{data?.items?.length?data.items.map(item=><article key={item.id} className={["NEEDS_REVIEW","NEEDS_APPROVAL"].includes(item.status)?"needs-review":""}><div><b>{item.employee.fullName}</b><span>{item.assignment?`${item.assignment.shiftTemplate.name} · ${item.assignment.shiftTemplate.startTime}–${item.assignment.shiftTemplate.endTime}`:"Χωρίς δημοσιευμένη βάρδια"}</span></div><div><small>Έναρξη</small><b>{time(item.startedAt)}</b></div><div><small>Λήξη</small><b>{time(item.endedAt)}</b></div><div><small>Πρόγραμμα</small><b>{item.scheduledMinutes===null?"—":duration(item.scheduledMinutes)}</b></div><div><small>Πραγματικές ώρες</small><b>{duration(item.workedMinutes)}</b></div><div><small>Απόκλιση</small><b>{difference(item.varianceMinutes)}</b></div>{!readOnly&&<><div><small>Ωρομίσθιο</small><b>{money(item.hourlyRate)}</b></div><div><small>Αξία ωρών</small><b>{money(item.workedAmount)}</b></div></>}<div><small>Κατάσταση</small><b>{attendanceStatusLabel(item.status)}</b></div>{["OPEN","NEEDS_REVIEW","NEEDS_APPROVAL"].includes(item.status)&&mayCorrect?<button className="secondary" onClick={()=>askCorrection(item)} disabled={busy}>Διόρθωση ωρών</button>:null}{item.status!=="OPEN"&&item.endedAt&&mayCorrect?<button className="secondary" onClick={()=>{setNewEmployeeId("");askApproval(item.id,"REASSIGN")}} disabled={busy}>Άλλος δούλεψε</button>:null}{item.status==="NEEDS_REVIEW"&&mayApproveReview?<button onClick={()=>askApproval(item.id,"REVIEW")} disabled={busy}><ShieldCheck/> Έγκριση ελέγχου</button>:null}{item.status==="NEEDS_APPROVAL"&&mayApproveOvertime?<button onClick={()=>askApproval(item.id)} disabled={busy}><ShieldCheck/> Έγκριση 8+ ωρών</button>:null}{item.issues?.length?<p>{item.issues.map(issue=>issue.message).join(" ")}</p>:null}</article>):<div className="workforce-empty">Δεν υπάρχουν παρουσίες για την επιλεγμένη ημέρα.</div>}</div>
  </section>;
}
