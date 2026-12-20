import React,{useEffect,useRef,useState} from 'react';
import RemoteDesktopInput from './RemoteDesktopInput.jsx';
import {createRemoteInputQueue} from '../../lib/remote-support-input.js';
import {createRemoteFrameFreshness} from '../../lib/remote-frame-freshness.js';
import {sendSupportFile,receiveSupportFile} from '../../lib/remote-support-files.js';
export function RemoteInvitationPanel({manager,request}){
 const [terminalId,setTerminalId]=useState(''),[items,setItems]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const load=()=>request('/api/remote-support/sessions').then(r=>setItems(r.items||[])).catch(e=>setError(e.message));
 useEffect(()=>{let alive=true;const refresh=()=>request('/api/remote-support/sessions').then(r=>{if(alive)setItems(r.items||[])}).catch(()=>{});refresh();const t=setInterval(refresh,5000);return()=>{alive=false;clearInterval(t);};},[request]);
 const open=id=>{const child=window.open("",`mws-remote-${id}`,"width=1200,height=850");if(child){child.opener=null;if(child.location.href==="about:blank")child.location.replace(`/platform-admin?remoteSupport=${encodeURIComponent(id)}`);child.focus();}};
 const invite=async()=>{if(busy||!terminalId)return;const child=window.open('about:blank','_blank','width=1200,height=850');if(child)child.opener=null;setBusy(true);setError('');try{const job=await request('/api/remote-support/invitations',{method:'POST',body:JSON.stringify({companyId:manager.company.id,storeId:manager.store.id,terminalId})});if(child){child.name=`mws-remote-${job.id}`;child.location.replace(`/platform-admin?remoteSupport=${encodeURIComponent(job.id)}`);}await load();}catch(e){child?.close();setError(e.message);}finally{setBusy(false);}};
 return <section className="op-box"><h3>Υποστήριξη στο POS · έως 3 καταστήματα ταυτόχρονα</h3><select aria-label="POS για πρόσκληση υποστήριξης" value={terminalId} onChange={e=>setTerminalId(e.target.value)}><option value="">Επίλεξε συγκεκριμένο POS</option>{manager.terminals.filter(t=>t.active).map(t=><option key={t.id} value={t.id}>{t.terminalPos} · {t.displayName}</option>)}</select><button type="button" disabled={busy||!terminalId} onClick={invite}>Αίτημα στο POS</button>{error&&<p role="alert">{error}</p>}<p>Ο χειριστής πατά «Αποδοχή». Κάθε κατάστημα ανοίγει σε δικό του παράθυρο, χωρίς όριο διάρκειας όσο παραμένετε συνδεδεμένοι.</p>{items.map(j=><article key={j.id}><b>{j.storeName} · {j.terminalName}</b> · {j.state==='ACTIVE'?'Συνδεδεμένο':'Αναμονή αποδοχής'} <button type="button" onClick={()=>open(j.id)}>Άνοιγμα συνεδρίας</button><button type="button" onClick={async()=>{await request(`/api/remote-support/controller/${j.id}/stop`,{method:'POST',body:'{}'});await load();}}>Διακοπή / ακύρωση</button></article>)}</section>;
}
export default function AttendedRemoteController(props){return <RemoteController key={props.id} {...props}/>;}
// How long the controller keeps trying to reattach a dropped stream (server grace is 60s).
export const REMOTE_RECONNECT_MS=50_000;
const TERMINAL_STATUS=new Set([401,403,404,409,410]);
function RemoteController({id,request}){
 const [view,setView]=useState(null),[error,setError]=useState(''),[text,setText]=useState(''),[busy,setBusy]=useState(false),[ended,setEnded]=useState(false),[reconnecting,setReconnecting]=useState(false),[zoom,setZoom]=useState(1);
 const transfer=useRef(null),inputQueue=useRef(null),current=useRef(null),freshness=useRef(null),base=`/api/remote-support/controller/${id}`;
 if(!freshness.current)freshness.current=createRemoteFrameFreshness();
 current.current={view,ended,id};
 useEffect(()=>{const token=localStorage.getItem('token');const queue=createRemoteInputQueue({allowed:()=>current.current?.id===id&&!current.current.ended&&Boolean(current.current.view?.frame&&freshness.current.isFresh())&&localStorage.getItem('token')===token,send:body=>request(`${base}/input`,{method:'POST',body:JSON.stringify(body)}),onError:e=>{setError(e.message);}});inputQueue.current=queue;return()=>{queue.cancel();if(inputQueue.current===queue)inputQueue.current=null;};},[base,request]);
 useEffect(()=>{let alive=true,reader=null,wake=null,lostSince=null;const abort=new AbortController(),boundToken=localStorage.getItem("token");
  const end=message=>{if(!alive)return;current.current.ended=true;inputQueue.current?.cancel();abort.abort();reader?.cancel().catch(()=>{});setView(null);setEnded(true);setReconnecting(false);if(message)setError(message);};
  const changed=e=>{if(e.key==="token")end();};window.addEventListener("storage",changed);
  // A phone returning to the browser reconnects at once instead of waiting for the retry timer.
  const visible=()=>{if(document.visibilityState==='visible')wake?.();};document.addEventListener('visibilitychange',visible);
  // Closing the tab/window stops access immediately; an app switch only detaches until reconnect.
  const leaving=e=>{if(e.persisted||current.current.ended)return;const token=localStorage.getItem('token');try{fetch(`${base}/stop`,{method:'POST',keepalive:true,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:'{}'}).catch(()=>{});}catch{}};window.addEventListener('pagehide',leaving);
  const readOnce=async()=>{const body=await request(`${base}/stream`,{remoteStream:true,signal:abort.signal});reader=body.getReader();const decoder=new TextDecoder();let buffer='';
   while(alive){const part=await reader.read();if(part.done)return;buffer+=decoder.decode(part.value,{stream:true});if(buffer.length>2000000)throw Error('Μη έγκυρη ροή οθόνης.');let split;
    while((split=buffer.indexOf('\n\n'))>=0){const packet=buffer.slice(0,split);buffer=buffer.slice(split+2);if(!packet.startsWith('data: '))continue;const r=JSON.parse(packet.slice(6));if(!alive)return;
     if(localStorage.getItem("token")!==boundToken){end();return;}
     if(r.error){end(r.error);return;}
     if(r.frame)freshness.current.observe(r.frame,{serverAgeMs:r.frameAgeMs});
     if(!r.pending)await request(`${base}/heartbeat`,{method:'POST',body:'{}',signal:abort.signal});
     if(!alive||abort.signal.aborted||current.current.ended)return;
     lostSince=null;setReconnecting(false);setView(r);setError('');}}};
  const run=async()=>{while(alive&&!current.current.ended){
    try{await readOnce();}catch(e){if(!alive||abort.signal.aborted)return;if(TERMINAL_STATUS.has(e.status)){end(e.message);return;}}
    if(!alive||current.current.ended)return;
    if(localStorage.getItem("token")!==boundToken){end();return;}
    lostSince??=Date.now();
    if(Date.now()-lostSince>REMOTE_RECONNECT_MS){end('Η σύνδεση χάθηκε για πολύ ώρα. Χρειάζεται νέο αίτημα και Αποδοχή.');return;}
    setReconnecting(true);
    await new Promise(resolve=>{const t=setTimeout(resolve,2000);wake=()=>{clearTimeout(t);resolve();};abort.signal.addEventListener('abort',wake,{once:true});});wake=null;
   }};
  run();
  return()=>{alive=false;window.removeEventListener("storage",changed);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pagehide',leaving);abort.abort();reader?.cancel().catch(()=>{});transfer.current?.abort();};},[base,request]);
 useEffect(()=>{if(view?.storeName)document.title=`${view.storeName} · ${view.terminalName} · MyWorkStation Remote`;},[view?.storeName,view?.terminalName]);
 const live=!ended&&!reconnecting&&Boolean(view?.frame&&freshness.current.isFresh());
 const input=(body,guard,group)=>inputQueue.current?.enqueue(body,guard,group)||Promise.resolve(false);
 const stop=async()=>{inputQueue.current?.cancel();current.current.ended=true;setEnded(true);setView(null);transfer.current?.abort();await request(`${base}/stop`,{method:'POST',body:'{}'});setEnded(true);setView(null);};
 const fileAction=async fn=>{if(busy||!live)return;setBusy(true);setError('');transfer.current=new AbortController();try{await fn(transfer.current.signal);}catch(e){setError(e.message);}finally{setBusy(false);transfer.current=null;}};
 const row={display:'flex',flexWrap:'wrap',gap:6,alignItems:'center',margin:'8px 0'};
 return <main style={{padding:'clamp(6px,2vw,16px)',background:'#eef4f8',minHeight:'100vh',boxSizing:'border-box'}}><h1 style={{fontSize:'clamp(18px,4vw,28px)',margin:'4px 0'}}>MyWorkStation Remote Agent</h1><h2 style={{fontSize:'clamp(15px,3.5vw,22px)',margin:'4px 0'}}>{view?`${view.storeName} · ${view.terminalName}`:ended?'Η συνεδρία ολοκληρώθηκε':'Αναμονή αποδοχής στο POS'}</h2>{view?.pending&&<p>Αναμονή Αποδοχής στο συγκεκριμένο POS.</p>}<p style={{margin:'4px 0'}}>Χωρίς σταθερό χρονικό όριο · αν χαθεί στιγμιαία η σύνδεση επανασυνδέεται μόνη της έως 1 λεπτό · το κλείσιμο του παραθύρου σταματά την πρόσβαση.</p><div style={row}><button onClick={()=>stop().catch(e=>setError(e.message))} style={{background:'#b91c1c',color:'#fff',padding:'10px 14px',border:0,borderRadius:8,fontWeight:700}}>Διακοπή συνεδρίας</button>{view?.frame&&<span role="group" aria-label="Μεγέθυνση">{[1,2,3].map(z=><button key={z} type="button" aria-pressed={zoom===z} onClick={()=>setZoom(z)} style={{padding:'8px 10px',fontWeight:zoom===z?700:400}}>{z===1?'Όλη η οθόνη':`${z}×`}</button>)}</span>}</div>{reconnecting&&!ended&&<p role="status" style={{color:'#92400e',fontWeight:700}}>Χάθηκε στιγμιαία η σύνδεση · επανασύνδεση…</p>}{ended&&<b>Η πρόσβαση διακόπηκε.</b>}{error&&<p role="alert">{error}</p>}{view?.frame&&<RemoteDesktopInput key={id} frame={view.frame} title={`Οθόνη ${view.storeName} ${view.terminalName}`} live={live} zoom={zoom} onInput={input}/>}<div style={row}><input aria-label="Κείμενο προς πληκτρολόγηση" value={text} maxLength={200} onChange={e=>setText(e.target.value)} style={{flex:'1 1 160px',minWidth:0,padding:8}}/><button disabled={!live||!text} onClick={async()=>{if(await input({type:'text',text}))setText('');}}>Πληκτρολόγηση</button></div><div style={row}>{['Enter','Tab','Backspace','Escape','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].map(key=><button disabled={!live} key={key} onClick={()=>input({type:'key',key})} style={{padding:'8px 10px'}}>{key}</button>)}</div><section><h3>Αρχεία · {view?.storeName||'αυτό το κατάστημα'} · έως 25 MB</h3><input aria-label="Αποστολή αρχείου στο PC" type="file" disabled={!live||busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)fileAction(signal=>sendSupportFile(request,base,f,signal));}}/>{busy&&<button onClick={()=>transfer.current?.abort()}>Ακύρωση μεταφοράς</button>}{view?.files?.map(f=><article key={f.id}>{f.name} · {Math.ceil(f.size/1024)} KB · {f.state==='READY'?'Έτοιμο':'Μεταφορά…'}{f.direction==='TO_CONTROLLER'&&f.state==='READY'&&<button disabled={!live||busy} onClick={()=>fileAction(signal=>receiveSupportFile(request,base,f,signal))}>Λήψη αρχείου</button>}<button disabled={busy} onClick={()=>request(`${base}/files/${f.id}/finish`,{method:'POST',body:'{}'}).catch(e=>setError(e.message))}>Ακύρωση / διαγραφή μεταφοράς</button></article>)}</section></main>;
}
