import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {JSDOM} from 'jsdom';
import React,{act} from 'react';

const compiled=await build({entryPoints:[new URL('../../client/src/components/store/StoreConsumptionMenu.jsx',import.meta.url).pathname],bundle:true,write:false,platform:'node',format:'cjs',external:['react','react-dom','react-dom/client'],loader:{'.css':'empty'},logLevel:'silent'}),module={exports:{}};
new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);const Menu=module.exports.default;
const reasons=['Λήξη','Φθορά','Λάθος παρασκευή'];
const flush=fn=>act(async()=>{await fn?.();await new Promise(resolve=>setTimeout(resolve,0))});
async function fixture(run,{request}={}){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','HTMLElement','Event','MutationObserver','IS_REACT_ACT_ENVIRONMENT'],previous=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
 const {createRoot}=await import('react-dom/client'),root=createRoot(document.getElementById('root')),host=document.getElementById('root'),calls=[],errors=[],messages=[];let done=0,closed=0;
 const api=async(path,options)=>{calls.push({path,body:JSON.parse(options.body),options});return request?request(path,options):{total:4,countsTurnover:false,receipt:false}};
 const cart=[{id:'p',name:'Synthetic item',quantity:2,salePrice:2},{id:'return',quantity:1,exchangeReturn:true}],initialCart=structuredClone(cart);
 const props={api,store:{id:'A',name:'Synthetic Store'},cart,onDone:()=>done++,onClose:()=>closed++,setError:value=>errors.push(value),setMessage:value=>messages.push(value)};
 const button=text=>[...host.querySelectorAll('button')].find(node=>node.textContent===text||node.querySelector('b')?.textContent===text);
 const click=text=>flush(()=>{const node=button(text);assert.ok(node,text);node.click()});
 try{await flush(()=>root.render(React.createElement(Menu,props)));await run({dom,root,host,props,cart,initialCart,calls,errors,messages,button,click,done:()=>done,closed:()=>closed,render:change=>flush(()=>root.render(React.createElement(Menu,{...props,...change}))),type:value=>flush(()=>{const input=host.querySelector('.store-consumption-reason input');assert.ok(input);Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new dom.window.Event('input',{bubbles:true}))})});}finally{await act(async()=>root.unmount());dom.window.close();for(const key of keys){const value=previous.get(key);if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key]}}
}

for(const reason of reasons)test(`destruction selects ${reason} without posting until explicit confirmation and posts exactly once`,()=>{
 let resolve;
 return fixture(async({host,calls,button,click,done,closed,messages})=>{
  for(const label of reasons)assert.equal(button(label),undefined,'No destruction choices outside destruction');
  await click('ΚΑΤΑΣΤΡΟΦΗ ΠΡΟΪΟΝΤΩΝ');assert.equal(calls.length,0);
  for(const label of reasons)assert.ok(button(label));
  await click(reason);assert.equal(calls.length,0,'Choosing an explanation is not confirmation');assert.equal(host.querySelector('.store-consumption-reason input').value,reason);
  const confirm=button('Καταχώριση καταστροφής');assert.ok(confirm);await flush(()=>{confirm.click();confirm.click()});assert.equal(calls.length,1);
  assert.equal(calls[0].path,'/api/store-pos/stores/A/consumption');assert.deepEqual(calls[0].body,{kind:'PRODUCT_DESTRUCTION',note:reason,items:[{productId:'p',quantity:2}]});
  assert.equal(done(),0);await flush(()=>resolve({total:4,countsTurnover:false,receipt:false}));assert.equal(done(),1);assert.equal(closed(),1);assert.match(messages[0],/δεν μετρά στον τζίρο/);
  assert.ok(calls.every(call=>!/(?:\/waste|\/checkout|rbs-capdriver-v1)$/.test(call.path)));
 },{request:()=>new Promise(yes=>resolve=yes)});
});

test('destruction retains mandatory editable explanation, cancels without writing and excludes exchange-return items',()=>fixture(async({host,calls,button,click,type,done,closed,cart,initialCart})=>{
 await click('ΚΑΤΑΣΤΡΟΦΗ ΠΡΟΪΟΝΤΩΝ');assert.equal(button('Καταχώριση καταστροφής').disabled,true);
 await click('Λήξη');await type('');assert.equal(button('Καταχώριση καταστροφής').disabled,true);await click('Καταχώριση καταστροφής');assert.equal(calls.length,0);
 await type('  Άλλη τεκμηριωμένη αιτία  ');await click('Καταχώριση καταστροφής');assert.deepEqual(calls[0].body,{kind:'PRODUCT_DESTRUCTION',note:'Άλλη τεκμηριωμένη αιτία',items:[{productId:'p',quantity:2}]});assert.equal(done(),1);assert.equal(closed(),1);assert.deepEqual(cart,initialCart);
}));

test('closing destruction selection performs no write and keeps the original cart',()=>fixture(async({host,calls,click,cart,initialCart,done,closed})=>{
 await click('ΚΑΤΑΣΤΡΟΦΗ ΠΡΟΪΟΝΤΩΝ');await click('Φθορά');await flush(()=>host.querySelector('.store-consumption-menu>header button').click());assert.equal(calls.length,0);assert.equal(done(),0);assert.equal(closed(),1);assert.deepEqual(cart,initialCart);
}));

test('rejected destruction preserves selected explanation and cart without completion or automatic retry',()=>fixture(async({host,calls,click,errors,cart,initialCart,done,closed})=>{
 await click('ΚΑΤΑΣΤΡΟΦΗ ΠΡΟΪΟΝΤΩΝ');await click('Φθορά');await click('Καταχώριση καταστροφής');assert.equal(calls.length,1);assert.match(errors[0],/synthetic rejection/);assert.equal(done(),0);assert.equal(closed(),0);assert.deepEqual(cart,initialCart);assert.equal(host.querySelector('.store-consumption-reason input').value,'Φθορά');
},{request:async()=>{throw Error('synthetic rejection')}}));

test('self-consumption remains separate and never inherits any destruction explanation',()=>fixture(async({calls,click,button})=>{
 await click('ΙΔΙΑ ΚΑΤΑΝΑΛΩΣΗ');assert.equal(calls.length,1);assert.deepEqual(calls[0].body,{kind:'SELF_CONSUMPTION',note:null,items:[{productId:'p',quantity:2}]});for(const reason of reasons)assert.equal(button(reason),undefined);
}));

test('destruction ignores callbacks and late outcomes from another store while the current store remains usable',()=>{
 const pending=[];
 return fixture(async({host,calls,button,click,render,done,closed,messages})=>{
  await click('ΚΑΤΑΣΤΡΟΦΗ ΠΡΟΪΟΝΤΩΝ');await click('Λήξη');const old=button('Καταχώριση καταστροφής'),stale=old[Object.keys(old).find(key=>key.startsWith('__reactProps$'))].onClick;
  const control={store:{id:'B',name:'Control Store'},cart:[{id:'control-product',name:'Control',quantity:7,salePrice:1}]};
  await render(control);await flush(()=>stale());assert.equal(calls.length,0);assert.equal(host.querySelector('[aria-label="Έτοιμες αιτιολογίες καταστροφής"]'),null);
  await render({store:{id:'A',name:'Synthetic Store'}});await flush(()=>stale());assert.equal(calls.length,0,'Returning to the same store must not revive an old callback');
  await click('ΚΑΤΑΣΤΡΟΦΗ ΠΡΟΪΟΝΤΩΝ');await click('Φθορά');await click('Καταχώριση καταστροφής');assert.equal(calls.length,1);assert.equal(host.querySelector('[aria-label="Κλείσιμο μενού καταστήματος"]').disabled,true);
  await render(control);await flush(()=>pending[0]({total:4,countsTurnover:false}));assert.equal(done(),0);assert.equal(closed(),0);assert.deepEqual(messages,[]);assert.match(host.querySelector('.store-consumption-summary').textContent,/7 τεμ/);
  await click('ΚΑΤΑΣΤΡΟΦΗ ΠΡΟΪΟΝΤΩΝ');await click('Λάθος παρασκευή');await click('Καταχώριση καταστροφής');assert.equal(calls.length,2);assert.equal(calls[1].path,'/api/store-pos/stores/B/consumption');assert.deepEqual(calls[1].body,{kind:'PRODUCT_DESTRUCTION',note:'Λάθος παρασκευή',items:[{productId:'control-product',quantity:7}]});await flush(()=>pending[1]({total:7,countsTurnover:false}));assert.equal(done(),1);assert.equal(closed(),1);
 },{request:()=>new Promise(resolve=>pending.push(resolve))});
});
