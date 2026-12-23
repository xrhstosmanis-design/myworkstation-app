import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {pdfWorkerUrlPlugin} from './helpers/pdf-worker-url-plugin.mjs';

for(const view of ['SHIFT','RETURN'])test(`mounted ${view} history reaches older sales and searches without a financial write`,async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'];
 const old=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React;
 const component=view==='SHIFT'?'StoreShiftTransactionsModal.jsx':'StorePosStandardModals.jsx';
 const compiled=await build({entryPoints:[fileURLToPath(new URL(`../../client/src/components/store/${component}`,import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom','react/jsx-runtime'],loader:{'.css':'empty'},plugins:[pdfWorkerUrlPlugin()]});
 const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);
 const calls=[],store={id:'store',name:'Virtual'},operator={id:'operator',employeeId:'employee'},openSession={id:'shift',openedAt:'2026-12-15T10:00:00Z',terminalPos:'MAIN'};
 const makeSale=(id,total,description)=>({id,sessionId:'shift',operatorEmployeeId:'employee',source:'POS',fiscalStatus:'NON_FISCAL',total,receiptNumber:id,occurredAt:'2026-12-15T13:28:00Z',lines:[{id:'line-'+id,description,quantity:1,unitPrice:total,lineTotal:total}],payments:[{method:'CASH',amount:total}]});
 const older=makeSale('receipt-1650',16.50,'OLDER VIRTUAL SALE'),newer=makeSale('receipt-new',7.25,'NEWER VIRTUAL SALE');
 const api=async(path,opts)=>{assert.equal(opts?.method||'GET','GET');calls.push(path);if(!path.includes('sales/recent'))return {store,openSession,recent:[],myPayments:[]};const p=new URL(path,'https://isolated.invalid').searchParams;assert.equal(p.get('view'),view);assert.equal(p.get('history'),'1');const page=Number(p.get('page'));const found=page===2||p.get('q')==='16,50'||p.get('sort')==='oldest';return {store,rows:[found?older:newer],pageInfo:{page,hasMore:!found}}};
 const props={api,store,operator,allowAll:false,active:'RETURN',cart:[],onClose(){},setMessage(){},setError(e){throw Error(e)}};const root=createRoot(document.getElementById('root'));
 const settle=fn=>act(async()=>{await fn();await new Promise(r=>setTimeout(r,15))});const button=label=>[...document.querySelectorAll('button')].find(b=>b.textContent===label);
 try{
  await settle(()=>root.render(React.createElement(m.exports.default,props)));assert.match(document.body.textContent,/NEWER VIRTUAL SALE/);assert.doesNotMatch(document.body.textContent,/OLDER VIRTUAL SALE/);
  await settle(()=>button('Επόμενη').click());assert.match(document.body.textContent,/OLDER VIRTUAL SALE/);assert.match(document.body.textContent,/Σελίδα 2/);assert.equal(button('Επόμενη').disabled,true);
  await settle(()=>button('Προηγούμενη').click());assert.match(document.body.textContent,/NEWER VIRTUAL SALE/);
  const input=document.querySelector('[aria-label="Ποσό, ώρα ή αριθμός απόδειξης"]');await settle(()=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(input,'16,50');input.dispatchEvent(new window.Event('input',{bubbles:true}));input.dispatchEvent(new window.Event('change',{bubbles:true}))});
  await settle(()=>button('Αναζήτηση').click());assert.match(document.body.textContent,/OLDER VIRTUAL SALE/);assert.match(document.body.textContent,/Σελίδα 1/);
  const q=new URL(calls.filter(p=>p.includes('sales/recent')).at(-1),'https://isolated.invalid').searchParams;assert.equal(q.get('q'),'16,50');assert.equal(q.get('sessionId'),'shift');
  await settle(()=>button('Καθαρισμός').click());const select=document.querySelector('[aria-label="Σειρά πωλήσεων"]');await settle(()=>{select.value='oldest';select.dispatchEvent(new window.Event('change',{bubbles:true}))});assert.match(document.body.textContent,/OLDER VIRTUAL SALE/);
 }finally{await act(async()=>root.unmount());dom.window.close();for(const k of keys){const d=old.get(k);if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]}}
});
