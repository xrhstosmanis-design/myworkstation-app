import React,{useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import "./store-email.css";

const when=value=>value?new Date(value).toLocaleString("el-GR",{dateStyle:"short",timeStyle:"short",hour12:false,timeZone:"Europe/Athens"}):"";
const size=bytes=>bytes>=1048576?`${(bytes/1048576).toLocaleString("el-GR",{maximumFractionDigits:1})} MB`:`${Math.max(1,Math.round(bytes/1024))} KB`;
// The html of an email is never rendered. Only its text is shown, so it cannot run or load anything.
function plainText(html){
  const template=document.createElement("template");template.innerHTML=html;
  template.content.querySelectorAll("script,style,head,title").forEach(node=>node.remove());
  template.content.querySelectorAll("br,p,div,tr,li").forEach(node=>node.after("\n"));
  return template.content.textContent.replace(/[ \t\u00a0]+/g," ").replace(/\n\s*\n\s*\n+/g,"\n\n").trim();
}

export default function StoreEmail({api,storeId,storeName="",disabled=false,className="cloud-refresh",canArchive=true}){
  const [open,setOpen]=useState(false);
  useEffect(()=>{if(!open)return;const key=event=>{if(event.key==="Escape")setOpen(false)};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key)},[open]);
  return <><button type="button" className={className} disabled={disabled} onClick={()=>setOpen(true)}>✉ Email καταστήματος</button>
    {open&&createPortal(<div className="store-email" role="dialog" aria-modal="true" aria-label="Email καταστήματος">
      <section>
        <header><b>Email καταστήματος{storeName&&` · ${storeName}`}</b><button type="button" autoFocus onClick={()=>setOpen(false)}>Κλείσιμο</button></header>
        <Mailbox key={storeId} api={api} base={`/api/store-email/${encodeURIComponent(storeId)}`} canArchive={canArchive}/>
      </section>
    </div>,document.body)}</>;
}

function Mailbox({api,base,canArchive}){
  const [status,setStatus]=useState(null),[error,setError]=useState(""),[settings,setSettings]=useState(false),request=useRef(api);
  request.current=api;
  useEffect(()=>{let live=true;request.current(`${base}/status`,{cache:"no-store"}).then(value=>{if(live)setStatus(value)}).catch(e=>{if(live)setError(e.message)});return()=>{live=false}},[base]);
  if(error)return <p className="store-email-note" role="alert">{error}</p>;
  if(!status)return <p className="store-email-note" role="status">Φόρτωση…</p>;
  if(status.canManage&&(!status.address||settings))return <Connection request={request} base={base} status={status} onDone={value=>{setStatus(value);setSettings(false)}} onCancel={status.address?()=>setSettings(false):null}/>;
  if(!status.address)return <p className="store-email-note">Δεν έχει συνδεθεί email. Τη σύνδεση την κάνει ο ιδιοκτήτης από το BackOffice.</p>;
  return <><div className="store-email-bar"><span>{status.address}</span>{status.canManage&&<button type="button" onClick={()=>setSettings(true)}>{status.source==="MYWORKSTATION"?"Σύνδεση δικού σας Gmail":"Σύνδεση email"}</button>}</div>
    {status.source==="MYWORKSTATION"&&<p className="store-email-note">Η διεύθυνση email του καταστήματος. Εδώ φαίνονται τα email που στέλνουν οι προμηθευτές σε αυτή, π.χ. καρτέλες πελάτη.</p>}
    <Inbox request={request} base={base} canArchive={canArchive}/></>;
}

function Connection({request,base,status,onDone,onCancel}){
  const gmail=status.source!=="MYWORKSTATION"&&status.address;
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const send=async options=>{setBusy(true);setError("");try{onDone(await request.current(`${base}/connection`,options))}catch(e){setError(e.message);setBusy(false)}};
  return <form className="store-email-connect" onSubmit={event=>{event.preventDefault();const form=new FormData(event.currentTarget);send({method:"PUT",body:JSON.stringify({address:String(form.get("address")),password:String(form.get("password"))})})}}>
    <h3>{gmail?"Αλλαγή σύνδεσης Gmail":"Σύνδεση Gmail του καταστήματος"}</h3>
    {status.source==="MYWORKSTATION"&&<p>Αν συνδέσετε Gmail, εδώ θα φαίνεται αυτό αντί για τη διεύθυνση {status.address}.</p>}
    <p>Χρησιμοποίησε ξεχωριστό Gmail του καταστήματος και όχι προσωπικό. Τα εισερχόμενά του θα τα βλέπει όποιος πάρει το δικαίωμα.</p>
    <ol><li>Στον λογαριασμό Google άνοιξε την «Επαλήθευση σε 2 βήματα».</li><li>Στη σελίδα <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">Κωδικοί πρόσβασης εφαρμογών</a> φτιάξε νέο κωδικό με όνομα MyWorkStation.</li><li>Γράψε εδώ τα 16 γράμματα που δίνει η Google, όχι τον κανονικό κωδικό.</li></ol>
    <label>Διεύθυνση Gmail<input name="address" type="email" required maxLength={200} defaultValue={gmail||""} autoComplete="off"/></label>
    <label>Κωδικός εφαρμογής<input name="password" type="password" required minLength={16} maxLength={24} autoComplete="new-password"/></label>
    {error&&<p role="alert">{error}</p>}
    <div className="store-email-actions"><button type="submit" className="primary" disabled={busy}>{busy?"Έλεγχος σύνδεσης…":"Έλεγχος και σύνδεση"}</button>{onCancel&&<button type="button" disabled={busy} onClick={onCancel}>Ακύρωση</button>}
      {gmail&&<button type="button" disabled={busy} onClick={()=>{if(window.confirm("Να αποσυνδεθεί το email; Ο αποθηκευμένος κωδικός διαγράφεται."))send({method:"DELETE"})}}>Αποσύνδεση</button>}</div>
    <p>Το πρόγραμμα μόνο διαβάζει. Δεν στέλνει, δεν διαγράφει και δεν σημειώνει email ως διαβασμένα.</p>
  </form>;
}

function Inbox({request,base,canArchive}){
  const [onlyFiles,setOnlyFiles]=useState(false),[pages,setPages]=useState([null]),[refresh,setRefresh]=useState(0),[list,setList]=useState(null),[message,setMessage]=useState(null),[selected,setSelected]=useState(null),[note,setNote]=useState(null),[busy,setBusy]=useState("");
  const before=pages.at(-1),turn=useRef(0);
  useEffect(()=>()=>{turn.current+=1},[]);
  useEffect(()=>{
    let live=true;setList(null);setNote(null);
    const query=new URLSearchParams({...(before?{before}:{}),...(onlyFiles?{attachments:"1"}:{})});
    request.current(`${base}/messages?${query}`,{cache:"no-store"}).then(value=>{if(live)setList(value)}).catch(e=>{if(live){setList({messages:[],before:null});setNote({bad:true,text:e.message})}});
    return()=>{live=false};
  },[base,before,onlyFiles,refresh,request]);
  const path=id=>`${base}/messages/${encodeURIComponent(id)}`;
  const show=async id=>{const mine=turn.current+=1;setSelected(id);setMessage(null);setNote(null);try{const value=await request.current(path(id),{cache:"no-store"});if(turn.current===mine)setMessage(value)}catch(e){if(turn.current===mine){setSelected(null);setNote({bad:true,text:e.message})}}};
  const back=()=>{turn.current+=1;setSelected(null);setMessage(null);setNote(null)};
  const act=async(key,work)=>{setBusy(key);setNote(null);try{await work()}catch(e){setNote({bad:true,text:e.message})}finally{setBusy("")}};
  const download=file=>act(`d${file.index}`,async()=>{
    const result=await request.current(`${path(message.id)}/attachments/${file.index}`,{cache:"no-store"});
    const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(result.data),c=>c.charCodeAt(0))],{type:"application/octet-stream"})),link=document.createElement("a");
    link.href=url;link.download=result.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  const archive=file=>act(`a${file.index}`,async()=>{await request.current(`${path(message.id)}/attachments/${file.index}/inbox`,{method:"POST",body:"{}"});setNote({text:`Το «${file.name}» μπήκε στη θυρίδα τιμολογίων. Δεν έγινε αγορά ή πληρωμή.`})});
  const status=note&&<p role={note.bad?"alert":"status"} className={note.bad?"bad":"good"}>{note.text}</p>;
  if(selected)return <div className="store-email-body"><button type="button" onClick={back}>← Εισερχόμενα</button>{status}
    {!message?<p role="status">Φόρτωση μηνύματος…</p>:<article><h3>{message.subject||"Χωρίς θέμα"}</h3><p>{message.from} · {when(message.date)}</p>
      {message.attachments.length>0&&<ul aria-label="Συνημμένα">{message.attachments.map(file=><li key={file.index}><span>📎 {file.name} · {size(file.size)}</span><button type="button" disabled={Boolean(busy)} onClick={()=>download(file)}>{busy===`d${file.index}`?"Λήψη…":"Λήψη"}</button>{canArchive&&<button type="button" className="primary" disabled={Boolean(busy)} onClick={()=>archive(file)}>{busy===`a${file.index}`?"Αποθήκευση…":"Στη θυρίδα τιμολογίων"}</button>}</li>)}</ul>}
      <pre>{message.text.trim()||plainText(message.html||"")||"Το μήνυμα δεν έχει κείμενο."}</pre></article>}
  </div>;
  return <div className="store-email-body">
    <div className="store-email-actions"><button type="button" aria-pressed={!onlyFiles} onClick={()=>{setOnlyFiles(false);setPages([null])}}>Όλα</button><button type="button" aria-pressed={onlyFiles} onClick={()=>{setOnlyFiles(true);setPages([null])}}>Με συνημμένα</button><button type="button" onClick={()=>{setPages([null]);setRefresh(value=>value+1)}}>Ανανέωση</button></div>
    {status}{!list?<p role="status">Φόρτωση εισερχομένων…</p>:list.messages.length?<ul className="store-email-list">{list.messages.map(row=><li key={row.id}><button type="button" data-unread={row.unread} onClick={()=>show(row.id)}><b>{row.subject||"Χωρίς θέμα"}</b><span>{row.from}</span><small>{when(row.date)}{row.attachments>0&&` · 📎 ${row.attachments}`}</small></button></li>)}</ul>:!note&&<p>Δεν υπάρχουν email.</p>}
    {list&&<div className="store-email-actions">{pages.length>1&&<button type="button" onClick={()=>setPages(pages.slice(0,-1))}>Νεότερα</button>}{list.before&&<button type="button" onClick={()=>setPages([...pages,list.before])}>Παλιότερα</button>}</div>}
  </div>;
}
