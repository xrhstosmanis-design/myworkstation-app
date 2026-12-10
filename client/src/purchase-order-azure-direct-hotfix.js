const apiFetch=window.fetch.bind(window);
const nativeIntakes=new WeakSet();
const directReads=new WeakSet();
const authHeaders=()=>{const token=localStorage.getItem("token")||sessionStorage.getItem("storeOperatorToken");return {"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`}:{})}};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
const eur=v=>Number(v||0).toLocaleString("el-GR",{minimumFractionDigits:2,maximumFractionDigits:4});
const norm=v=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/[^A-ZΑ-Ω0-9]/g,"");
const readFile=file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error("Δεν ήταν δυνατή η ανάγνωση του αρχείου."));r.readAsDataURL(file)});
async function request(path,method="POST",body={}){const res=await apiFetch(path,{method,headers:authHeaders(),body:JSON.stringify(body)}),data=await res.json().catch(()=>({}));if(!res.ok){const details=Array.isArray(data?.details)?data.details.map(x=>Array.isArray(x.path)?x.path.join("."):"").filter(Boolean).join(", "):"";throw new Error(`${data.error||`Σφάλμα ${res.status}`}${details?` [${details}]`:""}`)}return data}
function status(panel,text,error=false){const el=panel?.querySelector("[data-invoice-status]");if(!el)return;el.textContent=text;el.style.background=error?"#fff1f2":"#ecfdf5";el.style.color=error?"#991b1b":"#065f46"}
function setValue(el,value){if(!el||value===undefined||value===null||value==="")return;const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,setter=Object.getOwnPropertyDescriptor(proto,"value")?.set;setter?.call(el,String(value));el.dispatchEvent(new Event(el instanceof HTMLSelectElement?"change":"input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}))}
function selectSupplier(form,data){const select=form?.querySelector('[name="supplierId"]');if(!select)return;const name=String(data?.supplier?.name||"");if(!name)return;const key=norm(name);const option=[...select.options].find(o=>o.value&&norm(o.textContent)===key)||[...select.options].find(o=>o.value&&key.length>=6&&(norm(o.textContent).includes(key)||key.includes(norm(o.textContent))));if(option)setValue(select,option.value)}
function toCommerceLine(line){const quantity=Math.max(0,Number(line?.quantity||0));const unitCost=Math.max(0,Number(line?.unitPrice||0));const d1=Math.max(0,Number(line?.discount1||0)),d2=Math.max(0,Number(line?.discount2||0)),d3=Math.max(0,Number(line?.discount3||0));const initialAmount=Math.max(0,quantity*unitCost);let running=initialAmount;const a1=running*d1/100;running-=a1;const a2=running*d2/100;running-=a2;const a3=running*d3/100;return {rawText:String(line?.azureRawRow||line?.description||""),code:String(line?.supplierItemCode||""),barcode:String(line?.barcode||""),description:String(line?.description||""),quantity,unit:String(line?.unit||"ΤΜΧ"),unitsPerPackage:Math.max(0,Number(line?.unitsPerPackage||0)),unitCost,initialAmount,discount1:d1,discount1Amount:Math.max(0,a1),discount2:d2,discount2Amount:Math.max(0,a2),discount3:d3,discount3Amount:Math.max(0,a3),netAmount:Math.max(0,Number(line?.netAmount||0)),vatRate:Math.max(0,Number(line?.vatRate||0)),grossAmount:Math.max(0,Number(line?.grossAmount||0)),confidence:Math.max(0,Math.min(100,Number(line?.confidence||0))),packRule:Number(line?.unitsPerPackage||0)>1?String(line.unitsPerPackage):""}}
function render(panel,lines){const host=panel.querySelector("[data-product-lines-review]");if(!host)return;const rows=(lines||[]).map((x,i)=>`<tr><td>${i+1}</td><td><b>${esc(x.code||"—")}</b></td><td>${esc(x.description||x.rawText||"—")}</td><td style="text-align:right">${Number(x.quantity||0)}</td><td>${esc(x.unit||"—")}</td><td style="text-align:right">${eur(x.unitCost)}</td><td style="text-align:center">${[x.discount1,x.discount2,x.discount3].map(Number).filter(v=>v>0).map(v=>`${v}%`).join(" + ")||"—"}</td><td style="text-align:right">${eur(x.netAmount)}</td><td style="text-align:center">${Number(x.vatRate||0)||0}%</td><td style="text-align:center">${Math.round(Number(x.confidence||0))}%</td></tr>`).join("");host.hidden=false;host.innerHTML=`<div style="display:flex;justify-content:space-between;gap:8px;margin:12px 0 7px"><b style="color:#143f61">Έλεγχος γραμμών • Αναγνώριση τιμολογίου</b><small>${lines.length} προϊόντα</small></div><div style="overflow:auto;max-height:320px;border:1px solid #cbdbe6;border-radius:9px;background:white"><table style="width:100%;border-collapse:collapse;min-width:1000px;font-size:12px"><thead style="position:sticky;top:0;background:#143f61;color:white"><tr><th>#</th><th>Κωδικός</th><th>Περιγραφή</th><th>Ποσ.</th><th>Μονάδα</th><th>Τιμή</th><th>Έκπτωση</th><th>Καθ. αξία</th><th>ΦΠΑ</th><th>Βεβαιότητα ανάγνωσης</th></tr></thead><tbody>${rows}</tbody></table></div>`}
function context(target){const panel=target?.closest?.("section"),modal=target?.closest?.(".po-modal"),form=modal?.querySelector('form[data-new-order]');return {panel,modal,form}}
async function persistJob({storeId,file,dataUrl,readerData,lines,panel,modal}){const confidence=Number(readerData?.aiConfidence||0);const result={aiConfidence:confidence,supplier:readerData?.supplier||{},documentNumber:readerData?.documentNumber||"",documentDate:readerData?.documentDate||"",totalGross:Number(readerData?.totalGross||0),rawText:"",lines:lines.map(x=>({text:x.rawText||x.description,confidence:x.confidence})),productLines:lines,azureDocumentIntelligence:readerData?.provider==="AZURE_DOCUMENT_INTELLIGENCE",reader:"INVOICE_LEARNING_READER"};const job=await request("/api/commerce/ai-reader/jobs","POST",{storeId,filename:file.name||"invoice.jpg",mimeType:file.type||"image/jpeg",dataUrl,localConfidence:0,result});const jobId=String(job.id||"");if(!jobId)throw new Error("Η ανάγνωση ολοκληρώθηκε αλλά δεν δημιουργήθηκε job εισαγωγής.");await request(`/api/commerce/ai-reader/jobs/${encodeURIComponent(jobId)}/product-lines`,"PUT",{source:"AZURE_DOCUMENT_INTELLIGENCE",productLines:lines});modal.dataset.invoiceJobId=jobId;modal.dataset.invoiceProductLines=String(lines.length);panel.dataset.azureJobId=jobId;return jobId}
async function readWithInvoiceLearning(file,dataUrl){return request("/api/platform/invoice-learning/ai-recheck","POST",{filename:file.name||"invoice.jpg",mimeType:file.type||"image/jpeg",fileData:dataUrl,ocrRows:[],ocrConfidence:0})}
async function processFile(file,target){const {panel,modal,form}=context(target);if(!panel||!modal||!form)return;const storeId=String(form.querySelector('[name="storeId"]')?.value||"");if(!storeId){status(panel,"Επίλεξε πρώτα Κατάστημα.",true);return}const create=panel.querySelector("[data-create-invoice]"),results=panel.querySelector("[data-invoice-results]"),note=panel.querySelector("[data-lines-note]");if(create)create.disabled=true;
delete panel.dataset.azureJobId;
delete modal.dataset.invoiceJobId;
delete modal.dataset.invoiceProductLines;
form.elements.supplierId.value="";
form.elements.invoiceNumber.value="";
panel.querySelector("[data-doc-date]").value="";
panel.querySelector("[data-doc-total]").value="";
try{status(panel,"MyWorkStation Invoice Learning: ανάγνωση πρωτότυπου τιμολογίου…");const dataUrl=await readFile(file);panel.dataset.azureFileData=dataUrl;panel.dataset.azureFilename=file.name||"invoice.jpg";panel.dataset.azureMime=file.type||"image/jpeg";const data=await readWithInvoiceLearning(file,dataUrl);const lines=(Array.isArray(data.productLines)?data.productLines:[]).map(toCommerceLine).filter(x=>x.description&&x.quantity>0);if(!lines.length)throw new Error("Το Invoice Learning δεν επέστρεψε γραμμές προϊόντων.");if(results)results.hidden=false;selectSupplier(form,data);setValue(form.querySelector('[name="invoiceNumber"]'),data.documentNumber);setValue(panel.querySelector("[data-doc-date]"),data.documentDate);if(Number(data.totalGross||0)>0)setValue(panel.querySelector("[data-doc-total]"),Number(data.totalGross).toFixed(2));const provider=data.provider==="AZURE_DOCUMENT_INTELLIGENCE"?"Azure Document Intelligence":"OpenAI";setValue(panel.querySelector("[data-confidence]"),`${Number(data.aiConfidence||0).toFixed(0)}% • ${provider}`);setValue(form.querySelector('[name="description"]'),`Τιμολόγιο από ${file.name} — Αναγνώριση τιμολογίου`);render(panel,lines);if(note)note.textContent=`✓ Invoice Learning αναγνώρισε ${lines.length} γραμμές προϊόντων.`;status(panel,`✓ Invoice Learning διάβασε ${lines.length} προϊόντα. Αποθήκευση για την παραγγελία…`);await persistJob({storeId,file,dataUrl,readerData:data,lines,panel,modal});if(create)create.disabled=false;status(panel,`✓ Έτοιμο: ίδια ανάγνωση με το Invoice Learning • ${lines.length} προϊόντα.`)}catch(e){if(create)create.disabled=true;status(panel,e.message||"Αποτυχία Invoice Learning ανάγνωσης.",true)}}
async function rerunAI(target){const {panel}=context(target);const dataUrl=String(panel?.dataset.azureFileData||""),filename=String(panel?.dataset.azureFilename||"invoice.jpg"),mimeType=String(panel?.dataset.azureMime||"image/jpeg");if(!dataUrl){status(panel,"Ανέβασε ξανά το τιμολόγιο.",true);return}const blob=await fetch(dataUrl).then(r=>r.blob());const file=new File([blob],filename,{type:mimeType});return processFile(file,target)}
async function createOrder(target){const {panel,modal,form}=context(target);const jobId=String(panel?.dataset.azureJobId||modal?.dataset.invoiceJobId||"");if(!jobId){status(panel,"Δεν υπάρχει ενεργή ανάγνωση για δημιουργία παραγγελίας.",true);return}const supplierId=String(form.querySelector('[name="supplierId"]')?.value||""),documentNumber=String(form.querySelector('[name="invoiceNumber"]')?.value||"").trim(),documentDate=panel.querySelector("[data-doc-date]")?.value||null,totalGross=Number(String(panel.querySelector("[data-doc-total]")?.value||"").replace(",","."));if(!supplierId||!documentNumber||!(totalGross>0)){status(panel,"Επιβεβαίωσε προμηθευτή, αριθμό τιμολογίου και σύνολο.",true);return}const button=panel.querySelector("[data-create-invoice]");if(button)button.disabled=true;try{status(panel,"Δημιουργία πρόχειρης παραγγελίας…");const data=await request(`/api/commerce/ai-reader/jobs/${encodeURIComponent(jobId)}/pos-intake`,"POST",{supplierId,documentNumber,documentDate,totalGross,backofficeStoreId:String(form.elements.storeId.value),settlementMode:"CREDIT",note:`BackOffice εισαγωγή τιμολογίου ${documentNumber} — Αναγνώριση τιμολογίου`});status(panel,data.myDataMatched?"Οι φωτογραφίες συνδέθηκαν στο υπάρχον πρόχειρο myDATA.":"Το πρόχειρο δημιουργήθηκε για έλεγχο.");const orderId=data.purchaseOrderId||data.orderId;if(orderId)sessionStorage.setItem("mws:last-imported-purchase-order",orderId);setTimeout(()=>{modal.closest(".po-modal-overlay")?.remove();document.querySelector(".purchase-orders-suite [data-po-refresh]")?.click()},600)}catch(e){if(button)button.disabled=false;status(panel,e.message,true)}}
document.addEventListener("change",event=>{
  const input=event.target;
  if(!input?.matches?.("[data-pdf-file],[data-image-file],[data-invoice-pages-file]")||!input.files?.length)return;
  const {panel}=context(input);
  if(!panel||(nativeIntakes.has(panel)||panel.dataset.nativeInvoiceIntake==="1"))return;
  if(directReads.has(panel)){
    event.stopImmediatePropagation();
    status(panel,"Περίμενε να ολοκληρωθεί η ανάγνωση πριν επιλέξεις νέα αρχεία.",true);
    return;
  }
  if(input.matches("[data-invoice-pages-file]")){
    nativeIntakes.add(panel);
    return;
  }
  if(input.files.length>1)return;
  event.stopImmediatePropagation();
  readDirectly(panel,()=>processFile(input.files[0],input));
},true);

function readDirectly(panel,read){
  directReads.add(panel);
  Promise.resolve().then(read).catch(error=>status(panel,error.message,true)).finally(()=>directReads.delete(panel));
}

document.addEventListener("click",event=>{
  const action=event.target?.closest?.("[data-ai],[data-create-invoice]");
  if(!action)return;
  const {panel}=context(action);
  if(!panel||(nativeIntakes.has(panel)||panel.dataset.nativeInvoiceIntake==="1")||!panel.dataset.azureFileData)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if(directReads.has(panel))return;
  if(action.matches("[data-ai]"))readDirectly(panel,()=>rerunAI(action));
  else createOrder(action);
},true);
