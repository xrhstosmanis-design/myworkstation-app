import {invoiceMarginWarnings} from '../../../shared/product-margin-warnings.mjs';
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const percent=n=>Number(n).toLocaleString('el-GR',{maximumFractionDigits:2});
const hint=r=>r.packHint?` · ΠΡΟΣ ΕΛΕΓΧΟ: μοιάζει συσκευασία των ${r.packHint}`:'';
export const marginWarningText=rows=>`Προσοχή: ${rows.length} γραμμές προϊόντων με αρνητικό margin.\n${rows.map(r=>`${r.name} · ${r.sku||''} · ${percent(r.margin)}%${hint(r)}`).join('\n')}\nΕλέγξτε λιανική, κόστος ανά τεμάχιο, συσκευασία και αντιστοίχιση στην Αποθήκη.`;
const cardChangeLine=r=>r.kind==='SIZE_MISMATCH'?`άλλο μέγεθος: το τιμολόγιο γράφει ${r.invoiceMl} ml · καρτέλα: ${r.currentCard}`
 :r.kind==='CARD_MISMATCH'?`η καρτέλα δεν μοιάζει: ${r.currentCard} · μήπως: ${r.suggestedCard}`
 :`πριν: ${r.previousCard} (${r.previousInvoices} τιμολόγια) · τώρα: ${r.currentCard}`;
export const cardChangeWarningText=rows=>`Προσοχή: ${rows.length} γραμμές ίσως πάνε σε λάθος καρτέλα.\n${rows.map(r=>`${r.name}\n   ${cardChangeLine(r)}`).join('\n')}\nΈλεγξε ότι είναι το σωστό είδος. Αλλιώς το απόθεμα και το κόστος μπαίνουν σε λάθος καρτέλα.`;
const money=n=>Number(n).toLocaleString('el-GR',{minimumFractionDigits:2,maximumFractionDigits:3});
export const costJumpWarningText=rows=>`Προσοχή: ${rows.length} γραμμές χωρίς λιανική με κόστος τεμαχίου πολύ πάνω από την προηγούμενη αγορά.\n${rows.map(r=>`${r.name} · ${r.sku||''} · ${money(r.netCost)} € αντί ${money(r.previousPieceCost)} € (×${percent(r.ratio)})${hint(r)}`).join('\n')}\nΣυνήθως σημαίνει κούτα καταχωρημένη ως 1 τεμάχιο.`;
const cardVatLine=r=>`${r.currentCard}${r.sku?` (${r.sku})`:''} · τιμολόγιο ${percent(r.invoiceVat)}% · καρτέλα ${percent(r.cardVat)}%`;
export const cardVatWarningText=rows=>`Προσοχή: ${rows.length} είδη έχουν άλλον ΦΠΑ στην καρτέλα από το τιμολόγιο.\n${rows.map(cardVatLine).join('\n')}\nΜε τον ΦΠΑ της καρτέλας βγαίνει η απόδειξη. Αν το τιμολόγιο είναι σωστό, διόρθωσε την καρτέλα στην Αποθήκη.`;
// Typing this word is the explicit "the line is correct as printed" choice.
export const PACK_OVERRIDE_WORD='ΣΩΣΤΟ';
const overrideAccepted=answer=>String(answer||'').trim().toUpperCase()==='ΣΩΣΤΟ'||String(answer||'').trim().toUpperCase()==='ΣΩΣΤΌ';
export function confirmPackOverride(rows,prompt=globalThis.prompt){
 const hinted=rows.filter(r=>r.packHint);
 if(!hinted.length)return true;
 if(typeof prompt!=='function')return false;
 return overrideAccepted(prompt(`${hinted.length} γραμμές γράφουν συσκευασία στην περιγραφή αλλά καταχωρήθηκαν ως 1 τεμάχιο:\n${hinted.map(r=>`${r.name} → ${r.packHint} τεμάχια`).join('\n')}\n\nΑν είναι σωστές όπως είναι, γράψε ${PACK_OVERRIDE_WORD} για να συνεχίσεις.`,''));
}
export function invoiceMarginNoticeHtml(detail){
 const rows=detail.marginWarnings||invoiceMarginWarnings(detail),jumps=Array.isArray(detail.costJumpWarnings)?detail.costJumpWarnings:[];
 const margin=rows.length?`<details data-negative-margin-warning style="background:#fff1f2;color:#991b1b;padding:8px 12px;border:1px solid #dc2626">
 <summary style="cursor:pointer;font-weight:700">Προσοχή: ${rows.length} γραμμές με αρνητικό margin</summary>
 <div style="max-height:min(20vh,150px);overflow:auto;white-space:pre-line">${escape(marginWarningText(rows).split('\n').slice(1).join('\n'))}</div>
 </details>`:'';
 const jump=jumps.length?`<details data-cost-jump-warning style="background:#fff7ed;color:#9a3412;padding:8px 12px;border:1px solid #ea580c">
 <summary style="cursor:pointer;font-weight:700">Προσοχή: ${jumps.length} γραμμές με κόστος πολύ πάνω από την προηγούμενη αγορά</summary>
 <div style="max-height:min(20vh,150px);overflow:auto;white-space:pre-line">${escape(costJumpWarningText(jumps).split('\n').slice(1).join('\n'))}</div>
 </details>`:'';
 const packs=Array.isArray(detail.packHintWarnings)?detail.packHintWarnings:[];
 const pack=packs.length?`<details data-pack-hint-warning style="background:#fefce8;color:#854d0e;padding:8px 12px;border:1px solid #ca8a04">
 <summary style="cursor:pointer;font-weight:700">ΠΡΟΣ ΕΛΕΓΧΟ: ${packs.length} γραμμές γράφουν συσκευασία αλλά καταχωρήθηκαν ως 1 τεμάχιο</summary>
 <div style="max-height:min(20vh,150px);overflow:auto;white-space:pre-line">${escape(packs.map(r=>`${r.name} · ${r.sku||''} → κούτα των ${r.packHint}`).join('\n'))}</div>
 </details>`:'';
 const cards=Array.isArray(detail.cardChangeWarnings)?detail.cardChangeWarnings:[];
 const card=cards.length?`<details data-card-change-warning open style="background:#fff7ed;color:#9a3412;padding:8px 12px;border:1px solid #ea580c">
 <summary style="cursor:pointer;font-weight:700">Προσοχή: ${cards.length} γραμμές ίσως πάνε σε λάθος καρτέλα</summary>
 <div style="max-height:min(20vh,150px);overflow:auto;white-space:pre-line">${escape(cardChangeWarningText(cards).split('\n').slice(1).join('\n'))}</div>
 </details>`:'';
 const vats=Array.isArray(detail.cardVatWarnings)?detail.cardVatWarnings:[];
 const vat=vats.length?`<details data-card-vat-warning open style="background:#fff1f2;color:#991b1b;padding:8px 12px;border:1px solid #dc2626">
 <summary style="cursor:pointer;font-weight:700">Προσοχή: ${vats.length} είδη με άλλον ΦΠΑ στην καρτέλα από το τιμολόγιο</summary>
 <div style="max-height:min(20vh,150px);overflow:auto;white-space:pre-line">${escape(cardVatWarningText(vats).split('\n').slice(1).join('\n'))}</div>
 </details>`:'';
 return card+vat+margin+jump+pack;
}

const auth=()=>{try{return `${sessionStorage.getItem('storeOperatorToken')||''}:${localStorage.getItem('token')||''}`}catch{return ''}};
export async function confirmOrderMargin({api,order,current,confirm=window.confirm,prompt=globalThis.prompt,refresh=null,action='οριστικοποίηση'}){
 const token=auth(),active=()=>current()&&auth()===token;
 const detail=await api(`/api/purchase-orders/${encodeURIComponent(order.id)}/detail?marginCheck=true&storeId=${encodeURIComponent(order.storeId)}`);
 if(!active())return false;
 if(detail.order?.id!==order.id||detail.order?.storeId!==order.storeId||!Array.isArray(detail.marginWarnings))throw Error('Δεν επιβεβαιώθηκε ο έλεγχος margin.');
 const jumps=Array.isArray(detail.costJumpWarnings)?detail.costJumpWarnings:[];
 const packOnly=Array.isArray(detail.packHintWarnings)?detail.packHintWarnings:[];
 const hinted=[...detail.marginWarnings,...jumps,...packOnly].filter(r=>r.packHint&&r.lineId);
 if(hinted.length&&detail.order?.status==='NEW'&&typeof refresh==='function'
  &&confirm(`${hinted.length} γραμμές μοιάζουν με κούτα καταχωρημένη ως 1 τεμάχιο:\n${hinted.map(r=>`${r.name} → κούτα των ${r.packHint}`).join('\n')}\n\nOK = διόρθωση συσκευασίας τώρα (μετά ελέγχεις τις γραμμές και πατάς ξανά) · Άκυρο = χωρίς διόρθωση`)){
  if(!active())return false;
  for(const r of hinted)await api(`/api/purchase-orders/${encodeURIComponent(order.id)}/lines/${encodeURIComponent(r.lineId)}`,{method:'PATCH',body:JSON.stringify({invoiceUnit:'PACKAGE',stockUnitsPerInvoiceUnit:r.packHint})});
  if(active())await refresh();
  return false;
 }
 const cards=Array.isArray(detail.cardChangeWarnings)?detail.cardChangeWarnings:[];
 if(cards.length){
  if(!confirm(cardChangeWarningText(cards)+`\n\nOK = είναι σωστό, συνέχεια ${action} · Άκυρο = επιστροφή για διόρθωση`))return false;
  if(!active())return false;
  // Remembering the answer must never stop the invoice; it only asks again.
  try{await api(`/api/purchase-orders/${encodeURIComponent(order.id)}/card-changes/accept`,{method:'POST',body:JSON.stringify({lineIds:cards.map(r=>r.lineId)})})}catch{}
  if(!active())return false;
 }
 const vats=Array.isArray(detail.cardVatWarnings)?detail.cardVatWarnings:[];
 if(vats.length){
  if(!confirm(cardVatWarningText(vats)+`\n\nOK = η καρτέλα είναι σωστή, συνέχεια ${action} · Άκυρο = επιστροφή για διόρθωση`))return false;
  if(!active())return false;
  try{await api(`/api/purchase-orders/${encodeURIComponent(order.id)}/card-vat/accept`,{method:'POST',body:JSON.stringify({lineIds:vats.map(r=>r.lineId)})})}catch{}
  if(!active())return false;
 }
 if(detail.marginWarnings.length&&!confirm(marginWarningText(detail.marginWarnings)+`\n\nΣυνέχεια ${action} παρά την προειδοποίηση;`))return false;
 if(jumps.length&&!confirm(costJumpWarningText(jumps)+`\n\nΣυνέχεια ${action} παρά την προειδοποίηση;`))return false;
 if(!active())return false;
 if(!confirmPackOverride([...detail.marginWarnings,...jumps],prompt))return false;
 return active();
}
