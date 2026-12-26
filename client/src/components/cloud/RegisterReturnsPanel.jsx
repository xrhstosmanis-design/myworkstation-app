import React,{useEffect,useRef,useState} from "react";
import "./register-returns.css";

const money=value=>Number(value||0).toLocaleString("el-GR",{style:"currency",currency:"EUR"});
const date=value=>value?value.split("-").reverse().join("/"):"—";
const time=value=>new Date(value).toLocaleString("el-GR",{timeZone:"Europe/Athens",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Athens"}).format(new Date());
const methods={CASH:"Μετρητά",CARD:"Κάρτα",IRIS:"IRIS"};
const settledAs={REGISTER:"Παραστατικό ταμειακής",ACCOUNTANT:"Τακτοποίηση από λογιστή"};
const reportStatus={SENT:"στάλθηκε",FAILED:"δεν στάλθηκε",UNCONFIRMED:"δεν επιβεβαιώθηκε",SENDING:"δεν επιβεβαιώθηκε"};
const emptyForm=()=>({method:"REGISTER",documentNumber:"",documentDate:today(),note:""});

function Details({row}){
  return <span><b>{money(row.amount)} · {methods[row.paymentMethod]||"—"}</b> {time(row.occurredAt)}{row.terminalPos?` · ${row.terminalPos}`:""}
    <small>{row.items||"Χωρίς είδη"}</small>
    <small>{[row.reason,row.actorName,row.reportedAt?`στάλθηκε στον λογιστή ${time(row.reportedAt)}`:null,row.original?`αρχική απόδειξη ${time(row.original.occurredAt)}, ${money(row.original.total)}`:"χωρίς αρχική απόδειξη"].filter(Boolean).join(" · ")}</small></span>;
}

// The weekly file for the accountant. Sending never settles anything.
function AccountantReport({report,openCount,busy,onSave,onSend,onDownload,onSelect,stillOpen}){
  const [email,setEmail]=useState(report.email),[weekly,setWeekly]=useState(report.weekly);
  useEffect(()=>{setEmail(report.email);setWeekly(report.weekly)},[report.email,report.weekly]);
  const changed=email.trim().toLowerCase()!==report.email||weekly!==report.weekly;
  return <details><summary>Αρχείο για τον λογιστή{report.weekly?" · κάθε Δευτέρα":""}</summary>
    <p>Excel με όλες τις ανοιχτές επιστροφές, είδη και ΦΠΑ. Η αποστολή δεν τις κλείνει: όταν ο λογιστής απαντήσει, πατάς «Τακτοποιήθηκε».</p>
    <form className="register-returns-report" onSubmit={event=>{event.preventDefault();onSave({email:email.trim(),weekly})}}>
      <label>Email λογιστή<input type="email" value={email} onChange={event=>setEmail(event.target.value)} maxLength={254} required={weekly} disabled={busy}/></label>
      <label className="register-returns-weekly"><input type="checkbox" checked={weekly} onChange={event=>setWeekly(event.target.checked)} disabled={busy}/><span>Αυτόματα κάθε Δευτέρα στις 08:00, για όσες είναι ανοιχτές έως την Κυριακή</span></label>
      <button disabled={busy||!changed}>Αποθήκευση</button>
    </form>
    <div className="register-returns-actions"><button type="button" disabled={busy||!openCount} onClick={onDownload}>Κατέβασμα Excel</button><button type="button" disabled={busy||!openCount||changed||!report.email} onClick={onSend}>Αποστολή τώρα</button></div>
    {report.sent.map(item=>{const open=stillOpen(item);return <div className="register-returns-row" key={item.id}><span><b>{time(item.createdAt)} · {reportStatus[item.status]||item.status}</b><small>{item.email} · Επιστροφές: {item.count}, σύνολο {money(item.total)} · {item.actorName}</small></span>
      {item.status==="SENT"&&open.length>0&&<button type="button" disabled={busy} onClick={()=>onSelect(open)}>Επιλογή {open.length} ανοιχτών</button>}</div>})}
  </details>;
}

export default function RegisterReturnsPanel({api,storeId,from,to}){
  const [data,setData]=useState(null),[error,setError]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  const [selected,setSelected]=useState([]),[form,setForm]=useState(emptyForm),[listOpen,setListOpen]=useState(false);
  const sequence=useRef(0),apiRef=useRef(api);apiRef.current=api;
  const base=`/api/cash/stores/${encodeURIComponent(storeId)}/register-returns`;
  const load=async()=>{
    const current=++sequence.current;
    try{
      const value=await apiRef.current(`${base}?${new URLSearchParams({from,to})}`);
      if(current!==sequence.current)return;
      if(value?.storeId!==storeId)throw new Error("Η απάντηση δεν αφορά το επιλεγμένο κατάστημα.");
      setData(value);setSelected(ids=>ids.filter(id=>value.rows.some(row=>row.id===id)));
    }catch(err){if(current===sequence.current)setError(err.message||"Δεν φορτώθηκαν οι επιστροφές.")}
  };
  useEffect(()=>{setData(null);setError("");setMessage("");if(from&&to)load();return()=>{sequence.current++}},[storeId,from,to]);
  const send=async(path,body,done)=>{
    if(busy)return;
    const current=sequence.current;setBusy(true);setError("");setMessage("");
    try{
      await apiRef.current(`${base}/${path}`,{method:"POST",body:JSON.stringify(body)});
      if(current!==sequence.current)return;
      setMessage(done);if(path==="settle"){setSelected([]);setForm(emptyForm())}
    }catch(err){if(current===sequence.current)setError(err.message||"Δεν επιβεβαιώθηκε η καταχώριση. Έλεγξε τη λίστα.")}
    finally{setBusy(false)}
    if(current===sequence.current)await load();
  };
  const download=async()=>{
    if(busy)return;
    const current=sequence.current;setBusy(true);setError("");setMessage("");
    try{
      const file=await apiRef.current(`${base}/file`);
      if(current!==sequence.current)return;
      if(file?.storeId!==storeId)throw new Error("Το αρχείο δεν αφορά το επιλεγμένο κατάστημα.");
      const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data),char=>char.charCodeAt(0))],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
      const link=document.createElement("a");link.href=url;link.download=file.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch(err){if(current===sequence.current)setError(err.message||"Δεν δημιουργήθηκε το αρχείο.")}finally{setBusy(false)}
  };
  const sendReport=()=>{if(window.confirm(`Να σταλούν οι ανοιχτές επιστροφές στο ${data.report.email};\nΕπιστροφές: ${data.open.count}, σύνολο ${money(data.open.total)}.`))send("send",{requestId:crypto.randomUUID()},`Το αρχείο στάλθηκε στο ${data.report.email}.`)};
  const total=(data?.rows||[]).filter(row=>selected.includes(row.id)).reduce((sum,row)=>sum+Math.round(row.amount*100),0)/100;
  const settle=event=>{
    event.preventDefault();
    if(!window.confirm(`Να σημειωθούν ως τακτοποιημένες; Επιστροφές: ${selected.length}, σύνολο ${money(total)}.\nΔεν αλλάζουν χρήματα, βάρδιες ή αποθήκη και δεν στέλνεται τίποτα στην ταμειακή.`))return;
    send("settle",{saleIds:selected,...form},`Τακτοποιήθηκαν. Επιστροφές: ${selected.length}, σύνολο ${money(total)}.`);
  };
  const reopen=row=>{
    const note=window.prompt(`Γιατί ανοίγει ξανά η επιστροφή ${money(row.amount)};`);
    if(note?.trim())send("reopen",{saleIds:[row.id],note:note.trim()},"Η επιστροφή άνοιξε ξανά.");
  };
  if(!data)return error?<section className="register-returns"><h4>Επιστροφές εκτός ταμειακής</h4><p role="alert">{error}</p></section>:null;
  if(!data.open.count&&!data.days.length&&!error&&!message)return null;
  const change=key=>event=>setForm(old=>({...old,[key]:event.target.value}));
  const selectable=data.rows.map(row=>row.id);
  return <section className="register-returns" aria-label="Επιστροφές εκτός ταμειακής">
    <h4>Επιστροφές εκτός ταμειακής</h4>
    <p>Το POS κατέγραψε την επιστροφή, αλλά στην ταμειακή έμεινε η αρχική απόδειξη. Γι’ αυτό το Ζ βγαίνει μεγαλύτερο.</p>
    <p className="register-returns-open"><b>{data.open.count?`Ανοιχτές: ${data.open.count} · ${money(data.open.total)}`:"Δεν υπάρχουν ανοιχτές επιστροφές."}</b>{data.open.oldest?` · η παλαιότερη ${date(data.open.oldest)}`:""}</p>
    {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {data.days.length>0&&<><h5>Πόσο αναμένεται να διαφέρει το Ζ</h5><ul>{data.days.map(entry=><li key={`${entry.day}-${entry.terminalPos}`}>
      <b>{date(entry.day)}{entry.terminalPos?` · ${entry.terminalPos}`:""}: {entry.zDifference?`Ζ μεγαλύτερο κατά ${money(entry.zDifference)}`:"χωρίς διαφορά"}</b>
      <small>Επιστροφές: {entry.count}, σύνολο {money(entry.total)} ({Object.entries(entry.methods).filter(([,value])=>value).map(([key,value])=>`${methods[key]} ${money(value)}`).join(", ")}){entry.withoutOriginal?` · τα ${money(entry.withoutOriginal)} είναι χωρίς αρχική απόδειξη και μετράνε μόνο αν είχε κοπεί`:""}</small>
    </li>)}</ul></>}
    {data.rows.length>0&&<details open={listOpen} onToggle={event=>setListOpen(event.currentTarget.open)}><summary>Ανοιχτές επιστροφές ({data.open.count})</summary>
      {data.open.count>data.rows.length&&<p>Εμφανίζονται οι {data.rows.length} πιο πρόσφατες.</p>}
      {data.canSettle&&<label className="register-returns-row"><input type="checkbox" disabled={busy} checked={selectable.length>0&&selectable.every(id=>selected.includes(id))} onChange={event=>setSelected(event.target.checked?selectable:[])}/><span>Επιλογή όλων</span></label>}
      {data.rows.map(row=>data.canSettle?<label className="register-returns-row" key={row.id}><input type="checkbox" disabled={busy} checked={selected.includes(row.id)} onChange={event=>setSelected(ids=>event.target.checked?[...ids,row.id]:ids.filter(id=>id!==row.id))}/><Details row={row}/></label>:<div className="register-returns-row" key={row.id}><Details row={row}/></div>)}
      {data.canSettle&&selected.length>0&&<form onSubmit={settle}>
        <b className="register-returns-selected">Επιλεγμένες: {selected.length} · {money(total)}</b>
        <label>Τρόπος<select value={form.method} onChange={change("method")} disabled={busy}>{Object.entries(settledAs).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label>Αριθμός παραστατικού<input value={form.documentNumber} onChange={change("documentNumber")} maxLength={80} required={form.method==="REGISTER"} disabled={busy}/></label>
        <label>Ημερομηνία<input type="date" value={form.documentDate} max={today()} onChange={change("documentDate")} required disabled={busy}/></label>
        <label>Σημείωση<input value={form.note} onChange={change("note")} maxLength={500} required={form.method==="ACCOUNTANT"&&!form.documentNumber.trim()} disabled={busy}/></label>
        <button disabled={busy}>{busy?"Καταχώριση…":"Τακτοποιήθηκε"}</button>
      </form>}
    </details>}
    {data.report&&<AccountantReport report={data.report} openCount={data.open.count} busy={busy} onSave={body=>send("report-settings",body,body.weekly?"Αποθηκεύτηκε. Το πρώτο αυτόματο αρχείο φεύγει την επόμενη Δευτέρα στις 08:00.":"Αποθηκεύτηκε.")} onSend={sendReport} onDownload={download}
      stillOpen={item=>data.rows.filter(row=>item.saleIds.includes(row.id)).map(row=>row.id)} onSelect={ids=>{setSelected(ids);setListOpen(true)}}/>}
    {data.settled.length>0&&<details><summary>Τακτοποιημένες του διαστήματος ({data.settled.length})</summary>{data.settled.map(row=><div className="register-returns-row" key={row.id}>
      <span><Details row={row}/><small>✓ {settledAs[row.settlement.method]}{row.settlement.documentNumber?` ${row.settlement.documentNumber}`:""}, {date(row.settlement.documentDate)} · {row.settlement.actorName}{row.settlement.note?` · ${row.settlement.note}`:""}</small></span>
      {data.canSettle&&<button type="button" disabled={busy} onClick={()=>reopen(row)}>Άνοιγμα ξανά</button>}
    </div>)}</details>}
  </section>;
}
