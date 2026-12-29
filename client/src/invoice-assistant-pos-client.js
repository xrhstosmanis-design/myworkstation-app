import {allocateInvoiceExcisePerPiece} from "../../shared/invoice-excise-allocation.mjs";
import {mountInvoiceProducts} from './invoice-assistant-products.js';
import {invoicePrintedRounding} from "../../shared/invoice-printed-rounding.mjs";
import {invoiceQuantityConfirmation} from "../../shared/invoice-quantity-review.mjs";
import {invoiceMeasureLabels,invoiceMeasureUnit,invoiceMeasureFactor,isExactInvoiceMeasureQuantity} from "../../shared/invoice-measured-units.mjs";
import {installInvoiceAssistantWindow,restoreInvoiceAssistant} from "./invoice-assistant-window.js";
import "./invoice-assistant-window.css";
const esc=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[ch]));
const number=value=>Number(String(value??"").replace(",","."));
const euro=value=>Number(value||0).toLocaleString("el-GR",{minimumFractionDigits:2,maximumFractionDigits:2});
const normalizePrintedUnit=value=>{const unit=String(value??"").trim().normalize("NFD").replace(/\p{M}/gu,"").toUpperCase().replace(/\.+$/,"");if(["PIECE","ΤΜ","ΤΜΧ","ΤΕΜ","ΤΕΜΑΧΙΟ","ΤΕΜΑΧΙΑ","TM","TMX","TEM","PC","PCS"].includes(unit))return "PIECE";if(["PACKAGE","ΠΑΚ","ΚΙΒ","BOX","ΣΕΤ","SET"].includes(unit))return "PACKAGE";return invoiceMeasureUnit(unit)||unit};
const printedUnitOptions={PIECE:"τεμ.",PACKAGE:"πακ.",...invoiceMeasureLabels};
const validUnit=unit=>Object.hasOwn(printedUnitOptions,unit);
const measureFactor=line=>invoiceMeasureFactor(line.invoiceUnit,line.stockMeasureUnit);
function transferMeasuredLine(line){
  if(!invoiceMeasureUnit(line.invoiceUnit))return {invoiceUnit:line.invoiceUnit,stockUnitsPerInvoiceUnit:number(line.stockUnitsPerInvoiceUnit)};
  return {invoiceUnit:"PACKAGE",printedMeasureUnit:line.invoiceUnit,stockMeasureUnit:line.stockMeasureUnit,stockUnitsPerInvoiceUnit:measureFactor(line)};
}
const validPrinted=(line,manuallyConfirmed=false)=>{
  if(!manuallyConfirmed&&line.confidence!=="certain"||!line.description?.trim()||!validUnit(line.invoiceUnit))return false;
  const measured=invoiceMeasureUnit(line.invoiceUnit);
  const factor=measured?measureFactor(line):number(line.stockUnitsPerInvoiceUnit);
  const fields=["quantity","unitCost","vatRate","discount1","discount2","discount3","exciseTotal","netAmount","grossAmount"];
  if(fields.some(field=>String(line[field]??"").trim()===""||!Number.isFinite(number(line[field]))||(field.startsWith("discount")?number(line[field])< -100:number(line[field])<0)))return false;
  if(number(line.quantity)<=0||number(line.vatRate)>100||!Number.isInteger(factor)||factor<1
    ||measured&&!isExactInvoiceMeasureQuantity(number(line.quantity))||["discount1","discount2","discount3"].some(field=>number(line[field])>100))return false;
  const net=(line.allowPrintedRounding===false?null:invoicePrintedRounding(line))?.net??number(line.quantity)*number(line.unitCost)*["discount1","discount2","discount3"].reduce((factor,field)=>factor*(1-number(line[field])/100),1);
  return Math.abs(net-number(line.netAmount))<=0.05&&Math.abs((net+number(line.exciseTotal))*(1+number(line.vatRate)/100)-number(line.grossAmount))<=0.05;
};
const printedReviewIssue=line=>{
  if(line.confidence!=="certain")return line.reviewReason||"Η ανάγνωση δεν επιβεβαίωσε όλα τα πεδία από τη φωτογραφία.";
  if(validPrinted(line,true))return "";
  if(!line.description?.trim()||!validUnit(line.invoiceUnit))return "Λείπει περιγραφή ή μονάδα τιμολογίου.";
  if(invoiceMeasureUnit(line.invoiceUnit)&&!measureFactor(line))return "Επίλεξε τη μονάδα αποθήκης για τη μετατροπή.";
  const fields=["quantity","unitCost","discount1","discount2","discount3","exciseTotal","vatRate","netAmount","grossAmount",...(invoiceMeasureUnit(line.invoiceUnit)?[]:["stockUnitsPerInvoiceUnit"])];
  const missing=fields.filter(field=>String(line[field]??"").trim()===""||!Number.isFinite(number(line[field])));
  if(missing.length)return `Λείπουν ή δεν είναι αριθμοί: ${missing.map(field=>labels[field]||field).join(", ")}.`;
  if(number(line.quantity)<=0)return "Η ποσότητα τιμολογίου πρέπει να είναι μεγαλύτερη από 0.";
  if(!invoiceMeasureUnit(line.invoiceUnit)&&(number(line.stockUnitsPerInvoiceUnit)<1||!Number.isInteger(number(line.stockUnitsPerInvoiceUnit))))return "Έλεγξε τα τεμάχια ανά συσκευασία.";
  const amounts=rowAmounts(line);
  if(Math.abs(amounts.net-number(line.netAmount))>0.05)return "Η ποσότητα × τιμή μετά τις εκπτώσεις δεν συμφωνεί με την καθαρή αξία γραμμής.";
  if(Math.abs(amounts.gross-number(line.grossAmount))>0.05)return "Η καθαρή αξία + ΕΦΚ + ΦΠΑ δεν συμφωνεί με το πληρωτέο γραμμής.";
  return "Έλεγξε την ποσότητα, τις εκπτώσεις, τον ΦΠΑ ή τα υπόλοιπα αριθμητικά πεδία.";
};
const lineHtml=(line,index)=>`<div style="border-top:1px solid #e2ebef;padding:7px 0"><b>${index+1}. ${esc(line.description)}</b> ${line.supplierCode?`· ${esc(line.supplierCode)}`:""}<br>${esc(line.quantity)} ${invoiceMeasureLabels[line.printedMeasureUnit]||(line.invoiceUnit==="PACKAGE"?"πακέτα":"τεμ.")} × ${esc(line.unitCost)} €${line.invoiceUnit==="PACKAGE"?` · απόθεμα ${esc(number(line.quantity)*number(line.stockUnitsPerInvoiceUnit))} ${invoiceMeasureLabels[line.stockMeasureUnit]||"τεμ."}`:""} · εκπτώσεις ${esc(line.discount1||0)}/${esc(line.discount2||0)}/${esc(line.discount3||0)}%<br>Καθαρό ${euro(line.netAmount)} € · ΕΦΚ ${euro(line.exciseTotal)} € · ΦΠΑ ${esc(line.vatRate)}% · Πληρωτέο ${euro(line.grossAmount)} €</div>`;
const editableFields=["supplierCode","description","quantity","invoiceUnit","stockUnitsPerInvoiceUnit","unitCost","discount1","discount2","discount3","exciseTotal","vatRate"];
const draftLineSnapshotFields=[...editableFields,"printedMeasureUnit","stockMeasureUnit","productId","netAmount","grossAmount"];
const rowAmounts=line=>{
  const net=invoicePrintedRounding(line)?.net??number(line.quantity)*number(line.unitCost)*["discount1","discount2","discount3"].reduce((factor,field)=>factor*(1-number(line[field])/100),1);
  const vat=(net+number(line.exciseTotal))*number(line.vatRate)/100;
  const rounded=invoicePrintedRounding(line);return {net,vat:rounded?Math.round(vat*100)/100:vat,gross:net+number(line.exciseTotal)+(rounded?Math.round(vat*100)/100:vat)};
};
function tableInput(line,index,field){
  const options=(values,current)=>Object.entries(values).map(([key,label])=>`<option value="${key}" ${current===key?"selected":""}>${label}</option>`).join("");
  if(field==="invoiceUnit")return `<select data-row="${index}" data-field="${field}" aria-label="Μονάδα τιμολογίου γραμμής ${index+1}">${validUnit(line[field])?"":'<option value="">Επίλεξε μονάδα</option>'}${options(printedUnitOptions,line[field])}</select>`;
  if(field==="stockUnitsPerInvoiceUnit"&&invoiceMeasureUnit(line.invoiceUnit)){
    const compatible=Object.fromEntries(Object.entries(invoiceMeasureLabels).filter(([stock])=>invoiceMeasureFactor(line.invoiceUnit,stock)));
    const factor=measureFactor(line);
    return `<select data-row="${index}" data-field="stockMeasureUnit" aria-label="Μονάδα αποθήκης γραμμής ${index+1}"><option value="">Επίλεξε μονάδα αποθήκης</option>${options(compatible,line.stockMeasureUnit)}</select>
      <small>${factor?`${esc((number(line.quantity)*factor).toLocaleString("el-GR",{maximumFractionDigits:4}))} ${invoiceMeasureLabels[line.stockMeasureUnit]}`:""}</small>`;
  }
  return `<input data-row="${index}" data-field="${field}" aria-label="${esc(labels[field]||field)} γραμμής ${index+1}" value="${esc(line[field]??"")}" style="width:${field==="description"?"220":"72"}px;box-sizing:border-box;padding:5px;border:1px solid #b6cad5;border-radius:4px">`;
}
const editableTable=lines=>`<div style="overflow:auto;max-height:38vh;border:1px solid #b7cdd9;border-radius:8px;background:white"><table style="border-collapse:collapse;min-width:1550px;width:100%;font-size:12px"><thead style="position:sticky;top:0;background:#153e5a;color:white"><tr>${["Επιλογή","#","Έλεγχος","Κωδ.","Περιγραφή","Ποσ.","ΜΜ","Τεμ./πακ.","Τιμή","Εκπτ. 1","2","3","Καθαρό","ΕΦΚ","ΦΠΑ %","ΦΠΑ €","Πληρωτέο"].map(label=>`<th style="padding:7px;white-space:nowrap">${label}</th>`).join("")}</tr></thead><tbody>${lines.map((line,index)=>{const amounts=rowAmounts(line),issue=printedReviewIssue(line),uncertain=Boolean(issue);return `<tr style="border-bottom:1px solid #d8e5ec;background:${uncertain?"#fff0d5":line.matchingLineId?"#fff":"#eaf8f1"}"><td><input type="checkbox" data-edit-select="${index}" aria-label="Επιλογή γραμμής ${index+1}"></td><td>${index+1}</td><td style="padding:5px;min-width:170px">${uncertain?`<b style="color:#9b4200">ΠΡΟΣ ΕΛΕΓΧΟ</b><br><small>${esc(issue)}</small>`:"✓ Ευκρινής"}</td>${editableFields.map(field=>field==="exciseTotal"||field==="vatRate"?"":`<td style="padding:5px">${tableInput(line,index,field)}</td>`).join("")}<td data-net="${index}">${euro(amounts.net)}${invoicePrintedRounding(line)&&Math.abs(invoicePrintedRounding(line).difference)>.000001?`<br><small>στρογγ. ${euro(invoicePrintedRounding(line).difference)} €</small>`:""}</td><td>${tableInput(line,index,"exciseTotal")}</td><td>${tableInput(line,index,"vatRate")}</td><td data-vat="${index}">${euro(amounts.vat)}</td><td data-gross="${index}">${euro(amounts.gross)}</td></tr>`}).join("")}</tbody></table></div>`;
const labels={description:"Περιγραφή",quantity:"Ποσότητα τιμολογίου",unitCost:"Τιμή μονάδας",invoiceUnit:"Μονάδα τιμολογίου",stockUnitsPerInvoiceUnit:"Τεμάχια ανά συσκευασία",discount1:"Έκπτωση 1",discount2:"Έκπτωση 2",discount3:"Έκπτωση 3",exciseTotal:"ΕΦΚ",vatRate:"ΦΠΑ %"};
const defaultApi=async(path,options={})=>{
  const token=localStorage.getItem("token");
  const response=await fetch(path,{...options,headers:{"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`}:{}),...(options.headers||{})}});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error||`Σφάλμα ${response.status}`);
  return result;
};

export async function openPosInvoiceAssistant(orderId,order,onComplete,request=null,sourceContext=null,scopeActive=null,manualSource=null){
  sourceContext=sourceContext?{inboxId:sourceContext.inboxId,storeId:sourceContext.storeId}:null;
  const sourceKey=manualSource||(sourceContext?JSON.stringify([sourceContext.storeId,sourceContext.inboxId]):"POS");
  if(sourceContext&&(!sourceContext.inboxId||!sourceContext.storeId))throw new Error("Δεν υπάρχει έγκυρη εγγραφή myDATA και επιλεγμένο κατάστημα.");
  const sourceQuery=sourceContext?`?${new URLSearchParams({inboxId:sourceContext.inboxId,storeId:sourceContext.storeId})}`:"";
  if(restoreInvoiceAssistant(orderId,sourceKey))return;
  const api=request||defaultApi;
  const overlay=document.createElement("div");
  if(request)overlay.dataset.posInvoiceModal="1";
  overlay.style.cssText="position:fixed;inset:0;z-index:100100;background:#102c3cbb;padding:0;display:block";
  overlay.innerHTML=`<section role="dialog" aria-modal="true" aria-label="${sourceContext?"Βοηθός τιμολογίου myDATA":manualSource?"Βοηθός τιμολογίου":"Βοηθός τιμολογίου POS"}" style="box-sizing:border-box;width:100%;height:100%;height:100dvh;background:#f7fafc;overflow:hidden;display:flex;flex-direction:column">
    <header style="display:flex;justify-content:space-between;align-items:center;gap:12px;background:#143f61;color:white;padding:13px 18px"><div><b>${sourceContext?"Βοηθός τιμολογίου myDATA":manualSource?"Βοηθός τιμολογίου":"Βοηθός τιμολογίου POS"}</b><small style="display:block">Πρόχειρο ${esc(order.invoiceNumber||"")} · ${esc(order.supplierName||"προμηθευτής")}</small></div><div class="invoice-assistant-window-actions"><button data-minimize type="button" aria-label="Ελαχιστοποίηση βοηθού">− Ελαχιστοποίηση</button><button data-close type="button" aria-label="Κλείσιμο" style="font-size:22px">×</button></div></header>
    <div style="display:grid;grid-template-columns:minmax(280px,35%) minmax(0,1fr);min-height:0;flex:1">
      <div style="min-height:0;overflow:auto;padding:12px;background:#e9f0f5"><div data-pages></div></div>
      <div style="min-height:0;overflow:auto;padding:16px"><p style="margin:0 0 9px">${sourceContext?"Δες το πρωτότυπο PDF myDATA":"Δες τις φωτογραφίες"}, πες τι θέλεις να διορθωθεί και έλεγξε τις προτάσεις πριν τις περάσεις στο πρόχειρο.</p>
        <details><summary style="cursor:pointer;font-weight:700">Αρχικό πρόχειρο POS · άνοιγμα για σύγκριση</summary><div data-current style="border:1px solid #d4e1e8;background:white;border-radius:10px;padding:9px;max-height:26vh;overflow:auto"></div></details><div data-product-preparations></div>
        <label style="display:block;margin-top:12px;font-weight:700">Εντολή προς τον βοηθό<textarea data-message rows="3" style="box-sizing:border-box;width:100%;margin-top:5px;padding:10px;border:1px solid #a7bdc9;border-radius:8px" placeholder="π.χ. Οι γραμμές 1–3 είναι σε γραμμάρια και η 4 είναι 48 πακέτα × 100 τεμάχια"></textarea></label>
        <button data-ask type="button" style="margin-top:8px;padding:10px 15px;background:#075c8d;color:white;border:0;border-radius:7px;font-weight:800">${sourceContext?"Έλεγχος PDF myDATA":"Έλεγχος φωτογραφιών"}</button>
        <p data-status role="status" style="min-height:24px;color:#284d64"></p><div data-history aria-live="polite"></div><div data-answer></div><div data-printed></div><div data-proposals></div>
        <div style="margin-top:14px;padding:18px;background:linear-gradient(135deg,#f0faf6,#e4f3f0);border:1px solid #b9ded2;border-radius:14px;box-shadow:0 5px 18px #143f6110"><b style="color:#145541;font-size:16px">Εκμάθηση συσκευασίας</b><p style="margin:7px 0 14px;color:#345a50">Προαιρετικά, μόνο όταν το κιβώτιο χρειάζεται μετατροπή για την αποθήκη. Η τυπωμένη ποσότητα και αξία δεν αλλάζουν.</p><div data-rule-identity hidden style="margin-bottom:12px;padding:10px;background:#fff7dc;border-radius:8px"><label>ΑΦΜ εκδότη από τη φωτογραφία <input data-rule-tax inputmode="numeric" maxlength="9" pattern="[0-9]{9}" autocomplete="off" style="width:110px;padding:7px"></label><label style="display:block;margin-top:6px"><input data-rule-confirm type="checkbox"> Επιβεβαίωσα το ΑΦΜ στο έντυπο και θέλω να συμπληρωθεί στην καρτέλα προμηθευτή.</label></div><div style="display:flex;flex-wrap:wrap;align-items:end;gap:12px"><label style="display:grid;gap:6px;font-weight:700;color:#21473e">Προϊόν ή κωδικός<select data-rule-product style="width:min(330px,80vw);padding:9px;border:1px solid #a9c9bf;border-radius:8px;background:white"><option value="">Επίλεξε από το τιμολόγιο</option></select></label><div style="display:grid;gap:6px"><b style="color:#21473e">Τεμάχια σε 1 ΚΒ</b><div role="group" aria-label="Συνηθισμένα τεμάχια ανά κιβώτιο" style="display:flex;flex-wrap:wrap;gap:5px">${[1,6,12,24].map(value=>`<button data-rule-preset="${value}" type="button" aria-pressed="${value===24}" style="padding:9px 12px;border:1px solid #a9c9bf;border-radius:8px;background:${value===24?"#146b50":"white"};color:${value===24?"white":"#21473e"};font-weight:800;cursor:pointer">${value}</button>`).join("")}</div></div><label style="display:grid;gap:6px;font-weight:700;color:#21473e">Άλλος αριθμός<input data-rule-factor type="number" min="1" step="1" value="24" aria-label="Άλλος αριθμός τεμαχίων ανά κιβώτιο" style="width:110px;padding:9px;border:1px solid #a9c9bf;border-radius:8px"></label><button data-save-rule type="button" style="padding:10px 14px;border:0;border-radius:8px;background:#087762;color:white;font-weight:800;cursor:pointer">Αποθήκευση κανόνα</button></div><p data-rule-status role="status"></p><small style="color:#42645b">Ο κανόνας ισχύει για αυτόν τον προμηθευτή και κωδικό σε όλα τα καταστήματα. Η γραμμή ενημερώνεται στο ίδιο πρόχειρο.</small></div>
        <button data-apply type="button" hidden style="margin-top:12px;padding:11px 15px;background:#087762;color:white;border:0;border-radius:8px;font-weight:800">Έγκριση & μεταφορά στα πρόχειρα</button>
      </div>
    </div>
  </section>`;
  document.body.appendChild(overlay);
  let changed=false;const pdfCleanups=[];let retainedWindow;
  const close=()=>{retainedWindow.dispose();pdfCleanups.forEach(cleanup=>cleanup());overlay.remove();if(changed)Promise.resolve(onComplete?.()).catch(error=>alert(error.message))},status=overlay.querySelector("[data-status]"),pages=overlay.querySelector("[data-pages]"),current=overlay.querySelector("[data-current]"),proposals=overlay.querySelector("[data-proposals]"),apply=overlay.querySelector("[data-apply]");
  retainedWindow=installInvoiceAssistantWindow(overlay,{orderId,order,scoped:Boolean(request),sourceKey,onRemoved:()=>pdfCleanups.forEach(cleanup=>cleanup())});
  overlay.querySelector("[data-close]").onclick=close;
  overlay.querySelector("[data-message]").value=sourceContext?"Σύγκρινε όλες τις τυπωμένες γραμμές του πρωτότυπου PDF myDATA με το πρόχειρο. Δείξε μόνο συγκεκριμένα λάθη που διακρίνονται καθαρά στο PDF και πες μου τι χρειάζεται έλεγχο.":"Σύγκρινε όλες τις τυπωμένες γραμμές με το πρόχειρο. Δείξε μόνο συγκεκριμένα λάθη που διακρίνονται καθαρά στη φωτογραφία και πες μου τι χρειάζεται έλεγχο.";
  const factorInput=overlay.querySelector("[data-rule-factor]");
  const syncPresets=()=>overlay.querySelectorAll("[data-rule-preset]").forEach(button=>{const selected=button.dataset.rulePreset===factorInput.value;button.setAttribute("aria-pressed",String(selected));button.style.background=selected?"#146b50":"white";button.style.color=selected?"white":"#21473e"});
  overlay.querySelectorAll("[data-rule-preset]").forEach(button=>button.addEventListener("click",()=>{factorInput.value=button.dataset.rulePreset;syncPresets()}));
  factorInput.addEventListener("input",syncPresets);
  if(request||manualSource) overlay.querySelector("[data-save-rule]").parentElement.parentElement.hidden=true;
  overlay.querySelector("[data-save-rule]").onclick=async()=>{
    const tax=overlay.querySelector("[data-rule-tax]").value.trim(),product=overlay.querySelector("[data-rule-product]").value.trim(),factor=Number(overlay.querySelector("[data-rule-factor]").value),ruleStatus=overlay.querySelector("[data-rule-status]");
    const confirmSupplierTaxId=!overlay.querySelector("[data-rule-identity]").hidden&&overlay.querySelector("[data-rule-confirm]").checked;
    if(!/^\d{9}$/.test(tax)||!product||!Number.isInteger(factor)||factor<1||!overlay.querySelector("[data-rule-identity]").hidden&&!confirmSupplierTaxId){ruleStatus.textContent="Έλεγξε το ΑΦΜ στο έντυπο, επίλεξε προϊόν και συμπλήρωσε θετικό ακέραιο αριθμό τεμαχίων.";return}
    const button=overlay.querySelector("[data-save-rule]");button.disabled=true;
    try{
      const index=Number(product);
      const selected=Number.isInteger(index)&&index>=0?activePrintedRows[index]:null;
      if(!selected?.supplierCode)throw new Error("Επίλεξε γραμμή με τυπωμένο κωδικό από το τιμολόγιο.");
      if(invoiceMeasureUnit(selected.invoiceUnit)||lineById.get(selected.matchingLineId)?.printedMeasureUnit)throw new Error("Για βάρος ή όγκο επίλεξε τη μονάδα αποθήκης στη γραμμή.");
      if(activePrintedTotal===null||!activePagesComplete&&source.pages.length!==1)throw new Error("Δεν είναι διαθέσιμο το τυπωμένο σύνολο ή λείπει τεκμήριο από πολυσέλιδο τιμολόγιο. Ο κανόνας δεν αποθηκεύτηκε.");
      const row={...selected,invoiceUnit:"PACKAGE",stockUnitsPerInvoiceUnit:factor};
      const code=String(row.supplierCode).trim();
      const rowEconomicsVerified=validPrinted(row,true);
      const result=await api("/api/platform/invoice-learning/supplier-profile/stock-rules",{method:"PUT",body:JSON.stringify({orderId,supplierTaxId:tax,confirmSupplierTaxId,supplierName:order.supplierName||"",rules:[{supplierItemCode:code,invoiceUnit:"PACKAGE",stockUnit:"PIECE",factor}]})});
      ruleStatus.textContent=`Ο κανόνας αποθηκεύτηκε (έκδοση ${result.profileVersion}). Ελέγχεται αν υπάρχει γραμμή στο ίδιο πρόχειρο…`;
      const latest=await api(`/api/purchase-orders/${encodeURIComponent(orderId)}/detail`);
      if(latest.order.status!=="NEW"||latest.order.sourceType!=="POS_OCR_DRAFT"||Number(latest.order.reopenVersion||0)!==Number(order.reopenVersion||0))throw new Error("Ο κανόνας αποθηκεύτηκε, αλλά το πρόχειρο δεν είναι πλέον επεξεργάσιμο.");
      const existing=latest.lines.filter(line=>String(line.supplierCode||"").trim().toUpperCase()===code.toUpperCase());
      if(existing.length===1)await api(`/api/purchase-orders/${encodeURIComponent(orderId)}/lines/${encodeURIComponent(existing[0].id)}`,{method:"PATCH",body:JSON.stringify({invoiceUnit:"PACKAGE",stockUnitsPerInvoiceUnit:factor})});
      else if(existing.length===0&&activePagesComplete&&rowEconomicsVerified)await api(`/api/purchase-orders/${encodeURIComponent(orderId)}/lines`,{method:"POST",body:JSON.stringify({supplierCode:code,description:row.description.trim().slice(0,250),quantity:number(row.quantity),unitCost:number(row.unitCost),invoiceUnit:"PACKAGE",stockUnitsPerInvoiceUnit:factor,discount1:number(row.discount1),discount2:number(row.discount2),discount3:number(row.discount3),exciseTotal:number(row.exciseTotal),vatRate:number(row.vatRate)})});
      const after=await api(`/api/purchase-orders/${encodeURIComponent(orderId)}/detail`);
      current.innerHTML=`<b>Τρέχον πρόχειρο · ${after.lines.length} γραμμές · καθαρό ${euro(after.totals.net)} € · ΦΠΑ ${euro(after.totals.vat)} € · πληρωτέο ${euro(after.totals.gross)} €</b><div style="margin-top:7px">${after.lines.map(lineHtml).join("")}</div>`;
      selected.invoiceUnit="PACKAGE";selected.stockUnitsPerInvoiceUnit=factor;
      const factorInput=overlay.querySelector(`[data-row="${index}"][data-field="stockUnitsPerInvoiceUnit"]`),unitInput=overlay.querySelector(`[data-row="${index}"][data-field="invoiceUnit"]`);
      if(factorInput)factorInput.value=String(factor);if(unitInput)unitInput.value="PACKAGE";
      ruleStatus.textContent=`✓ Αποθηκεύτηκε κανόνας: ${order.supplierName||"προμηθευτής"} · ${row.description} · 1 ΚΒ = ${factor} ΤΜ. ${existing.length>1?"Πολλαπλές γραμμές με τον ίδιο κωδικό στο πρόχειρο· έλεγξέ τες χωριστά.":existing.length===0&&(!activePagesComplete||!rowEconomicsVerified)?"Η οικονομική γραμμή δεν μπήκε στο πρόχειρο επειδή η ανάγνωση ή τα ποσά της δεν έχουν επαληθευτεί· έλεγξέ την και εφάρμοσέ την χωριστά.":`Η γραμμή ${code} ενημερώθηκε στο ίδιο πρόχειρο (${after.lines.length} γραμμές, ${euro(after.totals.gross)} €).`}`;
      lineById.clear();after.lines.forEach(line=>lineById.set(line.id,line));productPreparations?.refresh(after);
      const savedLine=after.lines.find(line=>String(line.supplierCode||"").trim().toUpperCase()===code.toUpperCase());
      if(savedLine){selected.matchingLineId=savedLine.id;const box=overlay.querySelector(`[data-edit-select="${index}"]`);if(box){box.checked=false;box.closest("tr").style.background="#fff"}}
      changed=true;
    }
    catch(error){ruleStatus.textContent=error.message}finally{button.disabled=false}
  };
  let productPreparations;
  const lineById=new Map();
  let source,draftIdentity;const history=[];let activePrintedRows=[],activePagesComplete=false,activePrintedTotal=null;
  try{
    const [result,detail]=await Promise.all([
      manualSource?{document:{totalGross:null},pages:manualSource.manualPhotos.map((page,index)=>({...page,index:index+1,dataUrl:page.contentData}))}:api(`/api/commerce/purchase-orders/${encodeURIComponent(orderId)}/invoice-assistant/source${sourceQuery}`),
      api(`/api/purchase-orders/${encodeURIComponent(orderId)}/detail`)
    ]);
    if(!retainedWindow.isActive())return;
    source=result;
    draftIdentity=detail.order;
    overlay.querySelector("[data-rule-tax]").value=String(result.document.supplierTaxId||"");overlay.querySelector("[data-rule-identity]").hidden=/^\d{9}$/.test(String(result.document.supplierTaxId||""));
    detail.lines.forEach(line=>lineById.set(line.id,line));
    if(!manualSource)productPreparations=mountInvoiceProducts(overlay.querySelector('[data-product-preparations]'),{api,orderId,storeId:sourceContext?.storeId||detail.order.storeId,isActive:()=>retainedWindow.isActive()&&(!scopeActive||scopeActive()),onSaved:async()=>{changed=true;const latest=await api(`/api/purchase-orders/${encodeURIComponent(orderId)}/detail`);if(!retainedWindow.isActive())return;lineById.clear();latest.lines.forEach(line=>lineById.set(line.id,line));}});
    productPreparations?.refresh(detail);
    pages.innerHTML=result.pages.map(page=>`<article style="margin-bottom:13px;background:white;padding:10px;border:1px solid #d1e1e8;border-radius:12px;box-shadow:0 3px 12px #143f6110"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>Σελίδα ${page.index}: ${esc(page.filename||"φωτογραφία")}</b>${page.mimeType==="application/pdf"?"":`<div style="display:flex;gap:5px"><button type="button" data-rotate="-90" aria-label="Περιστροφή φωτογραφίας αριστερά" style="padding:6px 9px;border:1px solid #bad0dc;border-radius:7px;background:#fff;color:#143f61;cursor:pointer">↶ 90°</button><button type="button" data-rotate="90" aria-label="Περιστροφή φωτογραφίας δεξιά" style="padding:6px 9px;border:1px solid #bad0dc;border-radius:7px;background:#fff;color:#143f61;cursor:pointer">↷ 90°</button></div>`}</div><div style="overflow:auto;max-height:75vh;margin-top:8px;background:#edf2f5;border-radius:8px" data-image-viewport>${page.mimeType==="application/pdf"?`<div data-pdf-viewer data-source="${esc(page.dataUrl)}"></div>`:`<canvas data-zoom-image data-source="${esc(page.dataUrl)}" role="img" aria-label="Σελίδα ${page.index}: ${esc(page.filename||"φωτογραφία")}" style="display:block;width:100%;cursor:grab;touch-action:none"></canvas>`}</div></article>`).join("");
    const pdfHosts=pages.querySelectorAll("[data-pdf-viewer]");
    const mountInvoicePdfViewer=pdfHosts.length?(await import("./invoice-assistant-pdf-viewer.js")).mountInvoicePdfViewer:null;
    for(const host of pdfHosts){
      const cleanup=await mountInvoicePdfViewer(host,host.dataset.source);
      if(!overlay.isConnected)cleanup();else pdfCleanups.push(cleanup);
    }
    pages.querySelectorAll("[data-zoom-image]").forEach(img=>{let zoom=1,angle=0;const viewport=img.closest("[data-image-viewport]");let drag=null;const original=new Image();
      const draw=()=>{const quarter=Math.abs(angle)%180===90;img.width=quarter?original.naturalHeight:original.naturalWidth;img.height=quarter?original.naturalWidth:original.naturalHeight;const ctx=img.getContext("2d");ctx.translate(img.width/2,img.height/2);ctx.rotate(angle*Math.PI/180);ctx.drawImage(original,-original.naturalWidth/2,-original.naturalHeight/2)};
      original.onload=draw;original.src=img.dataset.source;img.closest("article").querySelectorAll("[data-rotate]").forEach(button=>button.addEventListener("click",()=>{if(!original.complete||!original.naturalWidth)return;angle=(angle+Number(button.dataset.rotate)+360)%360;draw();viewport.scrollLeft=0;viewport.scrollTop=0}));
      img.addEventListener("wheel",event=>{event.preventDefault();zoom=Math.min(4,Math.max(0.75,zoom+(event.deltaY<0?0.15:-0.15)));img.style.width=`${zoom*100}%`},{passive:false});
      img.addEventListener("pointerdown",event=>{if(event.button!==0)return;event.preventDefault();drag={id:event.pointerId,x:event.clientX,y:event.clientY,left:viewport.scrollLeft,top:viewport.scrollTop};img.setPointerCapture(event.pointerId);img.style.cursor="grabbing"});
      img.addEventListener("pointermove",event=>{if(!drag||event.pointerId!==drag.id)return;viewport.scrollLeft=drag.left-(event.clientX-drag.x);viewport.scrollTop=drag.top-(event.clientY-drag.y)});
      const endDrag=event=>{if(!drag||event.pointerId!==drag.id)return;drag=null;img.style.cursor="grab";if(img.hasPointerCapture(event.pointerId))img.releasePointerCapture(event.pointerId)};
      img.addEventListener("pointerup",endDrag);img.addEventListener("pointercancel",endDrag);
    });
    current.innerHTML=`<b>Γραμμές που έχει τώρα το POS · ${detail.lines.length} · καθαρό ${euro(detail.totals.net)} € · ΦΠΑ ${euro(detail.totals.vat)} € · πληρωτέο ${euro(detail.totals.gross)} €</b><div style="margin-top:7px">${detail.lines.map(lineHtml).join("")}</div>`;
    status.textContent=manualSource?"Οι φωτογραφίες είναι έτοιμες. Ο έλεγχος χρησιμοποιεί τον χρεώσιμο βοηθό.":`Προηγούμενη ανάγνωση πληρωτέου: ${euro(result.document.totalGross)} €. Επιβεβαίωσε στο έντυπο. Επίλεξε τι θα ελέγξει ο βοηθός.`;
  }catch(error){status.textContent=error.message;overlay.querySelector("[data-ask]").disabled=true;return}
  overlay.querySelector("[data-ask]").onclick=async()=>{
    if(scopeActive&&!scopeActive())return;
    const message=overlay.querySelector("[data-message]").value.trim();if(!message){status.textContent="Γράψε πρώτα τι θέλεις να ελέγξει.";return}
    const ask=overlay.querySelector("[data-ask]");ask.disabled=true;apply.hidden=true;proposals.replaceChildren();overlay.querySelector("[data-catalog-matching]")?.remove();status.textContent=sourceContext?"Ο βοηθός συγκρίνει το PDF myDATA με το πρόχειρο…":"Ο βοηθός συγκρίνει τις φωτογραφίες με το πρόχειρο…";
    try{
      const result=await api(`/api/commerce/purchase-orders/${encodeURIComponent(orderId)}/invoice-assistant/preview`,{method:"POST",body:JSON.stringify({message,history:history.slice(-12),...(manualSource||sourceContext||{})})});
      if(!retainedWindow.isActive())return;
      history.push({role:"user",text:message},{role:"assistant",text:result.assistantMessage||""});
      overlay.querySelector("[data-history]").innerHTML=history.map(entry=>`<p style="margin:4px 0"><b>${entry.role==="user"?"Εσύ":"Βοηθός"}:</b> ${esc(entry.text)}</p>`).join("");
      overlay.querySelector("[data-answer]").textContent=result.assistantMessage||"Ο έλεγχος ολοκληρώθηκε.";
      const printed=Array.isArray(result.printedLines)?result.printedLines.map(line=>{const invoiceUnit=normalizePrintedUnit(line.invoiceUnit);const missingFactor=invoiceUnit==="PACKAGE"&&(!Number.isInteger(number(line.stockUnitsPerInvoiceUnit))||number(line.stockUnitsPerInvoiceUnit)<1);return {...line,invoiceUnit,stockMeasureUnit:lineById.get(line.matchingLineId)?.stockMeasureUnit||"",stockUnitsPerInvoiceUnit:invoiceUnit==="PIECE"&&String(line.stockUnitsPerInvoiceUnit??"").trim()===""?"1":line.stockUnitsPerInvoiceUnit,confidence:missingFactor?"uncertain":line.confidence,reviewReason:missingFactor?[line.reviewReason,"Χρειάζεται επιβεβαιωμένος κανόνας τεμαχίων ανά σετ/συσκευασία για την αποθήκη."].filter(Boolean).join(" "):line.reviewReason}}):[];
      const printedTotal=Number.isFinite(result.printedTotal)?result.printedTotal:null;
      const matched=new Set(printed.map(line=>line.matchingLineId).filter(Boolean));
      const calculatedGross=printed.reduce((sum,line)=>sum+rowAmounts(line).gross,0);
      const economicsAgree=printedTotal!==null&&printed.length>0&&Math.abs(calculatedGross-printedTotal)<=0.05;
      const missingPhysical=result.pagesComplete?printed.filter(line=>!line.matchingLineId):[];
      const missing=missingPhysical.filter(validPrinted);
      const uncertainPhysical=printed.filter(line=>Boolean(printedReviewIssue(line)));
      const extra=!manualSource&&result.pagesComplete&&printed.length?[...lineById.values()].filter(line=>!matched.has(line.id)):[];
      if(!result.pagesComplete){status.textContent=result.pageWarning||"Το παραστατικό δεν διαβάστηκε πλήρως.";apply.hidden=true}
      else if(!economicsAgree){status.textContent=`Οι γραμμές του πρόχειρου υπολογίζονται σε ${euro(calculatedGross)} € αντί για ${euro(printedTotal)} € του εντύπου. Έλεγξε τις εκπτώσεις και τις αξίες πριν εφαρμόσεις αλλαγές.`;apply.hidden=true}
      activePagesComplete=result.pagesComplete;activePrintedTotal=printedTotal;
      const working=printed.map(line=>({...line,
        stockUnitsPerInvoiceUnit:line.invoiceUnit==="PIECE"&&String(line.stockUnitsPerInvoiceUnit??"").trim()===""?"1":line.stockUnitsPerInvoiceUnit
      }));
      activePrintedRows=working;
      const ruleProduct=overlay.querySelector("[data-rule-product]");
      ruleProduct.innerHTML=`<option value="">Επίλεξε από το τιμολόγιο</option>${working.map((line,index)=>line.supplierCode&&!invoiceMeasureUnit(line.invoiceUnit)?`<option value="${index}">${index+1}. ${esc(line.supplierCode)} · ${esc(line.description)}</option>`:"").join("")}`;
      ruleProduct.onchange=()=>{const selected=ruleProduct.value===""?null:working[Number(ruleProduct.value)];if(selected)overlay.querySelector("[data-rule-factor]").value=number(selected.stockUnitsPerInvoiceUnit)>1?selected.stockUnitsPerInvoiceUnit:"24"};
      const printedArea=overlay.querySelector("[data-printed]");
      proposals.after(apply);
      printedArea.innerHTML=`${result.pagesComplete?"":`<p role="alert" style="background:#fff0d5;border:2px solid #b75300;padding:12px;font-weight:800">${esc((result.pageWarning||"Ο βοηθός δεν επιβεβαίωσε την πληρότητα του τιμολογίου.").replace("Οι προτάσεις δεν εφαρμόζονται.",""))} Για μεταφορά στο πρόχειρο, έλεγξε όλες τις σελίδες του πρωτοτύπου και επιβεβαίωσε όταν πατήσεις «Έγκριση & μεταφορά στα πρόχειρα».</p>`}<div data-quantity-review hidden style="background:#fff0d5;border:2px solid #b75300;padding:12px"><p data-quantity-warning></p><label><input type="checkbox" data-confirm-quantity> Έλεγξα όλες τις γραμμές στο πρωτότυπο και επιβεβαιώνω τις ποσότητές τους, παρά τη διαφορά με το συνολικό πλήθος του εντύπου.</label></div><h3>Τιμολόγιο προς έλεγχο · ${working.length} γραμμές</h3><p>Διόρθωσε τα πεδία στον πίνακα. Οι αλλαγές μένουν εδώ μέχρι να επιλέξεις γραμμή και να πατήσεις εφαρμογή.${working.some(line=>number(line.unitDiscountAmount)>0)?" Η Έκπτωση 1 είναι το ισοδύναμο ποσοστό της τυπωμένης έκπτωσης ανά τεμάχιο, προσαρμοσμένο στη στρογγυλοποιημένη καθαρή αξία της ίδιας γραμμής. Έλεγξε την τυπωμένη έκπτωση στη φωτογραφία.":""}</p>${working.length?`<label style="display:block;margin:8px 0;font-weight:700"><input type="checkbox" data-select-all> Επιλογή όλων των γραμμών που έλεγξα στη φωτογραφία</label><button type="button" data-confirm-one-unit style="padding:11px 15px;margin:8px 0;border:1px solid #18506b;border-radius:8px;font-weight:700">Επιλεγμένα: 1 πακέτο = 1 τεμάχιο αποθήκης</button><button type="button" data-bulk-piece>Επιλεγμένες γραμμές: τεμ.</button>${editableTable(working)}<fieldset data-excise-review hidden><legend>ΕΦΚ που δεν αναγράφεται ανά γραμμή</legend><p>Επίλεξε μόνο τα είδη στα οποία αφορά ο φόρος και έλεγξε τα τεμάχια ανά συσκευασία.</p><label>Ποσό ΕΦΚ προ ΦΠΑ (€) <input data-excise-amount inputmode="decimal"></label> <button type="button" data-allocate-excise>Επιμερισμός ανά τεμάχιο</button> <button type="button" data-undo-excise hidden>Αναίρεση επιμερισμού</button></fieldset>`:"Δεν αναγνωρίστηκαν γραμμές."}<div data-apply-slot style="margin:10px 0"></div><p data-apply-status role="status" style="font-weight:700;color:#18506b"></p><p data-working-total style="font-weight:800"></p><div data-detailed-totals></div>`;
      printedArea.querySelector("[data-apply-slot]").appendChild(apply);
      const applyNote=printedArea.querySelector("[data-apply-status]");
      const setApplyStatus=message=>{status.textContent=message;applyNote.textContent=message};
      const workingTotal=printedArea.querySelector("[data-working-total]");
      const quantityBox=printedArea.querySelector("[data-confirm-quantity]");
      let applying=false;
      const quantityState=()=>invoiceQuantityConfirmation(working,result.printedQuantityTotal,{confirmed:quantityBox.checked,selectedCount:printedArea.querySelectorAll("[data-edit-select]:checked").length});
      const refreshQuantity=()=>{const state=quantityState();printedArea.querySelector("[data-quantity-review]").hidden=!state.required;printedArea.querySelector("[data-quantity-warning]").textContent=`Οι ποσότητες των γραμμών αθροίζουν ${state.sum}, ενώ το έντυπο αναφέρει συνολικά ${result.printedQuantityTotal}. Επίλεξε όλες τις γραμμές που έλεγξες και επιβεβαίωσε τη διαφορά.`;apply.disabled=applying||state.required&&!state.allowed;};
      quantityBox.addEventListener("change",refreshQuantity);
      const refreshTotal=()=>{const amounts=working.map(rowAmounts);const net=working.reduce((sum,line,index)=>sum+amounts[index].net+number(line.exciseTotal),0);const vat=amounts.reduce((sum,row)=>sum+row.vat,0);const gross=amounts.reduce((sum,row)=>sum+row.gross,0);workingTotal.textContent=`Καθαρό με ΕΦΚ ${euro(net)} € + ΦΠΑ ${euro(vat)} € = ${euro(gross)} € · τυπωμένο ${printedTotal===null?"μη αναγνώσιμο":`${euro(printedTotal)} €`} · διαφορά ${printedTotal===null?"—":`${euro(Math.abs(gross-printedTotal))} €`}`;const taxGroups=new Map();working.forEach((line,index)=>{const rate=number(line.vatRate),group=taxGroups.get(rate)||{net:0,vat:0};group.net+=amounts[index].net+number(line.exciseTotal);group.vat+=amounts[index].vat;taxGroups.set(rate,group)});printedArea.querySelector("[data-detailed-totals]").innerHTML=`<div style="background:#eef4f7;padding:12px;border-radius:8px"><b>Σύνολα τιμολογίου</b><div>Σύνολο ποσότητας παραστατικού: <b>${euro(working.reduce((sum,line)=>sum+number(line.quantity),0))}</b></div>${[...taxGroups].sort((a,b)=>a[0]-b[0]).map(([rate,group])=>`<div>Καθαρή αξία ΦΠΑ ${esc(rate)}%: ${euro(group.net)} € · ΦΠΑ: ${euro(group.vat)} €</div>`).join("")}<div>Καθαρή αξία: <b>${euro(net)} €</b> · ΦΠΑ: <b>${euro(vat)} €</b></div><div style="background:#daf3e5;padding:8px;margin-top:6px;font-size:20px;font-weight:800">Πληρωτέο ${euro(gross)} €</div></div>`;apply.hidden=working.length===0;refreshQuantity()};
      let exciseAllocationReady=null;
      const exciseReview=printedArea.querySelector("[data-excise-review]");
      if(exciseReview){
        const amountInput=exciseReview.querySelector("[data-excise-amount]");
        const allocateButton=exciseReview.querySelector("[data-allocate-excise]");
        const undoButton=exciseReview.querySelector("[data-undo-excise]");
        const grossOf=lines=>lines.reduce((sum,line)=>sum+rowAmounts(line).gross,0);
        exciseReview.hidden=printedTotal===null||printedTotal-grossOf(working)<=0.05||
          working.some(line=>number(line.exciseTotal)!==0);
        const selectedIndexes=()=>[...printedArea.querySelectorAll("[data-edit-select]:checked")]
          .map(box=>Number(box.dataset.editSelect));
        const replaceRow=(index,line)=>{
          working[index]=line;
          printedArea.querySelector(`[data-row="${index}"][data-field="exciseTotal"]`).value=line.exciseTotal;
          for(const [name,value] of Object.entries(rowAmounts(line))){
            const cell=printedArea.querySelector(`[data-${name}="${index}"]`);
            if(cell)cell.textContent=euro(value);
          }
        };
        allocateButton.onclick=()=>{
          try{
            const indexes=selectedIndexes();
            if(!indexes.length)throw new Error("Επίλεξε τις γραμμές στις οποίες αφορά ο ΕΦΚ.");
            const before=indexes.map(index=>({...working[index]}));
            const rates=new Set(before.map(line=>number(line.vatRate)));
            if(rates.size!==1||![6,13,24].includes([...rates][0])||
                before.some(line=>invoiceMeasureUnit(line.invoiceUnit)||!validPrinted(line,true)||(line.invoiceUnit==="PIECE"&&number(line.stockUnitsPerInvoiceUnit)!==1))){
              throw new Error("Έλεγξε τις αξίες, τον κοινό συντελεστή ΦΠΑ και τα τεμάχια των επιλεγμένων γραμμών.");
            }
            const allocation=allocateInvoiceExcisePerPiece(number(amountInput.value),before.map(line=>({
              stockQuantity:number(line.quantity)*number(line.stockUnitsPerInvoiceUnit),
              netAmount:rowAmounts(line).net,
              exciseTotal:number(line.exciseTotal)
            })));
            const after=before.map((line,index)=>{
              const updated={...line,exciseTotal:allocation[index].exciseTotal.toFixed(2)};
              return {...updated,grossAmount:rowAmounts(updated).gross.toFixed(2)};
            });
            const preview=working.slice();
            indexes.forEach((index,position)=>{preview[index]=after[position]});
            if(Math.abs(grossOf(preview)-printedTotal)>0.05){
              throw new Error("Ο επιμερισμός δεν συμφωνεί με το τυπωμένο πληρωτέο. Έλεγξε το ποσό ΕΦΚ και τις γραμμές.");
            }
            indexes.forEach((index,position)=>replaceRow(index,after[position]));
            const applied=after.map(line=>JSON.stringify(line));
            exciseAllocationReady=()=>{
              const selected=new Set(selectedIndexes());
              return indexes.every((index,position)=>selected.has(index)&&JSON.stringify(working[index])===applied[position]);
            };
            allocateButton.disabled=true;
            undoButton.hidden=false;
            undoButton.onclick=()=>{
              indexes.forEach((index,position)=>{
                const line={...working[index],exciseTotal:before[position].exciseTotal};
                replaceRow(index,{...line,grossAmount:rowAmounts(line).gross.toFixed(2)});
              });
              exciseAllocationReady=null;
              allocateButton.disabled=false;
              undoButton.hidden=true;
              refreshTotal();
              setApplyStatus("Ο επιμερισμός ΕΦΚ αναιρέθηκε.");
            };
            refreshTotal();
            setApplyStatus(`Επιμερίστηκαν ${euro(number(amountInput.value))} € ΕΦΚ σε ${indexes.length} γραμμές. Έλεγξε τα σύνολα και πάτησε έγκριση για μεταφορά στο πρόχειρο.`);
          }catch(error){setApplyStatus(error.message)}
        };
      }
      const refreshMeasureCell=index=>{
        const cell=printedArea.querySelector(`[data-row="${index}"][data-field="stockMeasureUnit"],[data-row="${index}"][data-field="stockUnitsPerInvoiceUnit"]`)?.closest("td");
        if(cell)cell.innerHTML=tableInput(working[index],index,"stockUnitsPerInvoiceUnit");
      };
      refreshTotal();
      printedArea.querySelector("[data-select-all]")?.addEventListener("change",event=>{printedArea.querySelectorAll("[data-edit-select]").forEach(box=>box.checked=event.target.checked);refreshQuantity()});
      printedArea.querySelector("[data-confirm-one-unit]")?.addEventListener("click",()=>{
        const selected=[...printedArea.querySelectorAll("[data-edit-select]:checked")].map(box=>Number(box.dataset.editSelect));
        if(!selected.length){setApplyStatus("Επίλεξε πρώτα τις γραμμές που έλεγξες στο πρωτότυπο.");return}
        if(selected.some(index=>invoiceMeasureUnit(working[index].invoiceUnit))){setApplyStatus("Για βάρος ή όγκο επίλεξε τη μονάδα αποθήκης στη γραμμή.");return}
        if(!window.confirm(`Επιβεβαιώνεις ότι σε καθεμία από τις ${selected.length} επιλεγμένες γραμμές, 1 πακέτο ή σακουλάκι είναι 1 τεμάχιο αποθήκης; Δεν αφορά κιβώτια πολλών τεμαχίων. Αλλάζει μόνο ο συντελεστής στον πίνακα· η μεταφορά γίνεται με το κουμπί έγκρισης.`))return;
        for(const index of selected){working[index].stockUnitsPerInvoiceUnit="1";printedArea.querySelector(`[data-row="${index}"][data-field="stockUnitsPerInvoiceUnit"]`).value="1"}
        refreshTotal();setApplyStatus(`Επιβεβαιώθηκε συντελεστής 1 για ${selected.length} επιλεγμένες γραμμές. Έλεγξε ποσότητες και αξίες και πάτησε «Έγκριση & μεταφορά στα πρόχειρα».`);
      });
      printedArea.querySelector("[data-bulk-piece]")?.addEventListener("click",()=>{
        const selected=printedArea.querySelectorAll("[data-edit-select]:checked");
        if(!selected.length){setApplyStatus("Επίλεξε πρώτα τις γραμμές που θέλεις να ορίσεις ως τεμάχια.");return}
        for(const box of selected){
          const index=Number(box.dataset.editSelect);
          working[index].invoiceUnit="PIECE";
          working[index].stockUnitsPerInvoiceUnit="1";
          printedArea.querySelector(`[data-row="${index}"][data-field="invoiceUnit"]`).value="PIECE";
          working[index].stockMeasureUnit="";
          refreshMeasureCell(index);
        }
        refreshTotal();
        setApplyStatus(`Ορίστηκαν τεμάχια σε ${selected.length} γραμμές. Οι αλλαγές θα περάσουν με την έγκριση μεταφοράς.`);
      });
      printedArea.addEventListener("change",event=>{refreshQuantity();const index=Number(event.target.dataset.editSelect);if(event.target.checked&&Number.isInteger(index)&&working[index]?.supplierCode&&!invoiceMeasureUnit(working[index].invoiceUnit)){overlay.querySelector("[data-rule-product]").value=String(index);overlay.querySelector("[data-rule-factor]").value=number(working[index].stockUnitsPerInvoiceUnit)>1?working[index].stockUnitsPerInvoiceUnit:"24"}});
      printedArea.addEventListener("input",event=>{const field=event.target.dataset.field,index=Number(event.target.dataset.row);if(!field||!working[index])return;working[index][field]=event.target.value;if(field==="description")working[index].descriptionTyped=true;if(field==="invoiceUnit"){if(!measureFactor(working[index]))working[index].stockMeasureUnit="";refreshMeasureCell(index)}if(field==="stockMeasureUnit"||field==="quantity")refreshMeasureCell(index);if(field==="invoiceUnit"&&working[index].invoiceUnit==="PIECE"&&String(working[index].stockUnitsPerInvoiceUnit??"").trim()===""){working[index].stockUnitsPerInvoiceUnit="1";printedArea.querySelector(`[data-row="${index}"][data-field="stockUnitsPerInvoiceUnit"]`).value="1"}quantityBox.checked=false;if(["quantity","unitCost","discount1","discount2","discount3","exciseTotal","vatRate"].includes(field))working[index].allowPrintedRounding=false;const amounts=rowAmounts(working[index]);working[index].netAmount=amounts.net.toFixed(2);working[index].grossAmount=amounts.gross.toFixed(2);for(const [name,value] of Object.entries(amounts)){const cell=printedArea.querySelector(`[data-${name}="${index}"]`);if(cell)cell.textContent=euro(value)}refreshTotal()});

      const valid=result.corrections.filter(change=>lineById.has(change.lineId)&&labels[change.field]);
      proposals.innerHTML=`${valid.length||extra.length?`<h3>Άλλες προτάσεις για το πρόχειρο</h3><p>Επίλεξε μόνο όσα επιβεβαιώνεις στη φωτογραφία.</p>`:""}${valid.map((change,index)=>{const line=lineById.get(change.lineId);return `<label style="display:block;background:#fff9dc;border-left:4px solid #c48009;margin:6px 0;padding:9px"><input type="checkbox" data-change="${index}"> <b>${esc(line.description)} · ${esc(labels[change.field])}</b><br><small>Τώρα: ${esc(line[change.field]??"—")} → Πρόταση: ${esc(change.value)}</small><br><small>${esc(change.reason)}</small></label>`}).join("")}${extra.map((line,index)=>`<label style="display:block;background:#ffe8e6;margin:6px 0;padding:9px"><input type="checkbox" data-delete="${index}"> Διαγραφή από πρόχειρο: ${esc(line.description)} · ${euro(line.grossAmount)} € <small>(δεν αντιστοιχίστηκε στο έντυπο· επιβεβαίωσε ότι δεν υπάρχει σε άλλη σελίδα)</small></label>`).join("")}`;
      apply.hidden=working.length===0;apply.onclick=async()=>{
        if(applying)return;
        if(exciseAllocationReady&&!exciseAllocationReady()){
          setApplyStatus("Άλλαξαν οι γραμμές ή η επιλογή του επιμερισμού ΕΦΚ. Κάνε αναίρεση και υπολόγισέ τον ξανά.");
          return;
        }
        if(!quantityState().allowed){setApplyStatus("Επίλεξε όλες τις γραμμές που έλεγξες και επιβεβαίωσε τη διαφορά συνολικής ποσότητας πριν από την εφαρμογή.");return}
        const invalidQuantityIndex=working.findIndex(row=>!Number.isFinite(number(row.quantity))||number(row.quantity)<=0);
        if(invalidQuantityIndex!==-1){
          const input=printedArea.querySelector(`[data-row="${invalidQuantityIndex}"][data-field="quantity"]`);
          input?.focus();
          input?.scrollIntoView?.({block:"nearest",inline:"nearest"});
          setApplyStatus(`Γραμμή ${working[invalidQuantityIndex].sequence}: Η ποσότητα τιμολογίου πρέπει να είναι αριθμός μεγαλύτερος από 0. Έλεγξέ την στο πρωτότυπο.`);
          return;
        }
        const currentGross=working.reduce((sum,line)=>sum+rowAmounts(line).gross,0);
        if(printedTotal===null||Math.abs(currentGross-printedTotal)>0.05){setApplyStatus("Οι υπολογισμένες γραμμές δεν συμφωνούν με το τυπωμένο πληρωτέο εντός 0,05 €. Διόρθωσε πρώτα τις αξίες.");return}
        let chosen=[...proposals.querySelectorAll("[data-change]:checked")].map(node=>valid[Number(node.dataset.change)]);
        const additions=[...proposals.querySelectorAll("[data-add]:checked")].map(node=>missing[Number(node.dataset.add)]);
        const deletions=[...proposals.querySelectorAll("[data-delete]:checked")].map(node=>extra[Number(node.dataset.delete)]);
        const edited=[...printedArea.querySelectorAll("[data-edit-select]:checked")].map(node=>working[Number(node.dataset.editSelect)]);
        const rowPatches=new Map();
        for(const row of edited){
          if(!validPrinted(row,true)){const issue=printedReviewIssue({...row,confidence:"certain"});const input=printedArea.querySelector(`[data-row="${working.indexOf(row)}"][data-field="${issue.includes("τεμάχια ανά συσκευασία")?"stockUnitsPerInvoiceUnit":issue.includes("μονάδα")?"invoiceUnit":issue.includes("περιγραφή")?"description":issue.toLocaleLowerCase("el-GR").includes("ποσότητα")?"quantity":issue.includes("εκπτώσεις")?"discount1":issue.includes("ΦΠΑ")?"vatRate":"unitCost"}"]`);input?.focus();input?.scrollIntoView?.({block:"nearest",inline:"nearest"});setApplyStatus(`Γραμμή ${row.sequence}: ${issue} Διόρθωσε το επισημασμένο πεδίο και ξαναπάτησε μεταφορά.`);return}
          if(!row.matchingLineId){const previous=additions.findIndex(line=>line.sequence===row.sequence);if(previous>=0)additions[previous]=row;else additions.push(row);continue}
          const before=lineById.get(row.matchingLineId);if(!before){setApplyStatus("Η γραμμή του πρόχειρου άλλαξε. Άνοιξε ξανά τον βοηθό.");return}
          const storedRow={...row,...transferMeasuredLine(row)};
          const patch={};for(const field of editableFields){
            // Αντιστοιχισμένη γραμμή κρατά την περιγραφή που έχει (ίσως τη διόρθωσε ο χρήστης)· αλλάζει μόνο αν γράφτηκε εδώ άλλη.
            if(field==="description"&&before.productId&&!row.descriptionTyped)continue;
            const value=storedRow[field];if(field==="supplierCode"||field==="description"||field==="invoiceUnit"){if(String(value??"")!==String(before[field]??""))patch[field]=value}else if(Math.abs(number(value)-number(before[field]))>0.000001)patch[field]=number(value)}
          for(const field of ["printedMeasureUnit","stockMeasureUnit"])if(storedRow[field]&&storedRow[field]!==before[field])patch[field]=storedRow[field];
          if(Object.keys(patch).length||Math.abs(number(before.netAmount)-number(row.netAmount))>.000001){if(invoicePrintedRounding(row))patch.printedNetAmount=number(row.netAmount);rowPatches.set(row.matchingLineId,patch);chosen=chosen.filter(change=>change.lineId!==row.matchingLineId)}
        }
        if(!chosen.length&&!additions.length&&!deletions.length&&!rowPatches.size){setApplyStatus(edited.length?"Οι επιλεγμένες γραμμές είναι ήδη ίδιες με το πρόχειρο. Δεν υπάρχουν αλλαγές προς αποθήκευση. Ελέγξτε τον προμηθευτή πριν την οριστικοποίηση.":"Επίλεξε τις γραμμές στον πίνακα ή την επιλογή όλων αφού τις συγκρίνεις με τη φωτογραφία. Έπειτα πάτησε ξανά Εφαρμογή.");return}
        const grouped=new Map();for(const change of chosen){const patch=grouped.get(change.lineId)||{};patch[change.field]=change.field==="description"||change.field==="invoiceUnit"?change.value:number(change.value);grouped.set(change.lineId,patch)}
        for(const [lineId,patch] of rowPatches)grouped.set(lineId,patch);
        for(const patch of grouped.values())if(Number(patch.stockUnitsPerInvoiceUnit)>1&&patch.invoiceUnit===undefined)patch.invoiceUnit="PACKAGE";
        // Human confirmation permits draft edits only; the AI page warning remains visible.
        // Never infer permission from assistant prose or carry confirmation to a later preview.
        if(!result.pagesComplete&&!window.confirm("Ο βοηθός δεν επιβεβαίωσε την πληρότητα του τιμολογίου. Έλεγξες όλες τις σελίδες και τις επιλεγμένες γραμμές στο πρωτότυπο και θέλεις να τις μεταφέρεις στο ίδιο πρόχειρο; Η μεταφορά δεν οριστικοποιεί το τιμολόγιο.")){
          setApplyStatus("Η μεταφορά ακυρώθηκε. Δεν άλλαξε το πρόχειρο.");return;
        }
        applying=true;apply.disabled=true;let done=0;try{
          const latest=await api(`/api/purchase-orders/${encodeURIComponent(orderId)}/detail`);
          if(latest.order.id!==draftIdentity.id||latest.order.storeId!==draftIdentity.storeId||latest.order.sourceDocumentId!==draftIdentity.sourceDocumentId||latest.order.status!=="NEW"||(manualSource?(latest.order.sourceType||latest.order.sourceDocumentId||latest.order.awaitingInvoice||latest.order.storeId!==manualSource.storeId):latest.order.sourceType!=="POS_OCR_DRAFT")||Number(latest.order.reopenVersion||0)!==Number(order.reopenVersion||0))throw new Error("Το πρόχειρο δεν είναι πλέον διαθέσιμο για αλλαγές.");
          if(scopeActive&&!scopeActive())throw new Error("Η παραγγελία έκλεισε ή άλλαξε το επιλεγμένο κατάστημα.");
          const now=new Map(latest.lines.map(line=>[line.id,line]));
          if(now.size!==lineById.size||[...lineById].some(([id,line])=>!now.has(id)||draftLineSnapshotFields.some(field=>String(now.get(id)[field]??"")!==String(line[field]??""))))throw new Error("Το πρόχειρο άλλαξε στο μεταξύ. Κλείσε και άνοιξε ξανά τον βοηθό.");
          for(const change of chosen)if(!now.has(change.lineId)||String(now.get(change.lineId)[change.field]??"")!==String(lineById.get(change.lineId)[change.field]??""))throw new Error("Μια επιλεγμένη γραμμή άλλαξε στο μεταξύ. Κλείσε και άνοιξε ξανά τον βοηθό.");
          const transfer=await api(`/api/purchase-orders/${encodeURIComponent(orderId)}/assistant-line-transfer`,{
            method:"POST",body:JSON.stringify({
              storeId:latest.order.storeId,
              sourceDocumentId:latest.order.sourceDocumentId??null,
              reopenVersion:Number(latest.order.reopenVersion||0),
              snapshot:latest.lines.map(({id,updatedAt})=>({id,updatedAt})),
              updates:[...grouped].map(([id,patch])=>({id,patch})),
              additions:additions.map(line=>({
                supplierCode:line.supplierCode||null,description:line.description.trim().slice(0,250),
                quantity:number(line.quantity),unitCost:number(line.unitCost),...transferMeasuredLine(line),discount1:number(line.discount1),
                discount2:number(line.discount2),discount3:number(line.discount3),exciseTotal:number(line.exciseTotal),
                vatRate:number(line.vatRate),...(invoicePrintedRounding(line)?{printedNetAmount:number(line.netAmount)}:{})
              })),
              deletions:deletions.map(line=>line.id)
            })
          });
          done=transfer.count;
          additions.forEach((line,index)=>{line.matchingLineId=transfer.addedIds[index]});
          const after=await api(`/api/purchase-orders/${encodeURIComponent(orderId)}/detail`);
          const difference=Math.abs(Number(after.totals.gross||0)-Number(printedTotal??source.document.totalGross??0));
          setApplyStatus(`Αποθηκεύτηκαν ${done} γραμμές. Σύνολο πρόχειρου ${euro(after.totals.gross)} € · ${printedTotal===null?"προηγούμενη ανάγνωση":"τυπωμένο"} ${euro(printedTotal??source.document.totalGross)} € · διαφορά ${euro(difference)} €.${printedTotal===null?" Επιβεβαίωσε το πληρωτέο στο έντυπο.":difference>0.05?" Χρειάζεται επιπλέον έλεγχος.":" Το πληρωτέο συμφωνεί εντός 0,05 €· έλεγξε και κάθε είδος."}`);
          lineById.clear();after.lines.forEach(line=>lineById.set(line.id,line));productPreparations?.refresh(after);
          current.innerHTML=`<b>Τρέχον πρόχειρο · ${after.lines.length} γραμμές · καθαρό ${euro(after.totals.net)} € · ΦΠΑ ${euro(after.totals.vat)} € · πληρωτέο ${euro(after.totals.gross)} €</b><div style="margin-top:7px">${after.lines.map(lineHtml).join("")}</div>`;
          printedArea.querySelectorAll("[data-edit-select]:checked").forEach(box=>box.checked=false);
          working.forEach((row,index)=>{const tr=printedArea.querySelector(`[data-edit-select="${index}"]`)?.closest("tr");if(tr&&row.matchingLineId)tr.style.background="#fff"});
          proposals.replaceChildren();apply.hidden=false;changed=true;
        }catch(error){status.textContent=done?`Αποθηκεύτηκαν ${done} γραμμές. ${error.message}`:`${error.message} Ανανέωσε το πρόχειρο πριν από νέα μεταφορά.`}finally{applying=false;apply.disabled=false;quantityBox.checked=false;refreshQuantity()}
      };
      status.textContent=result.pagesComplete?`Έλεγχος ολοκληρώθηκε · ${valid.length} διορθώσεις υπαρχουσών γραμμών, ${missingPhysical.length} γραμμές που λείπουν από το πρόχειρο (${missing.length} με όλα τα πεδία και βεβαιότητα), ${uncertainPhysical.length} γραμμές ΠΡΟΣ ΕΛΕΓΧΟ στον πίνακα, ${extra.length} προς έλεγχο διαγραφής. ${printedTotal===null?"Πληρωτέο από προηγούμενη ανάγνωση":"Τυπωμένο πληρωτέο"} ${euro(printedTotal??source.document.totalGross)} €.`:result.pageWarning||"Το παραστατικό δεν διαβάστηκε πλήρως.";
    }catch(error){status.textContent=error.message}finally{ask.disabled=false}
  };
  if(!manualSource)overlay.querySelector("[data-ask]").click();
}
