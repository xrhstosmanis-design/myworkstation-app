import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';

const compiled=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/commerce/exciseAllocation.js',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node'});
const module={exports:{}};new Function('module','exports',compiled.outputFiles[0].text)(module,module.exports);
const {installExciseAllocation}=module.exports;
const at='2026-12-28T08:00:00.000Z';
const row=(id,extra={})=>({id,description:id,supplierCode:id,quantity:2,invoiceUnit:'PIECE',stockUnitsPerInvoiceUnit:1,netAmount:4,exciseTotal:0,vatRate:24,updatedAt:at,...extra});
const excise=row('tax',{description:'Ειδικός Φόρος Κατανάλωσης(Ποσότητα * αξία)',supplierCode:'ΕΦΚ',quantity:1,netAmount:1.7});
async function screen(run,{order={},lines=[row('a'),row('b'),row('food',{vatRate:13}),excise],editable=true,fail=false}={}){
 const dom=new JSDOM('<body></body>'),had=Object.getOwnPropertyDescriptor(globalThis,'document');
 Object.defineProperty(globalThis,'document',{configurable:true,writable:true,value:dom.window.document});
 try{
  const modal=document.createElement('div'),calls=[];let refreshed=0;
  modal.innerHTML=lines.map(l=>`<div class="row"><span></span><span>${editable?`<button data-line-edit="${l.id}">✎</button><button data-line-delete="${l.id}">x</button>`:''}</span><button>code</button><button class="link desc" data-product-card="${l.id}">${l.description}</button></div>`).join('');
  document.body.append(modal);
  installExciseAllocation({modal,data:{order:{id:'o',storeId:'s',status:'NEW',sourceType:'POS_OCR_DRAFT',sourceDocumentId:'d',...order},lines},esc:String,money:v=>`${Number(v).toFixed(2)} €`,current:()=>true,refresh:async()=>{refreshed++},
   openModal:html=>{const w=document.createElement('div');w.id='dialog';w.innerHTML=html;document.body.append(w);return w},
   api:async(path,options)=>{calls.push({path,body:JSON.parse(options.body)});if(fail)throw new Error('Οι γραμμές άλλαξαν.');return {count:3}}});
  const q=s=>document.querySelector(s),type=(i,v)=>{const n=q(`[data-excise-value="${i}"]`);n.value=v;n.dispatchEvent(new dom.window.Event('input'))},pick=i=>{const n=q(`[data-excise-pick="${i}"]`);n.checked=true;n.dispatchEvent(new dom.window.Event('change'))};
  await run({q,type,pick,calls,all:s=>document.querySelectorAll(s),refreshed:()=>refreshed,tick:()=>new Promise(r=>setTimeout(r,5))});
 }finally{dom.window.close();if(had)Object.defineProperty(globalThis,'document',had);else delete globalThis.document}
}
test('the excise row offers one button, only for editable drafts',async()=>{
 await screen(({all,q})=>{assert.equal(all('[data-excise-allocate]').length,1);assert.equal(q('[data-line-edit="tax"]'),null);assert.ok(q('[data-line-edit="a"]'))});
 for(const options of [{editable:false},{order:{status:'FINAL',awaitingInvoice:true}},{order:{status:'INVOICED'}},{order:{sourceType:'OTHER'}},{lines:[row('a')]}])
  await screen(({all})=>assert.equal(all('[data-excise-allocate]').length,0),options);
});
test('printed amounts must add up; one request moves the tax and removes the row',()=>screen(async({q,type,all,calls,refreshed,tick})=>{
 q('[data-excise-allocate]').click();assert.equal(all('[data-excise-value]').length,2,'a different VAT rate would change the payable total');
 const save=q('[data-excise-save]');assert.equal(save.disabled,true);
 type(0,'0,40');assert.match(q('[data-excise-left]').textContent,/Μένουν 1\.30/);assert.equal(save.disabled,true);
 type(1,'2');assert.match(q('[data-excise-left]').textContent,/Περισσεύουν/);type(1,'1,305');assert.equal(save.disabled,true);type(1,'x');assert.equal(save.disabled,true);
 type(1,'1.30');assert.equal(save.disabled,false);save.click();save.click();await tick();
 assert.equal(calls.length,1);assert.equal(calls[0].path,'/api/purchase-orders/o/assistant-line-transfer');
 assert.deepEqual(calls[0].body.updates,[{id:'a',patch:{exciseTotal:.4}},{id:'b',patch:{exciseTotal:1.3}}]);assert.deepEqual(calls[0].body.deletions,['tax']);assert.equal(calls[0].body.snapshot.length,4);assert.deepEqual(calls[0].body.additions,[]);
 assert.equal(refreshed(),1);assert.equal(q('#dialog'),null);
}));
test('split per piece covers only ticked items and keeps every cent',()=>screen(async({q,pick,calls,tick})=>{
 q('[data-excise-allocate]').click();q('[data-excise-even]').click();assert.match(q('[data-excise-error]').textContent,/Τσέκαρε/);
 pick(0);pick(1);q('[data-excise-even]').click();q('[data-excise-save]').click();await tick();
 const values=calls[0].body.updates.map(u=>u.patch.exciseTotal);assert.equal(Math.round(values.reduce((a,b)=>a+b)*100),170);assert.equal(values[0],.43,'one piece of four');
},{lines:[row('a',{quantity:1}),row('b',{quantity:3,exciseTotal:0}),excise]}));
test('a refused save keeps the typed amounts',()=>screen(async({q,type,calls,refreshed,tick})=>{
 q('[data-excise-allocate]').click();type(0,'1,70');q('[data-excise-save]').click();await tick();
 assert.equal(calls.length,1);assert.match(q('[data-excise-error]').textContent,/άλλαξαν/);assert.equal(q('[data-excise-value="0"]').value,'1,70');assert.equal(q('[data-excise-save]').disabled,false);assert.equal(refreshed(),0);
},{fail:true}));
test('an excise-only change keeps the review state of the line',async()=>{
 const source=await readFile(new URL('../src/routes/purchase-orders.js',import.meta.url),'utf8');
 assert.match(source,/join\(\)==="exciseTotal"\)await tx\.\$executeRaw`UPDATE "PurchaseOrderLine" SET "resolutionStatus"=\$\{before\.resolutionStatus/);
});
