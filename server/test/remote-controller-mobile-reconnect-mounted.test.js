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
 await act(async()=>button('3×').click());assert.equal(document.querySelector('img').style.width,'300%');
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
