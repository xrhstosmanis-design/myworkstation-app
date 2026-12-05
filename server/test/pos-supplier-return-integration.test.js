import test from 'node:test';
import assert from 'node:assert/strict';
import {withMountedPos} from './helpers/pos-modern-fixture.mjs';

for(const finalize of [false,true])test(`actual POS supplier return ${finalize?'finalization clears only matching cart':'draft preserves cart'} without fiscal or stock issuance`,async()=>{
 const writes=[],notes=[];let lines=[];
 await withMountedPos({apiOverride:async(path,options)=>{
  if(!path.startsWith('/api/logistics/'))return undefined;
  if(options?.method==='POST'){writes.push({path,body:JSON.parse(options.body)});if(path.endsWith('/finalize')){notes[0].status='FINALIZED_LOCAL';return {storeId:'A',documentNumber:'SERVER-A-1',stockChanged:false}}lines=JSON.parse(options.body).lines;notes.push({id:'note',storeId:'A',documentNumber:'SERVER-A-1',supplierId:'supplier',recipientName:'Supplier',status:'DRAFT'});return {storeId:'A',id:'note',documentNumber:'SERVER-A-1'};}
  if(path.includes('/suppliers?'))return [{id:'supplier',name:'Supplier',address:'Test address'}];
  if(path.includes('/exchange?'))return {storeId:'A',noteId:'note',outgoing:lines,received:[],candidates:[],stockPosted:false,providerAvailable:false};
  if(path.includes('/note?'))return {storeId:'A',note:notes[0],lines};
  return {storeId:'A',items:notes};
 },run:async({dom,act,click,calls})=>{
  await click(document.querySelector('.standard-quick>div>button'));assert.equal(document.querySelectorAll('.standard-line').length,1);
  await click([...document.querySelectorAll('.standard-action-bar>button')].find(button=>button.textContent==='ΔΕΛΤΙΟ ΕΠΙΣΤΡΟΦΗΣ'));
  const dialog=document.querySelector('[aria-label="Επιστροφές και ανταλλαγές προμηθευτή"]');assert.ok(dialog);
  await act(async()=>{const select=dialog.querySelector('select');select.value='supplier';select.dispatchEvent(new dom.window.Event('change',{bubbles:true}))});
  await act(async()=>{const text=dialog.querySelector('textarea');Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype,'value').set.call(text,'Synthetic supplier return');text.dispatchEvent(new dom.window.Event('input',{bubbles:true}))});
  await click([...dialog.querySelectorAll('button')].find(button=>button.textContent===(finalize?'Οριστικοποίηση δελτίου':'Αποθήκευση πρόχειρου')));
  assert.equal(writes.length,finalize?2:1);assert.equal(document.querySelectorAll('.standard-line').length,finalize?0:1);assert.equal(writes[0].body.storeId,'A');assert.ok(writes[0].body.requestId);assert.equal(writes[0].body.lines.length,1);assert.match(document.body.textContent,/SERVER-A-1/);
  assert.ok(writes.every(row=>!row.path.includes('issue-with-stock')));assert.ok(!calls.some(row=>/checkout|\/ftext-cash\/requests|rbs-capdriver-v1\/requests/.test(row.path)&&row.options?.method==='POST'));
 }});
});

test('actual POS does not expose supplier return entry or fetch logistics without supplierReturnsPos',async()=>{
 await withMountedPos({apiOverride:async path=>/^\/api\/store-pos\/stores\/[^/]+$/.test(path)?{products:[],access:{supplierReturnsPos:false},layout:{quickKeys:[],categories:[]}}:undefined,run:async({calls})=>{assert.ok(![...document.querySelectorAll('.standard-action-bar>button')].some(button=>button.textContent==='ΔΕΛΤΙΟ ΕΠΙΣΤΡΟΦΗΣ'));assert.ok(!calls.some(row=>row.path.startsWith('/api/logistics/')))}});
});
