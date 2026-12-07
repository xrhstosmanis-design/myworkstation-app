export function canAssignPosInvoiceSupplier(order,context){
 return Boolean(context&&!context.staffCapabilities&&context.canCreateInvoiceSupplier===true
  &&order?.storeId===context.store?.id&&order.status==='NEW'&&!order.awaitingInvoice
  &&!order.supplierId&&!Number(order.reopenVersion)
  &&(order.sourceType==='POS_OCR_DRAFT'||!order.sourceType&&!order.sourceDocumentId));
}

export function applyPosSupplierToDraft(parent,order,supplier){
 const select=parent.querySelector('[data-order-supplier]');
 if(!select)return;
 let option=Array.from(select.options).find(row=>row.value===supplier.id);
 if(!option){option=select.ownerDocument.createElement('option');option.value=supplier.id;select.append(option)}
 option.textContent=`${supplier.name} · ΑΦΜ ${supplier.taxId}`;
 select.value=supplier.id;
 order.supplierId=supplier.id;
 order.supplierName=supplier.name;
 const title=parent.querySelector('.po-modal-title > div > b');
 if(title)title.textContent=`[${supplier.name}]`;
 parent.querySelector('[data-create-invoice-supplier]')?.remove();
 let notice=parent.querySelector('[data-pos-supplier-notice]');
 if(!notice){notice=parent.ownerDocument.createElement('p');notice.dataset.posSupplierNotice='';notice.setAttribute('role','status');parent.querySelector('.po-order-meta')?.after(notice)}
 notice.textContent=`Ο προμηθευτής ${supplier.name} συνδέθηκε στο ίδιο πρόχειρο τιμολογίου.`;
}

export function showPosPurchaseSupplier({root,parent,order,api,modal,esc,current,onLinked}){
 const valid=()=>root.isConnected&&parent.isConnected&&current();
 if(!valid()||parent.dataset.posSupplierDialog)return;
 parent.dataset.posSupplierDialog='1';
 const screen=modal(`<div class="po-modal-title blue"><h2>Προμηθευτής τιμολογίου</h2><button type="button" data-po-close>×</button></div>
  <form data-pos-supplier-form novalidate style="padding:20px;display:grid;gap:14px;font-size:18px">
   <p>Πρόχειρο <b>${esc(order.invoiceNumber||'Χωρίς αριθμό')}</b></p>
   <p data-pos-supplier-status role="status">Έλεγχος στοιχείων προμηθευτή…</p>
   <div data-pos-supplier-tax-entry hidden>
    <label>ΑΦΜ εκδότη<input name="taxId" inputmode="numeric" maxlength="9" pattern="[0-9]{9}" autocomplete="off" style="display:block;width:100%;min-height:44px"></label>
    <button type="button" data-pos-supplier-lookup disabled>Έλεγχος ΑΦΜ στην ΑΑΔΕ</button>
   </div>
   <section data-pos-supplier-result hidden>
    <p>ΑΦΜ: <b data-pos-supplier-tax></b></p>
    <p>Επωνυμία: <b data-pos-supplier-name></b></p>
    <p data-pos-supplier-source></p>
    <p data-pos-supplier-existing></p>
    <label><input name="confirmOriginal" type="checkbox"> Επιβεβαίωσα τον προμηθευτή στο πρωτότυπο τιμολογίου.</label>
   </section>
   <p role="alert" tabindex="-1"></p>
   <button type="button" data-pos-supplier-retry hidden>Επανάληψη ελέγχου</button>
   <button type="button" data-po-close>Άκυρο</button>
   <button type="submit" class="primary" disabled>Καταχώριση και σύνδεση προμηθευτή</button>
  </form>`);
 const form=screen.querySelector('[data-pos-supplier-form]'),tax=form.elements.taxId,original=form.elements.confirmOriginal;
 const entry=form.querySelector('[data-pos-supplier-tax-entry]'),result=form.querySelector('[data-pos-supplier-result]');
 const lookup=form.querySelector('[data-pos-supplier-lookup]'),retry=form.querySelector('[data-pos-supplier-retry]');
 const status=form.querySelector('[data-pos-supplier-status]'),error=form.querySelector('[role=alert]'),submit=form.querySelector('[type=submit]');
 let preview=null,generation=0,checking=false,saving=false,taxIdFixed=true;
 const alive=()=>valid()&&screen.isConnected;
 const update=()=>{
  tax.disabled=saving;
  lookup.disabled=saving||checking||!/^\d{9}$/.test(tax.value.trim());
  retry.disabled=saving||checking;
  original.disabled=saving||checking||!preview;
  submit.disabled=saving||checking||!preview||!original.checked;
  submit.textContent=saving?'Καταχώριση…':preview?.existingSupplier?'Σύνδεση υπάρχοντος προμηθευτή':'Καταχώριση και σύνδεση προμηθευτή';
  screen.querySelectorAll('[data-po-close]').forEach(button=>button.disabled=saving);
 };
 const clearPreview=()=>{preview=null;original.checked=false;result.hidden=true;error.textContent='';retry.hidden=true};
 const close=()=>{generation++;delete parent.dataset.posSupplierDialog;screen.remove()};
 screen.addEventListener('click',event=>{
  if(event.target===screen||event.target.closest('[data-po-close]')){
   if(saving){event.preventDefault();event.stopImmediatePropagation();return}
   generation++;delete parent.dataset.posSupplierDialog;
  }
 },{capture:true});
 tax.addEventListener('input',()=>{
  if(saving||taxIdFixed)return;
  generation++;checking=false;clearPreview();
  status.textContent='Έλεγξε το ΑΦΜ για να εμφανιστεί η επίσημη επωνυμία.';
  update();
 });
 original.addEventListener('change',update);
 async function loadPreview(value){
  if(!alive()||saving)return;
  const sequence=++generation;
  clearPreview();checking=true;status.textContent='Έλεγχος στοιχείων προμηθευτή…';update();
  const query=new URLSearchParams({storeId:order.storeId});
  if(value!==undefined)query.set('taxId',value);
  try{
   const data=await api(`/api/purchase-orders/${encodeURIComponent(order.id)}/issuer-supplier-preview?${query}`);
   if(!alive()||sequence!==generation)return;
   if(data?.eligible!==true||data.orderId!==order.id||data.storeId!==order.storeId)throw new Error('Δεν επιβεβαιώθηκε ο έλεγχος για αυτό το πρόχειρο.');
   taxIdFixed=data.taxIdFixed===true;
   entry.hidden=taxIdFixed;
   if(data.needsTaxId===true){
    if(taxIdFixed)throw new Error('Δεν επιβεβαιώθηκε το ΑΦΜ του εκδότη.');
    status.textContent='Συμπλήρωσε το ΑΦΜ εκδότη από το πρωτότυπο τιμολογίου.';
    tax.focus();return;
   }
   const issuer=data.issuer,existing=data.existingSupplier;
   if(typeof data.previewToken!=='string'||!data.previewToken||!/^\d{9}$/.test(issuer?.taxId||'')
    ||!issuer?.name||!['MYDATA','AADE'].includes(issuer.nameSource)
    ||existing&&(!existing.id||!existing.name||existing.taxId!==issuer.taxId))throw new Error('Δεν επιβεβαιώθηκαν τα στοιχεία του προμηθευτή.');
   preview=data;
   tax.value=issuer.taxId;
   form.querySelector('[data-pos-supplier-tax]').textContent=issuer.taxId;
   form.querySelector('[data-pos-supplier-name]').textContent=issuer.name;
   form.querySelector('[data-pos-supplier-source]').textContent=issuer.nameSource==='AADE'?'Στοιχεία από την ΑΑΔΕ.':'Στοιχεία εκδότη από το myDATA.';
   form.querySelector('[data-pos-supplier-existing]').textContent=existing?`Υπάρχει ήδη καρτέλα με το ίδιο ΑΦΜ: ${existing.name}. Θα χρησιμοποιηθεί αυτή η καρτέλα.`:'Θα δημιουργηθεί καρτέλα προμηθευτή με αυτά τα στοιχεία.';
   result.hidden=false;
   status.textContent='Έλεγξε τον προμηθευτή στο πρωτότυπο πριν τον συνδέσεις στο πρόχειρο.';
  }catch(cause){
   if(!alive()||sequence!==generation)return;
   clearPreview();error.textContent=cause.message||'Δεν ολοκληρώθηκε ο έλεγχος προμηθευτή.';
   status.textContent='Ο έλεγχος δεν ολοκληρώθηκε.';retry.hidden=false;error.focus();
  }finally{if(alive()&&sequence===generation){checking=false;update()}}
 }
 lookup.addEventListener('click',()=>{if(!lookup.disabled)void loadPreview(tax.value.trim())});
 retry.addEventListener('click',()=>{if(!retry.disabled)void loadPreview(!taxIdFixed&&/^\d{9}$/.test(tax.value.trim())?tax.value.trim():undefined)});
 form.addEventListener('submit',async event=>{
  event.preventDefault();update();
  if(!alive()||submit.disabled||saving)return;
  const verified=preview;
  saving=true;generation++;error.textContent='';status.textContent='Σύνδεση προμηθευτή στο πρόχειρο…';update();
  try{
   const saved=await api(`/api/purchase-orders/${encodeURIComponent(order.id)}/issuer-supplier`,{method:'POST',body:JSON.stringify({storeId:order.storeId,previewToken:verified.previewToken})});
   if(!alive())return;
   if(saved?.linked!==true||!saved.supplier?.id||!saved.supplier?.name||saved.supplier.taxId!==verified.issuer.taxId)throw new Error('Η σύνδεση του προμηθευτή δεν επιβεβαιώθηκε. Ανανέωσε τον έλεγχο.');
   onLinked(saved);
   close();
  }catch(cause){
   if(!alive())return;
   clearPreview();error.textContent=cause.message||'Δεν ολοκληρώθηκε η σύνδεση προμηθευτή.';
   status.textContent='Έλεγξε ξανά τα στοιχεία πριν συνεχίσεις.';retry.hidden=false;error.focus();
  }finally{saving=false;if(alive())update()}
 });
 void loadPreview();
 return screen;
}
