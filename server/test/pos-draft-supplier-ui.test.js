import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {canAssignPosInvoiceSupplier,showPosPurchaseSupplier,applyPosSupplierToDraft} from '../../client/src/components/commerce/posPurchaseSupplier.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const supplier={id:'supplier',name:'Verified <issuer>',taxId:'099939837'};
function fixture(overrides={}){
 const dom=new JSDOM('<main></main><section id="editor"><div class="po-modal-title"><div><b>[Χωρίς προμηθευτή]</b></div></div><div class="po-order-meta"><select data-order-supplier><option value="">Χωρίς</option></select><input data-order-invoice value="UNSAVED"><input data-order-description value="UNSAVED DESCRIPTION"></div><button data-create-invoice-supplier></button><table><tbody><tr><td>UNCHANGED LINE</td></tr></tbody></table></section>');
 const document=dom.window.document,root=document.querySelector('main'),parent=document.querySelector('#editor'),calls=[],linked=[];
 const order={id:'order',storeId:'A',status:'NEW',sourceType:'POS_OCR_DRAFT',sourceDocumentId:'doc',mydataIssuerVat:supplier.taxId,mydataIssuerName:null,...overrides};
 let current=true;
 const api=(path,options={})=>new Promise((resolve,reject)=>calls.push({path,options,resolve,reject}));
 const modal=html=>{
  const screen=document.createElement('div');screen.className='po-modal-overlay';screen.innerHTML=html;document.body.append(screen);
  screen.addEventListener('click',event=>{if(event.target===screen||event.target.closest('[data-po-close]'))screen.remove()});return screen;
 };
 const open=()=>showPosPurchaseSupplier({root,parent,order,api,modal,esc,current:()=>current,onLinked:result=>{linked.push(result);applyPosSupplierToDraft(parent,order,result.supplier)}});
 const preview=(patch={})=>({eligible:true,needsTaxId:false,taxIdFixed:true,orderId:order.id,storeId:order.storeId,issuer:{taxId:supplier.taxId,name:supplier.name,nameSource:'AADE'},existingSupplier:null,previewToken:'verified-proof',...patch});
 const confirm=screen=>{const original=screen.querySelector('[name=confirmOriginal]');original.checked=true;original.dispatchEvent(new dom.window.Event('change',{bubbles:true}))};
 const submit=screen=>screen.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
 const type=(screen,value)=>{const tax=screen.querySelector('[name=taxId]');tax.value=value;tax.dispatchEvent(new dom.window.Event('input',{bubbles:true}))};
 return {dom,document,root,parent,order,calls,linked,open,preview,confirm,submit,type,setCurrent:value=>current=value};
}

test('supplier assignment is limited to an explicit ordinary POS grant and an initial unlinked draft',()=>{
 const order={id:'o',storeId:'A',status:'NEW',sourceType:'POS_OCR_DRAFT'},context={store:{id:'A'},canCreateInvoiceSupplier:true};
 assert.equal(canAssignPosInvoiceSupplier(order,context),true);
 assert.equal(canAssignPosInvoiceSupplier({...order,sourceType:null},context),true,'manual drafts are supported');
 for(const grant of [undefined,false,'true',1])assert.equal(canAssignPosInvoiceSupplier(order,{...context,canCreateInvoiceSupplier:grant}),false);
 assert.equal(canAssignPosInvoiceSupplier(order,null),false,'BackOffice keeps its own supplier correction');
 assert.equal(canAssignPosInvoiceSupplier(order,{...context,staffCapabilities:[]}),false,'staff keeps its existing capability flow');
 for(const patch of [{storeId:'B'},{supplierId:'linked'},{reopenVersion:1},{awaitingInvoice:true},{status:'FINAL'},{status:'INVOICED'},{status:'ARCHIVED'},{sourceType:'OTHER'},{sourceType:null,sourceDocumentId:'unowned'}]){
  assert.equal(canAssignPosInvoiceSupplier({...order,...patch},context),false,JSON.stringify(patch));
 }
});

test('missing myDATA issuer name can use official preview and link once without remounting dirty draft fields',async()=>{
 const f=fixture();try{
  const invoice=f.parent.querySelector('[data-order-invoice]'),description=f.parent.querySelector('[data-order-description]'),line=f.parent.querySelector('tr');
  const screen=f.open();assert.equal(f.open(),undefined,'one supplier dialog per draft');
  assert.equal(f.calls[0].path,'/api/purchase-orders/order/issuer-supplier-preview?storeId=A');
  f.calls[0].resolve(f.preview());await tick();
  assert.equal(screen.querySelector('[data-pos-supplier-tax-entry]').hidden,true);
  assert.equal(screen.querySelector('[data-pos-supplier-name]').textContent,supplier.name);
  assert.equal(screen.querySelector('issuer'),null,'verified names are rendered as text');
  assert.match(screen.querySelector('[data-pos-supplier-source]').textContent,/ΑΑΔΕ/);
  assert.equal(screen.querySelector('[type=submit]').disabled,true);
  f.confirm(screen);f.submit(screen);f.submit(screen);
  assert.equal(f.calls.length,2,'double submit produces one mutation');
  assert.equal(f.calls[1].path,'/api/purchase-orders/order/issuer-supplier');
  assert.deepEqual(JSON.parse(f.calls[1].options.body),{storeId:'A',previewToken:'verified-proof'});
  screen.dispatchEvent(new f.dom.window.MouseEvent('click',{bubbles:true}));assert.equal(screen.isConnected,true,'pending link cannot be dismissed');
  f.calls[1].resolve({supplier,created:true,linked:true,replay:false});await tick();
  assert.equal(f.linked.length,1);assert.equal(screen.isConnected,false);assert.equal(f.parent.dataset.posSupplierDialog,undefined);
  assert.equal(f.parent.querySelector('[data-order-supplier]').value,supplier.id);assert.equal(f.order.supplierId,supplier.id);
  assert.equal(f.parent.querySelector('[data-order-invoice]'),invoice);assert.equal(invoice.value,'UNSAVED');
  assert.equal(f.parent.querySelector('[data-order-description]'),description);assert.equal(description.value,'UNSAVED DESCRIPTION');
  assert.equal(f.parent.querySelector('tr'),line);assert.equal(line.textContent,'UNCHANGED LINE');
  assert.equal(f.parent.querySelector('[data-create-invoice-supplier]'),null);assert.match(f.parent.querySelector('[role=status]').textContent,/ίδιο πρόχειρο/);
 }finally{f.dom.window.close()}
});

test('manual draft requires official AFM lookup, invalidates an edited AFM and reuses the matched existing supplier',async()=>{
 const f=fixture({sourceType:null,sourceDocumentId:null,mydataIssuerVat:null});try{
  const screen=f.open();f.calls[0].resolve(f.preview({needsTaxId:true,taxIdFixed:false,issuer:null,previewToken:null}));await tick();
  const lookup=screen.querySelector('[data-pos-supplier-lookup]');assert.equal(screen.querySelector('[data-pos-supplier-tax-entry]').hidden,false);
  f.type(screen,'123');assert.equal(lookup.disabled,true);
  f.type(screen,supplier.taxId);lookup.click();
  assert.equal(f.calls[1].path,`/api/purchase-orders/order/issuer-supplier-preview?storeId=A&taxId=${supplier.taxId}`);
  f.calls[1].resolve(f.preview({taxIdFixed:false}));await tick();f.confirm(screen);assert.equal(screen.querySelector('[type=submit]').disabled,false);
  f.type(screen,'123456789');assert.equal(screen.querySelector('[type=submit]').disabled,true);assert.equal(screen.querySelector('[data-pos-supplier-result]').hidden,true);
  f.type(screen,supplier.taxId);lookup.click();
  const existing={...supplier,name:'Existing card name'};
  f.calls[2].resolve(f.preview({taxIdFixed:false,existingSupplier:existing,previewToken:'reuse-proof'}));await tick();
  assert.equal(screen.querySelector('[type=submit]').textContent,'Σύνδεση υπάρχοντος προμηθευτή');
  assert.match(screen.querySelector('[data-pos-supplier-existing]').textContent,/Existing card name/);assert.equal(screen.querySelector('input[name=name]'),null);
  f.confirm(screen);f.submit(screen);assert.deepEqual(JSON.parse(f.calls[3].options.body),{storeId:'A',previewToken:'reuse-proof'});
  f.calls[3].resolve({supplier:existing,created:false,linked:true,replay:false});await tick();
  assert.equal(f.order.supplierName,existing.name);assert.equal(f.parent.querySelector('[data-order-supplier]').options.length,2);
  assert.equal(f.calls.some(call=>/\/api\/commerce\/suppliers/.test(call.path)),false);
 }finally{f.dom.window.close()}
});

test('late lookup after edited AFM cannot restore proof for the previous value',async()=>{
 const f=fixture({sourceType:null,sourceDocumentId:null});try{
  const screen=f.open();f.calls[0].resolve(f.preview({needsTaxId:true,taxIdFixed:false,issuer:null,previewToken:null}));await tick();
  f.type(screen,supplier.taxId);screen.querySelector('[data-pos-supplier-lookup]').click();
  f.type(screen,'123456789');f.calls[1].resolve(f.preview({taxIdFixed:false}));await tick();
  assert.equal(screen.querySelector('[name=taxId]').value,'123456789');assert.equal(screen.querySelector('[data-pos-supplier-result]').hidden,true);
  f.confirm(screen);f.submit(screen);assert.equal(f.calls.length,2);assert.equal(f.linked.length,0);
 }finally{f.dom.window.close()}
});

test('cancellation and stale store or closed draft discard preview without a write',async()=>{
 for(const invalidate of [f=>f.setCurrent(false),f=>f.parent.remove(),(f,screen)=>screen.querySelector('[data-po-close]').click()]){
  const f=fixture();try{
   const screen=f.open();invalidate(f,screen);f.calls[0].resolve(f.preview());await tick();f.confirm(screen);f.submit(screen);
   assert.equal(f.calls.length,1);assert.equal(f.linked.length,0);
  }finally{f.dom.window.close()}
 }
 const f=fixture();try{
  const screen=f.open();f.calls[0].resolve(f.preview());await tick();screen.querySelector('[data-po-close]').click();
  assert.equal(f.calls.length,1);assert.equal(f.parent.dataset.posSupplierDialog,undefined);assert.ok(f.open(),'cancelled dialog can be reopened');
 }finally{f.dom.window.close()}
});

test('server permission denial and failed save expose the reason and require a fresh proof',async()=>{
 const f=fixture();try{
  const screen=f.open();f.calls[0].reject(new Error('Δεν έχεις δικαίωμα δημιουργίας προμηθευτή.'));await tick();
  assert.match(screen.querySelector('[role=alert]').textContent,/δικαίωμα/);assert.equal(screen.querySelector('[type=submit]').disabled,true);
  screen.querySelector('[data-pos-supplier-retry]').click();f.calls[1].resolve(f.preview());await tick();f.confirm(screen);f.submit(screen);
  f.calls[2].reject(new Error('Το πρόχειρο έχει ήδη συνδεθεί σε προμηθευτή.'));await tick();
  assert.equal(f.linked.length,0);assert.match(screen.querySelector('[role=alert]').textContent,/ήδη συνδεθεί/);
  assert.equal(screen.querySelector('[type=submit]').disabled,true);assert.equal(screen.querySelector('[data-pos-supplier-result]').hidden,true);
  f.confirm(screen);f.submit(screen);assert.equal(f.calls.length,3,'failed mutation cannot reuse the prior proof');
 }finally{f.dom.window.close()}
});

test('late successful mutation after workspace change does not update another visible draft',async()=>{
 const f=fixture();try{
  const screen=f.open();f.calls[0].resolve(f.preview());await tick();f.confirm(screen);f.submit(screen);f.setCurrent(false);
  f.calls[1].resolve({supplier,created:true,linked:true,replay:false});await tick();
  assert.equal(f.linked.length,0);assert.equal(f.parent.querySelector('[data-order-supplier]').value,'');
 }finally{f.dom.window.close()}
});

test('actual POS access revalidation gates the action and same mounted invoice keeps dirty fields and lines after linking',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid/store/A'});
 const keys=['window','document','navigator','localStorage','sessionStorage','HTMLElement','Event','MutationObserver','FormData','IS_REACT_ACT_ENVIRONMENT'];
 const previous=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[key]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React;
 const compiled=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/store/PosPurchaseOrdersModal.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom','react-dom/client','react/jsx-runtime','pdfjs-dist/build/pdf.worker.min.mjs?url','pdfjs-dist/build/pdf.mjs'],loader:{'.css':'empty'}});
 const module={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
 const Modal=module.exports.default,root=createRoot(document.querySelector('#root')),calls=[];
 let allowed=false;
 const order={id:'order',storeId:'A',storeName:'Store A',status:'NEW',sourceType:'POS_OCR_DRAFT',sourceDocumentId:'doc',invoiceNumber:'ORIGINAL',mydataIssuerVat:supplier.taxId,mydataIssuerName:null};
 const line={id:'line',orderId:'order',description:'Original invoice line',quantity:3,unitCost:1,vatRate:24,netAmount:3,grossAmount:3.72};
 const api=async(path,options={})=>{
  calls.push({path,options});
  if(path.endsWith('/access'))return {access:{purchaseOrders:true,createInvoiceSupplier:allowed}};
  if(path.startsWith('/api/purchase-orders/report?'))return {stores:[{id:'A',name:'Store A'}],suppliers:[],orders:[order],summary:{count:1}};
  if(path==='/api/purchase-orders/order/detail')return {order:{...order},lines:[{...line}],totals:{quantity:3,net:3,gross:3.72}};
  if(path.endsWith('/reconcile-ocr-total'))return {ok:true};
  if(path.includes('/issuer-supplier-preview?'))return {eligible:true,needsTaxId:false,taxIdFixed:true,orderId:'order',storeId:'A',issuer:{...supplier,nameSource:'AADE'},existingSupplier:null,previewToken:'mounted-proof'};
  if(path.endsWith('/issuer-supplier')&&options.method==='POST')return {supplier,created:true,linked:true,replay:false};
  throw new Error(`Unexpected request ${path}`);
 };
 const render=async()=>act(async()=>{root.render(React.createElement(Modal,{api,store:{id:'A',name:'Store A'},onClose:()=>{}}));await new Promise(resolve=>setTimeout(resolve,10))});
 const click=async node=>{assert.ok(node,'click target exists');await act(async()=>{node.click();await tick()})};
 try{
  await render();await click(document.querySelector('[data-po-open=order]'));
  assert.equal(document.querySelector('[data-create-invoice-supplier]'),null);assert.equal(calls.some(call=>call.path.includes('issuer-supplier')),false);
  await act(async()=>root.render(null));allowed=true;await render();await click(document.querySelector('[data-po-open=order]'));
  assert.equal(calls.filter(call=>call.path.endsWith('/access')).length,2,'grant is reread when workspace opens');
  assert.equal(document.querySelector('[data-correct-supplier]'),null,'ordinary POS does not acquire BackOffice correction');
  const editor=document.querySelector('.pos-po-modal'),invoice=editor.querySelector('[data-order-invoice]'),description=editor.querySelector('[data-order-description]'),lineNode=editor.querySelector('[data-line-edit=line]').closest('tr');
  invoice.value='DIRTY INVOICE';description.value='DIRTY DESCRIPTION';
  const before=calls.length;await click(editor.querySelector('[data-create-invoice-supplier]'));
  const form=document.querySelector('[data-pos-supplier-form]');await click(form.elements.confirmOriginal);await click(form.querySelector('[type=submit]'));
  assert.equal(document.querySelector('[data-pos-supplier-form]'),null);assert.equal(document.querySelector('.pos-po-modal'),editor);
  assert.equal(editor.querySelector('[data-order-invoice]'),invoice);assert.equal(invoice.value,'DIRTY INVOICE');assert.equal(description.value,'DIRTY DESCRIPTION');
  assert.equal(editor.querySelector('[data-line-edit=line]').closest('tr'),lineNode);assert.equal(editor.querySelector('[data-order-supplier]').value,supplier.id);
  assert.equal(editor.querySelector('[data-create-invoice-supplier]'),null);
  assert.deepEqual(calls.slice(before).map(call=>[call.path,call.options.method||'GET']),[['/api/purchase-orders/order/issuer-supplier-preview?storeId=A','GET'],['/api/purchase-orders/order/issuer-supplier','POST']]);
  assert.deepEqual(JSON.parse(calls.at(-1).options.body),{storeId:'A',previewToken:'mounted-proof'});
 }finally{await act(async()=>root.unmount());dom.window.close();for(const[key,value]of previous){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key]}}
});
