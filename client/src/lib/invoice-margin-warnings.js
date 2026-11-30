import {invoiceMarginWarnings} from '../../../shared/product-margin-warnings.mjs';
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const percent=n=>Number(n).toLocaleString('el-GR',{maximumFractionDigits:2});
export const marginWarningText=rows=>`Προσοχή: ${rows.length} γραμμές προϊόντων με αρνητικό margin.\n${rows.map(r=>`${r.name} · ${r.sku||''} · ${percent(r.margin)}%`).join('\n')}\nΕλέγξτε λιανική, κόστος ανά τεμάχιο, συσκευασία και αντιστοίχιση στην Αποθήκη.`;
export function invoiceMarginNoticeHtml(detail){
 const rows=detail.marginWarnings||invoiceMarginWarnings(detail);
 if(!rows.length)return '';
 return `<details data-negative-margin-warning style="background:#fff1f2;color:#991b1b;padding:8px 12px;border:1px solid #dc2626">
 <summary style="cursor:pointer;font-weight:700">Προσοχή: ${rows.length} γραμμές με αρνητικό margin</summary>
 <div style="max-height:min(20vh,150px);overflow:auto;white-space:pre-line">${escape(marginWarningText(rows).split('\n').slice(1).join('\n'))}</div>
 </details>`;
}

const auth=()=>{try{return `${sessionStorage.getItem('storeOperatorToken')||''}:${localStorage.getItem('token')||''}`}catch{return ''}};
export async function confirmOrderMargin({api,order,current,confirm=window.confirm,action='οριστικοποίηση'}){
 const token=auth(),active=()=>current()&&auth()===token;
 const detail=await api(`/api/purchase-orders/${encodeURIComponent(order.id)}/detail?marginCheck=true&storeId=${encodeURIComponent(order.storeId)}`);
 if(!active())return false;
 if(detail.order?.id!==order.id||detail.order?.storeId!==order.storeId||!Array.isArray(detail.marginWarnings))throw Error('Δεν επιβεβαιώθηκε ο έλεγχος margin.');
 if(detail.marginWarnings.length&&!confirm(marginWarningText(detail.marginWarnings)+`\n\nΣυνέχεια ${action} παρά την προειδοποίηση;`))return false;
 return active();
}
