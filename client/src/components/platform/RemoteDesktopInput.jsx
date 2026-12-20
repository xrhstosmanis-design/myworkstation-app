import React,{useEffect,useRef,useState} from 'react';
const KEYS=new Set(['Enter','Tab','Backspace','Delete','Escape','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','PageUp','PageDown']);
// Mobile keyboards (Android especially) send no usable keydown for letters and fire no
// event for Backspace in an empty field. A one-character sentinel keeps Backspace
// observable; typed text is read from the native input event and the field is reset.
const SENTINEL='\u00a0';
export default function RemoteDesktopInput({frame,title,live,onInput,zoom=1}){
 const capture=useRef(null),generation=useRef(0),composing=useRef(null),[focused,setFocused]=useState(false),[notice,setNotice]=useState(''),[rightNext,setRightNext]=useState(false);
 const reset=()=>{const el=capture.current;if(!el)return;el.value=SENTINEL;try{el.setSelectionRange(1,1);}catch{}};
 const release=()=>{generation.current++;composing.current=null;setFocused(false);if(capture.current)capture.current.value='';};
 useEffect(()=>{if(!live){capture.current?.blur();release();}},[live]);
 useEffect(()=>{const lost=()=>{capture.current?.blur();release();};window.addEventListener('blur',lost);document.addEventListener('visibilitychange',lost);return()=>{generation.current++;window.removeEventListener('blur',lost);document.removeEventListener('visibilitychange',lost);};},[]);
 const send=body=>{const version=generation.current;return onInput(body,()=>version===generation.current&&document.activeElement===capture.current&&document.hasFocus()&&document.visibilityState!=='hidden',version);};
 const text=value=>{if(!value)return;if(value.length>200||/[\u0000-\u001f\u007f]/.test(value)){setNotice('Χρησιμοποίησε το πεδίο κειμένου για αυτό το περιεχόμενο.');return;}send({type:'text',text:value}).then(sent=>{if(!sent&&document.activeElement===capture.current)setNotice('Δεν στάλθηκαν όλα τα πλήκτρα. Έλεγξε τη σύνδεση και το κείμενο στην απομακρυσμένη οθόνη.');});};
 const key=e=>{
  if(!live||composing.current!==null||e.nativeEvent.isComposing||e.keyCode===229)return;
  const altGraph=e.getModifierState?.('AltGraph');
  if((e.ctrlKey||e.metaKey||e.altKey)&&!altGraph){if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='v')return;e.preventDefault();setNotice('Οι συνδυασμοί Ctrl/Alt/Windows δεν υποστηρίζονται ακόμη.');return;}
  if(KEYS.has(e.key)){e.preventDefault();send({type:'key',key:e.key});}
  else if([...e.key].length===1){e.preventDefault();text(e.key);}
 };
 // Only reached when keydown did not handle the key (mobile virtual keyboards).
 const typed=e=>{
  const native=e.nativeEvent;if(!live||composing.current!==null||native.isComposing)return;
  const kind=native.inputType;
  if(kind==='deleteContentBackward')send({type:'key',key:'Backspace'});
  else if(kind==='insertLineBreak'||kind==='insertParagraph')send({type:'key',key:'Enter'});
  else if((kind==='insertText'||kind==='insertReplacementText')&&native.data)text(native.data);
  reset();
 };
 const point=(e,button)=>{if(!live)return;const r=e.currentTarget.getBoundingClientRect();onInput({type:'click',button,x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))});capture.current?.focus({preventScroll:true});};
 const click=e=>{const button=rightNext?'right':'left';if(rightNext)setRightNext(false);point(e,button);};
 const tool={padding:'8px 10px'};
 return <section aria-label="Χειρισμός απομακρυσμένης οθόνης" style={{position:'relative'}}>
  <p role="status" style={{margin:'4px 0'}}>{focused&&live?'Πληκτρολόγιο ενεργό στην απομακρυσμένη οθόνη.':'Πάτησε/κάνε κλικ στην οθόνη και γράψε κατευθείαν.'} <button type="button" onClick={()=>{capture.current?.blur();release();}}>Απελευθέρωση πληκτρολογίου</button></p>
  <div role="toolbar" aria-label="Εργαλεία αφής" style={{display:'flex',flexWrap:'wrap',gap:6,margin:'4px 0'}}>
   <button type="button" disabled={!live} style={tool} onClick={()=>{capture.current?.focus({preventScroll:true});reset();}}>⌨ Πληκτρολόγιο</button>
   <button type="button" disabled={!live} style={{...tool,fontWeight:rightNext?700:400}} aria-pressed={rightNext} onClick={()=>setRightNext(v=>!v)}>Δεξί κλικ στο επόμενο πάτημα</button>
   <button type="button" disabled={!live} style={tool} aria-label="Κύλιση πάνω" onClick={()=>onInput({type:'wheel',direction:1})}>▲ Κύλιση</button>
   <button type="button" disabled={!live} style={tool} aria-label="Κύλιση κάτω" onClick={()=>onInput({type:'wheel',direction:-1})}>▼ Κύλιση</button>
  </div>
  {notice&&<p role="status">{notice}</p>}
  <textarea ref={capture} aria-label="Άμεσο πληκτρολόγιο απομακρυσμένης οθόνης" disabled={!live} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="send" style={{position:'absolute',width:1,height:1,padding:0,border:0,opacity:0.01,fontSize:16}} onFocus={()=>{setFocused(true);setNotice('');reset();}} onBlur={release} onKeyDown={key} onInput={typed} onCompositionStart={()=>{composing.current=generation.current;}} onCompositionEnd={e=>{const valid=composing.current===generation.current;composing.current=null;if(valid&&document.activeElement===capture.current&&live)text(e.data);reset();}} onPaste={e=>{e.preventDefault();text(e.clipboardData.getData('text/plain'));}}/>
  <div style={{overflow:zoom>1?'auto':'visible',maxHeight:zoom>1?'75vh':undefined,WebkitOverflowScrolling:'touch',border:zoom>1?'1px solid #94a3b8':undefined}}>
   <img alt={title} src={`data:image/jpeg;base64,${frame.jpeg}`} draggable={false} style={{width:`${zoom*100}%`,maxWidth:'none',opacity:live?1:.4,outline:focused&&live?'3px solid #0f766e':undefined,display:'block',touchAction:zoom>1?'pan-x pan-y':'manipulation',WebkitTouchCallout:'none',userSelect:'none',WebkitUserSelect:'none'}} onClick={click} onContextMenu={e=>{e.preventDefault();point(e,'right');}}/>
  </div>
 </section>;
}
