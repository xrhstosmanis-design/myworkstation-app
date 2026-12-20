import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

async function mount(t){
 const bundle=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/platform/AttendedRemoteController.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom','react/jsx-runtime']});
 const module={exports:{}};new Function('require','module','exports',bundle.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
 const dom=new JSDOM('<div id="a"></div>',{url:'https://isolated.invalid',pretendToBeVisual:true});dom.window.document.hasFocus=()=>true;
 const keys=['window','document','navigator','HTMLElement','Event','localStorage','IS_REACT_ACT_ENVIRONMENT'],saved=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React,root=createRoot(document.getElementById('a'));
 t.after(async()=>{await act(async()=>root.unmount());dom.window.close();for(const[k,d]of saved)d?Object.defineProperty(globalThis,k,d):delete globalThis[k];});
 return {module,dom,React,act,root};
}

test('mobile: virtual-keyboard text, Backspace on empty field, right-click toggle and scroll buttons',async t=>{
 const {module,dom,React,act,root}=await mount(t);
 const sent=[],encoder=new TextEncoder();let stream;localStorage.setItem('token','creator');
 const request=async(path,options={})=>{if(path.endsWith('/stream'))return new ReadableStream({start(c){stream=c;options.signal.addEventListener('abort',()=>{try{c.close();}catch{}});}});if(path.endsWith('/input'))sent.push(JSON.parse(options.body));return {};};
 await act(async()=>root.render(React.createElement(module.exports.default,{id:'m',request})));
 await act(async()=>stream.enqueue(encoder.encode(`data: ${JSON.stringify({storeName:'S',terminalName:'P',frame:{sequence:1,jpeg:'/9j/YQ==',width:1600,height:900},frameAgeMs:0,files:[]})}\n\n`)));
 const img=document.querySelector('img'),area=document.querySelector('textarea');img.getBoundingClientRect=()=>({left:0,top:0,width:400,height:225});
 await act(async()=>img.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true,clientX:100,clientY:45})));
 assert.equal(document.activeElement,area);assert.deepEqual(sent.at(-1),{type:'click',button:'left',x:.25,y:.2});
 const input=(inputType,data=null)=>area.dispatchEvent(new dom.window.InputEvent('input',{bubbles:true,inputType,data}));
 // Android: letters arrive as keyCode 229 keydowns (ignored) followed by input events.
 await act(async()=>{area.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Unidentified',keyCode:229,bubbles:true,cancelable:true}));input('insertText','κ');});
 await act(async()=>input('deleteContentBackward'));
 await act(async()=>input('insertLineBreak'));
 assert.deepEqual(sent.slice(-3).map(x=>x.text||x.key),['κ','Backspace','Enter']);
 assert.equal(area.value,'\u00a0','field keeps a sentinel so Backspace stays observable on an empty field');
 const button=label=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(label));
 await act(async()=>button('Δεξί κλικ').click());
 await act(async()=>img.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true,clientX:200,clientY:112.5})));
 assert.equal(sent.at(-1).button,'right');
 await act(async()=>img.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true,clientX:200,clientY:112.5})));
 assert.equal(sent.at(-1).button,'left','right-click mode applies to one tap only');
 await act(async()=>{button('▲').click();button('▼').click();});
 assert.deepEqual(sent.slice(-2),[{type:'wheel',direction:1},{type:'wheel',direction:-1}]);
 await act(async()=>button('3×').click());assert.equal(document.querySelector('img').parentElement.style.width,'300%');
});

test('a dropped stream reconnects (phone app switch); a server-ended session stops without retry',async t=>{
 const {module,dom,React,act,root}=await mount(t);
 const streams=[],calls=[],encoder=new TextEncoder();let refuse=false;localStorage.setItem('token','creator');
 const request=async(path,options={})=>{calls.push(path);if(path.endsWith('/stream')){if(refuse)throw Object.assign(new Error('Το αίτημα δεν είναι ενεργό.'),{status:404});return new ReadableStream({start(c){streams.push(c);options.signal.addEventListener('abort',()=>{try{c.close();}catch{}});}});}return {};};
 const packet=(seq)=>encoder.encode(`data: ${JSON.stringify({storeName:'S',terminalName:'P',frame:{sequence:seq,jpeg:'/9j/YQ==',width:1600,height:900},frameAgeMs:0,files:[]})}\n\n`);
 await act(async()=>root.render(React.createElement(module.exports.default,{id:'r',request})));
 await act(async()=>streams[0].enqueue(packet(1)));assert.ok(document.querySelector('img'));
 await act(async()=>streams[0].close());
 assert.match(document.body.textContent,/επανασύνδεση/);assert.ok(document.querySelector('img'),'last screen stays visible (dimmed) while reconnecting');
 assert.equal(document.querySelector('textarea').disabled,true,'no input while reconnecting');
 // Returning to the page reconnects immediately instead of waiting for the timer.
 await act(async()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'visible'});document.dispatchEvent(new dom.window.Event('visibilitychange'));await new Promise(r=>setTimeout(r,10));});
 assert.equal(streams.length,2);
 await act(async()=>streams[1].enqueue(packet(2)));
 assert.doesNotMatch(document.body.textContent,/επανασύνδεση/);assert.equal(document.querySelector('textarea').disabled,false);
 assert.equal(calls.filter(p=>p.endsWith('/stop')).length,0,'a dropped stream never sends STOP by itself');
 refuse=true;
 await act(async()=>{streams[1].close();await new Promise(r=>setTimeout(r,10));document.dispatchEvent(new dom.window.Event('visibilitychange'));await new Promise(r=>setTimeout(r,10));});
 assert.match(document.body.textContent,/Η πρόσβαση διακόπηκε/);assert.equal(document.querySelector('img'),null);
 const attempts=calls.filter(p=>p.endsWith('/stream')).length;
 await act(async()=>{document.dispatchEvent(new dom.window.Event('visibilitychange'));await new Promise(r=>setTimeout(r,10));});
 assert.equal(calls.filter(p=>p.endsWith('/stream')).length,attempts,'no retry after the server ended the session');
});

test('touchpad mode like AnyDesk: finger moves a visible pointer, tap clicks there, two fingers right-click and scroll, double-tap-hold drags',async t=>{
 const {module,dom,React,act,root}=await mount(t);
 dom.window.matchMedia=q=>({matches:q==='(pointer: coarse)',addEventListener(){},removeEventListener(){}});
 const sent=[],encoder=new TextEncoder();let stream;localStorage.setItem('token','creator');
 const request=async(path,options={})=>{if(path.endsWith('/stream'))return new ReadableStream({start(c){stream=c;options.signal.addEventListener('abort',()=>{try{c.close();}catch{}});}});if(path.endsWith('/input'))sent.push(JSON.parse(options.body));return {};};
 await act(async()=>root.render(React.createElement(module.exports.default,{id:'tp',request})));
 await act(async()=>stream.enqueue(encoder.encode(`data: ${JSON.stringify({storeName:'S',terminalName:'P',frame:{sequence:1,jpeg:'/9j/YQ==',width:1600,height:900},frameAgeMs:0,files:[]})}\n\n`)));
 const img=document.querySelector('img'),pad=document.querySelector('[data-touchpad]');img.getBoundingClientRect=()=>({left:0,top:0,width:600,height:300});
 assert.equal(pad.dataset.touchpad,'on','phones start in touchpad mode');assert.ok(document.querySelector('[data-remote-pointer]'),'pointer is drawn on the remote screen');
 const touch=(type,points)=>{const e=new dom.window.Event(type,{bubbles:true,cancelable:true});Object.defineProperty(e,'touches',{value:points.map(([x,y])=>({clientX:x,clientY:y}))});pad.dispatchEvent(e);return e;};
 const settle=()=>new Promise(r=>setTimeout(r,5));
 // One finger: move 100px right on a 600px wide screen => pointer x 0.5 + 100/600*1.2 = 0.7
 await act(async()=>{touch('touchstart',[[10,10]]);touch('touchmove',[[60,10]]);touch('touchmove',[[110,10]]);await settle();touch('touchend',[]);await settle();});
 const moves=sent.filter(x=>x.type==='move');assert.ok(moves.length>=1);assert.ok(Math.abs(moves.at(-1).x-.7)<1e-9);assert.equal(moves.at(-1).y,.5);
 assert.equal(sent.some(x=>x.type==='click'),false,'a drag is not a click');
 assert.match(document.querySelector('[data-remote-pointer]').style.left,/^70(\.0+\d*)?%$/);
 // Tap: left click where the pointer is, not where the finger touched.
 await act(async()=>{touch('touchstart',[[500,250]]);touch('touchend',[]);await settle();});
 assert.deepEqual(sent.at(-1),{type:'click',button:'left',x:moves.at(-1).x,y:.5});
 await new Promise(r=>setTimeout(r,350));
 // Two-finger tap: right click.
 await act(async()=>{touch('touchstart',[[100,100],[140,100]]);touch('touchend',[]);await settle();});
 assert.equal(sent.at(-1).type,'click');assert.equal(sent.at(-1).button,'right');
 // Two-finger drag down 65px: two wheel steps.
 const before=sent.length;
 await act(async()=>{touch('touchstart',[[100,100],[140,100]]);touch('touchmove',[[100,165],[140,165]]);touch('touchend',[]);await settle();});
 assert.deepEqual(sent.slice(before),[{type:'wheel',direction:1},{type:'wheel',direction:1}]);
 await new Promise(r=>setTimeout(r,350));
 // Double tap and hold, then drag: button down, moves, button up.
 const mark=sent.length;
 await act(async()=>{touch('touchstart',[[300,150]]);touch('touchend',[]);await settle();touch('touchstart',[[300,150]]);touch('touchmove',[[330,150]]);await settle();touch('touchend',[]);await settle();});
 const drag=sent.slice(mark).map(x=>x.type==='button'?x.action:x.type);
 assert.deepEqual([drag[0],drag[1],drag.at(-1)],['click','down','up']);assert.ok(drag.includes('move'));
 // Desktop users can switch back to direct touch.
 await act(async()=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Touchpad')).click());
 assert.equal(pad.dataset.touchpad,'off');assert.equal(document.querySelector('[data-remote-pointer]'),null);
});
