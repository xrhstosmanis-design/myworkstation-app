import React,{useEffect,useRef,useState} from 'react';
const KEYS=new Set(['Enter','Tab','Backspace','Delete','Escape','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','PageUp','PageDown']);
// Mobile keyboards (Android especially) send no usable keydown for letters and fire no
// event for Backspace in an empty field. A one-character sentinel keeps Backspace
// observable; typed text is read from the native input event and the field is reset.
const SENTINEL='\u00a0';
// Touchpad mode (like AnyDesk): the finger moves a visible pointer instead of touching
// the exact spot. Tap = click at the pointer, two-finger tap = right click, two-finger
// drag = scroll, double-tap and hold = drag.
const TAP_MS=300,TAP_MOVE=10,SCROLL_STEP=30,SENSITIVITY=1.2;
const clamp=v=>Math.min(1,Math.max(0,v));
const coarse=()=>typeof window!=='undefined'&&typeof window.matchMedia==='function'&&window.matchMedia('(pointer: coarse)').matches;
export default function RemoteDesktopInput({frame,title,live,onInput,zoom=1}){
 const capture=useRef(null),generation=useRef(0),composing=useRef(null),[focused,setFocused]=useState(false),[notice,setNotice]=useState(''),[rightNext,setRightNext]=useState(false),[touchpad,setTouchpad]=useState(coarse),[cursor,setCursor]=useState({x:.5,y:.5});
 const pad=useRef(null),image=useRef(null),pointer=useRef({x:.5,y:.5}),gesture=useRef(null),lastTap=useRef(0),dragging=useRef(false),moving=useRef({busy:false,pending:false}),liveRef=useRef(live),inputRef=useRef(onInput);liveRef.current=live;inputRef.current=onInput;
 const reset=()=>{const el=capture.current;if(!el)return;el.value=SENTINEL;try{el.setSelectionRange(1,1);}catch{}};
 const release=()=>{generation.current++;composing.current=null;setFocused(false);if(capture.current)capture.current.value='';};
 useEffect(()=>{if(!live){capture.current?.blur();release();}},[live]);
 useEffect(()=>{const lost=()=>{capture.current?.blur();release();};window.addEventListener('blur',lost);document.addEventListener('visibilitychange',lost);return()=>{generation.current++;window.removeEventListener('blur',lost);document.removeEventListener('visibilitychange',lost);};},[]);
 useEffect(()=>{const el=pad.current;if(!el||!touchpad)return;
  const now=()=>Date.now(),at=()=>({x:pointer.current.x,y:pointer.current.y});
  const emit=body=>{try{const r=inputRef.current(body);return r&&typeof r.then==='function'?r:Promise.resolve(r);}catch{return Promise.resolve(false);}};
  const flushMove=()=>{const m=moving.current;if(m.busy){m.pending=true;return;}m.busy=true;m.pending=false;emit({type:'move',...at()}).finally(()=>{m.busy=false;if(m.pending)flushMove();});};
  const centre=list=>({x:[...list].reduce((a,t)=>a+t.clientX,0)/list.length,y:[...list].reduce((a,t)=>a+t.clientY,0)/list.length});
  const start=e=>{if(!liveRef.current)return;e.preventDefault();const c=centre(e.touches),g=gesture.current;
   if(!g){gesture.current={fingers:e.touches.length,startAt:now(),last:c,moved:0,scroll:0};if(e.touches.length===1&&now()-lastTap.current<TAP_MS){dragging.current=true;emit({type:'button',action:'down',button:'left',...at()});}}
   else{g.fingers=Math.max(g.fingers,e.touches.length);g.last=c;}};
  const move=e=>{const g=gesture.current;if(!g||!liveRef.current)return;e.preventDefault();const c=centre(e.touches),dx=c.x-g.last.x,dy=c.y-g.last.y;g.last=c;g.moved+=Math.abs(dx)+Math.abs(dy);
   if(g.fingers>=2&&e.touches.length>=2){g.scroll+=dy;while(Math.abs(g.scroll)>=SCROLL_STEP){const dir=g.scroll>0?1:-1;g.scroll-=dir*SCROLL_STEP;emit({type:'wheel',direction:dir});}return;}
   if(g.fingers>=2)return;
   const r=image.current?.getBoundingClientRect();if(!r||!r.width||!r.height)return;
   pointer.current={x:clamp(pointer.current.x+dx/r.width*SENSITIVITY),y:clamp(pointer.current.y+dy/r.height*SENSITIVITY)};setCursor(pointer.current);flushMove();};
  const end=e=>{const g=gesture.current;if(!g)return;e.preventDefault();if(e.touches.length){g.last=centre(e.touches);return;}gesture.current=null;const quick=now()-g.startAt<TAP_MS*1.5&&g.moved<TAP_MOVE;
   if(dragging.current){dragging.current=false;lastTap.current=0;emit({type:'button',action:'up',button:'left',...at()});return;}
   if(!liveRef.current)return;
   if(quick&&g.fingers>=2){lastTap.current=0;emit({type:'click',button:'right',...at()});}
   else if(quick){lastTap.current=now();emit({type:'click',button:'left',...at()});}};
  const cancel=()=>{gesture.current=null;if(dragging.current){dragging.current=false;emit({type:'button',action:'up',button:'left',...at()});}};
  const opts={passive:false};el.addEventListener('touchstart',start,opts);el.addEventListener('touchmove',move,opts);el.addEventListener('touchend',end,opts);el.addEventListener('touchcancel',cancel);
  return()=>{cancel();el.removeEventListener('touchstart',start,opts);el.removeEventListener('touchmove',move,opts);el.removeEventListener('touchend',end,opts);el.removeEventListener('touchcancel',cancel);};},[touchpad]);
 // Keep the pointer in view when the screen is zoomed.
 useEffect(()=>{const box=pad.current,img=image.current;if(!touchpad||zoom<=1||!box||!img)return;const px=cursor.x*img.clientWidth,py=cursor.y*img.clientHeight,m=40;if(px<box.scrollLeft+m)box.scrollLeft=Math.max(0,px-m);else if(px>box.scrollLeft+box.clientWidth-m)box.scrollLeft=px-box.clientWidth+m;if(py<box.scrollTop+m)box.scrollTop=Math.max(0,py-m);else if(py>box.scrollTop+box.clientHeight-m)box.scrollTop=py-box.clientHeight+m;},[cursor,zoom,touchpad]);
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
 const point=(e,button)=>{if(!live)return;const r=e.currentTarget.getBoundingClientRect(),x=clamp((e.clientX-r.left)/r.width),y=clamp((e.clientY-r.top)/r.height);pointer.current={x,y};setCursor(pointer.current);onInput({type:'click',button,x,y});if(!touchpad)capture.current?.focus({preventScroll:true});};
 const click=e=>{if(touchpad)return;const button=rightNext?'right':'left';if(rightNext)setRightNext(false);point(e,button);};
 const tool={padding:'8px 10px'};
 return <section aria-label="Χειρισμός απομακρυσμένης οθόνης" style={{position:'relative'}}>
  <p role="status" style={{margin:'4px 0'}}>{focused&&live?'Πληκτρολόγιο ενεργό στην απομακρυσμένη οθόνη.':'Πάτησε/κάνε κλικ στην οθόνη και γράψε κατευθείαν.'} <button type="button" onClick={()=>{capture.current?.blur();release();}}>Απελευθέρωση πληκτρολογίου</button></p>
  <div role="toolbar" aria-label="Εργαλεία αφής" style={{display:'flex',flexWrap:'wrap',gap:6,margin:'4px 0'}}>
   <button type="button" disabled={!live} style={tool} onClick={()=>{capture.current?.focus({preventScroll:true});reset();}}>⌨ Πληκτρολόγιο</button>
   <button type="button" style={{...tool,fontWeight:touchpad?700:400}} aria-pressed={touchpad} onClick={()=>setTouchpad(v=>!v)}>{touchpad?'🖱 Touchpad (όπως AnyDesk)':'👆 Άμεσο άγγιγμα'}</button>
   {!touchpad&&<button type="button" disabled={!live} style={{...tool,fontWeight:rightNext?700:400}} aria-pressed={rightNext} onClick={()=>setRightNext(v=>!v)}>Δεξί κλικ στο επόμενο πάτημα</button>}
   {touchpad&&<button type="button" disabled={!live} style={tool} onClick={()=>onInput({type:'click',button:'right',...pointer.current})}>Δεξί κλικ</button>}
   <button type="button" disabled={!live} style={tool} aria-label="Κύλιση πάνω" onClick={()=>onInput({type:'wheel',direction:1})}>▲ Κύλιση</button>
   <button type="button" disabled={!live} style={tool} aria-label="Κύλιση κάτω" onClick={()=>onInput({type:'wheel',direction:-1})}>▼ Κύλιση</button>
  </div>
  {touchpad&&<p style={{margin:'2px 0',fontSize:13,color:'#475569'}}>Σύρε το δάχτυλο για να κινήσεις τον δείκτη · πάτημα = κλικ · 2 δάχτυλα πάτημα = δεξί κλικ · 2 δάχτυλα σύρσιμο = κύλιση · διπλό πάτημα και κράτημα = σύρσιμο</p>}
  {notice&&<p role="status">{notice}</p>}
  <textarea ref={capture} aria-label="Άμεσο πληκτρολόγιο απομακρυσμένης οθόνης" disabled={!live} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="send" style={{position:'absolute',width:1,height:1,padding:0,border:0,opacity:0.01,fontSize:16}} onFocus={()=>{setFocused(true);setNotice('');reset();}} onBlur={release} onKeyDown={key} onInput={typed} onCompositionStart={()=>{composing.current=generation.current;}} onCompositionEnd={e=>{const valid=composing.current===generation.current;composing.current=null;if(valid&&document.activeElement===capture.current&&live)text(e.data);reset();}} onPaste={e=>{e.preventDefault();text(e.clipboardData.getData('text/plain'));}}/>
  <div ref={pad} data-touchpad={touchpad?'on':'off'} style={{overflow:zoom>1?(touchpad?'hidden':'auto'):'visible',maxHeight:zoom>1?'75vh':undefined,WebkitOverflowScrolling:'touch',border:zoom>1?'1px solid #94a3b8':undefined,touchAction:touchpad?'none':undefined}}>
   <div style={{position:'relative',width:`${zoom*100}%`}}>
    <img ref={image} alt={title} src={`data:image/jpeg;base64,${frame.jpeg}`} draggable={false} style={{width:'100%',maxWidth:'none',opacity:live?1:.4,outline:focused&&live?'3px solid #0f766e':undefined,display:'block',touchAction:touchpad?'none':zoom>1?'pan-x pan-y':'manipulation',WebkitTouchCallout:'none',userSelect:'none',WebkitUserSelect:'none'}} onClick={click} onContextMenu={e=>{e.preventDefault();if(!touchpad)point(e,'right');}}/>
    {touchpad&&<svg aria-hidden="true" data-remote-pointer="" width="22" height="22" viewBox="0 0 22 22" style={{position:'absolute',left:`${cursor.x*100}%`,top:`${cursor.y*100}%`,pointerEvents:'none',filter:'drop-shadow(0 0 2px #fff)'}}><path d="M1 1 L1 17 L5.5 13 L8.5 20 L11.5 18.6 L8.6 12 L14.5 12 Z" fill="#111" stroke="#fff" strokeWidth="1.3"/></svg>}
   </div>
  </div>
 </section>;
}
