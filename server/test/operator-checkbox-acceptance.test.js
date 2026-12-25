import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {POS_PERMISSIONS} from '../../shared/pos-operator-permissions.mjs';

test('current profile display rights refresh on catalog and access, never on unrelated responses',()=>{
 const src=fs.readFileSync(new URL('../src/middleware/auth.js',import.meta.url),'utf8');
 const body=src.match(/function exposeStorePosRuntimeAccess\(req,res,rights\)\{[\s\S]*?\n\}/)[0];
 const expose=vm.runInNewContext('('+body+')');
 for(const path of ['/api/store-pos/stores/A','/api/store-pos/stores/A/access?refresh=1']){
  let result;const res={json:x=>{result=x}};
  expose({method:'GET',originalUrl:path},res,{stockPos:true,hidePrinter:true,confirmDeleteSale:true});
  res.json({access:{purchaseOrders:true,stockPos:false},shiftClosePolicy:{showExpectedAmounts:false}});
  assert.equal(result.access.stockPos,true);assert.equal(result.access.purchaseOrders,true);assert.equal(result.access.hidePrinter,true);
  assert.equal(result.shiftClosePolicy.showExpectedAmounts,false);
  assert.equal(result.access.supplierReturnsPos,false,'a missing explicit supplier-return grant remains disabled');
  const nextRes={json:x=>{result=x}};expose({method:'GET',originalUrl:path},nextRes,{stockPos:false,hidePrinter:false});
  nextRes.json({access:{purchaseOrders:false}});assert.equal(result.access.stockPos,false);assert.equal(result.access.hidePrinter,false);
 }
 for(const path of ['/api/store-pos/stores/A/customers','/api/store-pos/stores/A/sales/recent']){
  const res={json:x=>x},send=res.json;expose({method:'GET',originalUrl:path},res,{cash:true});assert.equal(res.json,send);
 }
});

test('payment and customer visibility target every actual entry while supplier dispatch stays available',()=>{
 const src=fs.readFileSync(new URL('../../client/src/components/store/StoreOperatorApp.jsx',import.meta.url),'utf8');
 const body=src.match(/function applyPosPermissionStyle\(access\)\{[\s\S]*?\n\}/)[0];
 const dom=new JSDOM('<head></head><body><div class="compact-store-mode"><div class="standard-action-bar"><button>CLEAR</button><button>HOLD</button><button>RETURN</button><button>DISPATCH</button><button class="pos-payments-action">PAYMENTS</button><button class="card">CARD</button><div class="standard-payment-end"><button class="iris">IRIS</button><button class="cash">CASH</button></div></div></div></body>');
 const apply=vm.runInNewContext('('+body+')',{document:dom.window.document,POS_PERMISSION_STYLE_ID:'test-rights'});
 apply({});const buttons=[...dom.window.document.querySelectorAll('button')];
 assert.notEqual(dom.window.getComputedStyle(buttons[3]).display,'none');
 for(const b of buttons.slice(4))assert.equal(dom.window.getComputedStyle(b).display,'none');
 apply({supplierPayment:true,cards:true,cash:true});for(const b of buttons.slice(3))assert.notEqual(dom.window.getComputedStyle(b).display,'none');
 const customerButton=dom.window.document.createElement('button');customerButton.className='customer-button';
 const customerDropdown=dom.window.document.createElement('div');customerDropdown.className='pos-credit-customer';
 dom.window.document.querySelector('.compact-store-mode').append(customerButton,customerDropdown);
 apply({customersPos:false});
 for(const entry of [customerButton,customerDropdown])assert.equal(dom.window.getComputedStyle(entry).display,'none');
 apply({customersPos:true});
 for(const entry of [customerButton,customerDropdown])assert.notEqual(dom.window.getComputedStyle(entry).display,'none');
 dom.window.close();
});

test('actual operator editor toggles every retained checkbox and preserves removed legacy values',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid/'});
 const keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'];
 const before=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
 const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React;
 const built=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/commerce/OperatorManagementPanel.jsx',import.meta.url))],bundle:true,write:false,platform:'node',format:'cjs',external:['react','react-dom','react-dom/client'],loader:{'.css':'empty'}});
 const m={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);
 const row={employeeId:'employee',displayName:'Fixture',role:'EMPLOYEE',active:true,posAccess:true,permissions:{stockBackoffice:true,mixedPaymentChange:true,centralCashPos:true,editDescription:true},backofficeMenu:{reports:true},backofficeTabs:{events:true},customerDisplay:{doubleScreen:true},backofficeAccess:true,powerUser:true};
 const saves=[];const api=async(path,options={})=>{if(options.method==='PATCH'){saves.push(JSON.parse(options.body));return {ok:true}}return {operators:[row]}};
 const root=createRoot(document.getElementById('root'));
 const click=async el=>act(async()=>{assert.ok(el);el.click();await new Promise(r=>setTimeout(r,5))});
 const find=text=>[...document.querySelectorAll('button')].find(x=>x.textContent.includes(text));
 try{
  await act(async()=>{root.render(React.createElement(m.exports.default,{api,store:{id:'A'},onClose(){}}));await new Promise(r=>setTimeout(r,10))});
  await click(document.querySelector('[title="Διόρθωση"]'));
  const boxes=[...document.querySelectorAll('.om-modal input[type="checkbox"]')];
  // Freeze the retained rights explicitly: a new shared key needs a deliberate
  // acceptance update, not a silent checkbox-count increase.
  const legacyKeys=['orderSuggestionsPos','inventoryPos','inventoryMerge','postPurchaseInvoice','editInvoiceProductTaxonomy','editDescription','newProduct','stockPos','confirmDeleteSale','editPosButtons','closeWithoutPrint','deleteSaleReason','addBarcode','onlineBarcode','changeRetail','returnItems','customersPos','customerCardOnly','thirdPartyPayment','hidePrinter','supplierPayment','sameShiftPayments','transferAmount','shiftTransactionsPos','allShiftTransactionsPos','cash','initialCash','closeShift','cards'];
  assert.deepEqual(new Set(POS_PERMISSIONS.map(([key])=>key)),new Set([...legacyKeys,'supplierReturnsPos','createInvoiceSupplier','archivePurchaseInvoiceDraft','correctInvoiceSupplier','emailPurchaseOrder','cameraClipsPos','storeEmailRead','aiWalletPos']));
  assert.equal(boxes.find(box=>box.closest('label')?.textContent.includes('Βίντεο εξωτερικών καμερών'))?.checked,false);
  assert.equal(boxes.find(box=>box.closest('label')?.textContent.includes('Ανάλυση υπολοίπου AI'))?.checked,false);
  assert.equal(boxes.find(box=>box.closest('label')?.textContent.includes('Email καταστήματος (PoS)'))?.checked,false);
  assert.equal(new Set(POS_PERMISSIONS.map(([key])=>key)).size,POS_PERMISSIONS.length);
  const labelOf=box=>box.closest('label')?.textContent.trim();
  assert.deepEqual(new Set(boxes.map(labelOf)),new Set(['Πρόσβαση στις Πωλήσεις (PoS)','ενεργός',...POS_PERMISSIONS.map(([,label])=>label)]));
  assert.equal(boxes.length,POS_PERMISSIONS.length+2);
  const byKey=new Map(POS_PERMISSIONS.map(([key,label])=>[key,boxes.find(box=>labelOf(box)===label)]));
  for(const [key,box]of byKey){assert.ok(box,key+' has its actual checkbox');assert.equal(box.checked,Boolean(row.permissions[key]),key+' preserves its stored/default value');}
  const supplierReturnBox=byKey.get('supplierReturnsPos');assert.equal(supplierReturnBox.checked,false);
  const supplierCreateBox=byKey.get('createInvoiceSupplier');assert.equal(supplierCreateBox.checked,false);
  assert.equal(byKey.get('archivePurchaseInvoiceDraft').checked,false);
  for(const label of ["Τελική καταχώριση τιμολογίου", "Αλλαγή κατηγορίας, υποκατηγορίας και τμήματος ΦΠΑ"]){
    const box=boxes.find(input=>input.closest("label")?.textContent.includes(label));
    assert.ok(box);assert.equal(box.checked,false);
  }
  const proposalBox=boxes.find(b=>b.closest("label")?.textContent.includes("Πρόταση παραγγελίας στο POS"));assert.ok(proposalBox);assert.equal(proposalBox.checked,false);
  const newProductBox=boxes.find(b=>b.closest("label")?.textContent.includes("Νέο είδος"));assert.ok(newProductBox);assert.equal(newProductBox.checked,false);
  const noPrintBox=boxes.find(b=>b.closest("label")?.textContent.includes("Κλείσιμο χωρίς εκτύπωση"));assert.ok(noPrintBox);assert.equal(noPrintBox.checked,false);
  const inventoryBox=boxes.find(b=>b.closest("label")?.textContent.includes("Αποθήκη από POS"));assert.ok(inventoryBox);assert.equal(inventoryBox.checked,false);
  const mergeBox=boxes.find(b=>b.closest("label")?.textContent.includes("Συγχώνευση διπλοεγγραφών από POS"));assert.ok(mergeBox);assert.equal(mergeBox.checked,false);
  const metadataBox=boxes.find(b=>b.closest("label")?.textContent.includes("Επεξεργασία στοιχείων ειδών"));assert.ok(metadataBox);assert.equal(metadataBox.checked,true);
  for(const [key,box]of byKey){await click(box);assert.equal(box.checked,!Boolean(row.permissions[key]),key+' toggles independently');}
  assert.equal(supplierReturnBox.checked,true);await click(supplierReturnBox);assert.equal(supplierReturnBox.checked,false);await click(supplierReturnBox);assert.equal(supplierReturnBox.checked,true);
  assert.equal(metadataBox.checked,false);await click(metadataBox);
  assert.equal(proposalBox.checked,true);await click(proposalBox);assert.equal(proposalBox.checked,false);await click(proposalBox);
  await click(find('Δικαιώματα πρόσβασης'));
  const accessBoxes=[...document.querySelectorAll('.om-modal input[type="checkbox"]')];
  assert.equal(accessBoxes.length,2);
  const comparisonBox=accessBoxes.find(box=>box.closest('label')?.textContent==='Σύγκριση προμηθευτών στο POS');
  assert.ok(comparisonBox);
  assert.equal(comparisonBox.checked,false);
  for(const box of accessBoxes)await click(box);
  await click(find('Λοιπά'));assert.equal(document.querySelectorAll('.om-modal input[type="checkbox"]').length,0);
  await click(find('Καταχώρηση'));assert.equal(saves.length,1);
  const {supplierComparisonPos,...retainedPermissions}=saves[0].permissions;
  assert.equal(supplierComparisonPos,true);
  const enabledReviewed=Object.entries(retainedPermissions).filter(([key,value])=>value&&!['stockBackoffice','mixedPaymentChange','centralCashPos','editDescription'].includes(key)).map(([key])=>key);
  assert.deepEqual(new Set(enabledReviewed),new Set([...legacyKeys.filter(key=>key!=='editDescription'),'supplierReturnsPos','createInvoiceSupplier','archivePurchaseInvoiceDraft','correctInvoiceSupplier','emailPurchaseOrder','cameraClipsPos','storeEmailRead','aiWalletPos']));
  for(const [key]of POS_PERMISSIONS)assert.equal(saves[0].permissions[key],true,key+' round-trips through the actual editor save');
  for(const key of ['stockBackoffice','mixedPaymentChange','centralCashPos'])assert.equal(saves[0].permissions[key],true,key+' removed legacy value is preserved');
  assert.equal(saves[0].permissions.postPurchaseInvoice,true);
  assert.equal(saves[0].permissions.createInvoiceSupplier,true);
  assert.equal(saves[0].permissions.archivePurchaseInvoiceDraft,true);
  assert.equal(saves[0].permissions.editInvoiceProductTaxonomy,true);
  assert.equal(saves[0].permissions.orderSuggestionsPos,true);
  assert.equal(saves[0].permissions.inventoryPos,true);
  assert.equal(saves[0].permissions.inventoryMerge,true);
  assert.equal(saves[0].permissions.newProduct,true);assert.equal(saves[0].permissions.closeWithoutPrint,true);
  assert.equal(saves[0].permissions.centralCashPos,true);assert.equal(saves[0].permissions.editDescription,true);assert.equal(saves[0].backofficeMenu.orders,true);assert.equal(saves[0].backofficeMenu.reports,true);
  assert.equal(saves[0].backofficeTabs.events,true);assert.equal(saves[0].customerDisplay.doubleScreen,true);
  assert.equal(saves[0].backofficeAccess,true);assert.equal(saves[0].powerUser,true);
  assert.equal(saves[0].posAccess,true);assert.equal(saves[0].active,true);
 }finally{await act(async()=>root.unmount());dom.window.close();for(const [k,v] of before){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k]}}
});
