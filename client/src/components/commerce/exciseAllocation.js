import {isExciseChargeLine} from "../../../../shared/excise-line.mjs";
import {allocateInvoiceExcisePerPiece} from "../../../../shared/invoice-excise-allocation.mjs";

// 28/12/2026 (Ριζαρείου, ΧΡΙΣΤΟΦΟΡΑΤΟΣ ΤΔΑ-Β 62423): το myDATA στέλνει τον ΕΦΚ ως γραμμή. Ο χρήστης βάζει
// το ποσό στα είδη, όπως είναι τυπωμένο, και η γραμμή φεύγει μαζί με τις αλλαγές, σε μία κίνηση.
const cents=value=>{
  const text=String(value??"").trim().replace(",",".");
  if(!text)return 0;
  const result=Math.round(Number(text)*100);
  return Number.isSafeInteger(result)&&result>=0&&Math.abs(Number(text)*100-result)<1e-6?result:NaN;
};
const pieces=line=>Number(line.quantity||0)*(line.invoiceUnit==="PACKAGE"?Number(line.stockUnitsPerInvoiceUnit||0):1);

export function installExciseAllocation({modal,data,api,openModal,esc,money,refresh,current}){
  const order=data.order;
  if(order.status!=="NEW"||order.awaitingInvoice||(order.sourceType!=="POS_OCR_DRAFT"&&(order.sourceType||order.sourceDocumentId)))return;
  for(const line of data.lines.filter(isExciseChargeLine)){
    // Χωρίς δικαίωμα διόρθωσης δεν υπάρχει ούτε το κουμπί της γραμμής.
    const edit=[...modal.querySelectorAll("[data-line-edit]")].find(node=>node.dataset.lineEdit===line.id);
    if(!edit||!(Math.round(Number(line.netAmount)*100)>0))continue;
    const button=document.createElement("button");
    button.type="button";
    button.dataset.exciseAllocate=line.id;
    button.textContent="Μοίρασε τον ΕΦΚ";
    button.style.cssText="background:#0b6249;color:#fff;font-weight:800;border-radius:6px;padding:5px 9px;white-space:nowrap";
    button.addEventListener("click",()=>showExciseAllocation({data,line,api,openModal,esc,money,refresh,current}));
    const row=edit.closest(".row"),description=row?.querySelector(".desc")||row?.children[3];
    if(description){
      const cell=document.createElement("span");
      cell.append(document.createTextNode(`${line.description} `),button);
      description.replaceWith(cell);
    }else edit.after(button);
    edit.remove();
  }
}

export function showExciseAllocation({data,line,api,openModal,esc,money,refresh,current}){
  const order=data.order,total=Math.round(Number(line.netAmount)*100);
  // Ίδιος ΦΠΑ με τον φόρο, ώστε το πληρωτέο να μένει ίδιο.
  const rows=data.lines.filter(row=>row.id!==line.id&&!isExciseChargeLine(row)&&Number(row.vatRate)===Number(line.vatRate));
  const m=openModal(`<div class="po-modal-title blue"><div><h2>Μοίρασε τον ΕΦΚ · ${money(total/100)}</h2><b>${esc(order.invoiceNumber||"")} · ${esc(order.supplierName||"Χωρίς προμηθευτή")}</b></div><button type="button" data-po-close>×</button></div>
    <div style="padding:4px 14px 14px"><p style="margin:10px 0">Γράψε δίπλα σε κάθε είδος τον ΕΦΚ που γράφει το τιμολόγιο.</p>
    ${rows.length?`<div style="max-height:48vh;overflow:auto"><table style="width:100%;border-collapse:collapse;text-align:left"><thead><tr><th scope="col">Είδος</th><th scope="col">Τεμ.</th><th scope="col">Καθ. αξία</th><th scope="col">ΕΦΚ €</th></tr></thead><tbody>${rows.map((row,index)=>`<tr style="border-top:1px solid #dce5e2"><td style="padding:7px 4px"><label><input type="checkbox" data-excise-pick="${index}"> ${esc(row.description)}</label></td><td>${esc(pieces(row).toLocaleString("el-GR"))}</td><td>${money(row.netAmount)}</td><td><input data-excise-value="${index}" type="text" inputmode="decimal" aria-label="ΕΦΚ για ${esc(row.description)}" style="width:86px;padding:8px;text-align:right">${Number(row.exciseTotal)>0?`<small style="display:block">έχει ήδη ${money(row.exciseTotal)}</small>`:""}</td></tr>`).join("")}</tbody></table></div>
    <p>Δεν τον γράφει ανά είδος; Τσέκαρε τα είδη που έχουν ΕΦΚ και πάτησε <button type="button" data-excise-even>Μοίρασμα ανά τεμάχιο</button> (μόνο για είδη ίδιου μεγέθους)</p>`:`<p role="alert">Δεν υπάρχει είδος με ΦΠΑ ${esc(Number(line.vatRate))}%, όπως ο φόρος. Έλεγξε τον ΦΠΑ των γραμμών.</p>`}
    <p data-excise-left role="status" style="font-weight:900;font-size:17px"></p><p data-excise-error role="alert" style="color:#a71919"></p>
    <div style="display:flex;gap:9px;flex-wrap:wrap"><button type="button" class="primary" data-excise-save disabled>✓ Αποθήκευση</button><button type="button" data-po-close>Άκυρο</button></div></div>`);
  const inputs=[...m.querySelectorAll("[data-excise-value]")],picks=[...m.querySelectorAll("[data-excise-pick]")];
  const left=m.querySelector("[data-excise-left]"),error=m.querySelector("[data-excise-error]"),save=m.querySelector("[data-excise-save]");
  let busy=false;
  const update=()=>{
    const values=inputs.map(input=>cents(input.value)),invalid=values.some(Number.isNaN),rest=total-values.reduce((sum,value)=>sum+(value||0),0);
    left.textContent=invalid?"Έλεγξε τα ποσά: έως δύο δεκαδικά.":rest===0?"✓ Μοιράστηκε όλος ο ΕΦΚ.":rest>0?`Μένουν ${money(rest/100)}`:`Περισσεύουν ${money(-rest/100)}`;
    left.style.color=!invalid&&rest===0?"#176b32":"#a75d00";
    save.disabled=busy||invalid||rest!==0;
    return values;
  };
  inputs.forEach((input,index)=>input.addEventListener("input",()=>{picks[index].checked=cents(input.value)>0;error.textContent="";update()}));
  picks.forEach((pick,index)=>pick.addEventListener("change",()=>{if(!pick.checked)inputs[index].value="";update()}));
  m.querySelector("[data-excise-even]")?.addEventListener("click",()=>{
    error.textContent="";
    const chosen=rows.map((row,index)=>({row,index})).filter(({index})=>picks[index].checked);
    if(!chosen.length){error.textContent="Τσέκαρε πρώτα τα είδη που έχουν ΕΦΚ.";return}
    try{
      const split=allocateInvoiceExcisePerPiece(total/100,chosen.map(({row})=>({stockQuantity:pieces(row),netAmount:Number(row.netAmount)})));
      inputs.forEach(input=>{input.value=""});
      chosen.forEach(({index},position)=>{inputs[index].value=split[position].exciseTotal.toFixed(2).replace(".",",")});
    }catch{error.textContent="Έλεγξε πρώτα τα τεμάχια των ειδών που τσέκαρες."}
    update();
  });
  save.addEventListener("click",async()=>{
    const values=update();
    if(save.disabled||!current())return;
    busy=true;save.disabled=true;error.textContent="";
    try{
      await api(`/api/purchase-orders/${encodeURIComponent(order.id)}/assistant-line-transfer`,{method:"POST",body:JSON.stringify({
        storeId:order.storeId,sourceDocumentId:order.sourceDocumentId??null,reopenVersion:Number(order.reopenVersion||0),
        snapshot:data.lines.map(row=>({id:row.id,updatedAt:new Date(row.updatedAt).toISOString()})),
        updates:rows.flatMap((row,index)=>values[index]>0?[{id:row.id,patch:{exciseTotal:(Math.round(Number(row.exciseTotal||0)*100)+values[index])/100}}]:[]),
        additions:[],deletions:[line.id]
      })});
      m.remove();
      if(current())await refresh();
    }catch(failure){busy=false;error.textContent=failure.message;update()}
  });
  update();
  return m;
}
