export const slowStockMode='slow-stock';
export const slowStockLabel='Υψηλό απόθεμα / χαμηλές πωλήσεις';
export const slowStockCapabilities=['financial-slow-stock.read','financial-slow-stock.email'];
export function slowStockRequestCapability(method,path){
 if(method==='GET'&&path==='/api/commerce/sales/financial-reports/slow-stock')return slowStockCapabilities[0];
 if(method==='POST'&&path==='/api/commerce/sales/financial-reports/slow-stock/email')return slowStockCapabilities[1];
 return null;
}
export function previousClosedMonth(today){
 const d=new Date(today.slice(0,7)+'-01T00:00:00Z');d.setUTCDate(0);const to=d.toISOString().slice(0,10);return {from:to.slice(0,7)+'-01',to};
}
export function formatSlowStockPurchaseDate(value){
 const match=typeof value==='string'&&value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
 return match?`${match[3]}/${match[2]}/${match[1]}`:'—';
}
const clean=value=>String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,500);
export function slowStockText(report){
 return [slowStockLabel+' · '+clean(report.storeName),`Πωλήσεις: ${report.from} έως ${report.to} · ώρα Ελλάδας`,
 `Τρέχον απόθεμα κατά τον υπολογισμό: ${report.asOf} (UTC). Δεν είναι απόθεμα τέλους επιλεγμένου μήνα.`,
 `Κριτήρια: απόθεμα > 5 και πωληθείσα ποσότητα έως ${report.maxSold} μονάδες είδους. Οι επιστροφές δεν μειώνουν το κριτήριο πωλήσεων.`,
 'Μόνο στοιχεία για έλεγχο μεταφοράς ή επιστροφής σε προμηθευτή. Δεν γίνεται αυτόματη ενέργεια. Άγνωστες μονάδες/ασυνεπή στοιχεία εξαιρούνται.',
 `Είδη: ${report.rows.length} · Εξαιρέθηκαν λόγω ελλιπών στοιχείων/μονάδας: ${report.excluded??0}`,...report.rows.map(r=>`${clean(r.name)} · ${clean(r.sku)} · ${clean(r.unit)} · Απόθεμα ${r.stock} · Πωλήσεις ${r.sold} · Επιστροφές ${r.returned} · Καθαρή κίνηση ${r.net}${Object.hasOwn(r,'lastPurchaseDate')?` · Τελευταία αγορά ${formatSlowStockPurchaseDate(r.lastPurchaseDate)}`:''}`)].join('\n');
}
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function slowStockPrintHtml(report){
 return `<!doctype html><html lang="el"><meta charset="utf-8"><title>${escape(slowStockLabel)}</title><style>body{font:12px Arial,sans-serif;color:#17364d;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccd7df;padding:6px;text-align:left}thead{display:table-header-group}tr{break-inside:avoid}pre{white-space:pre-wrap;font:inherit}@page{size:A4 landscape;margin:12mm}</style><h1>${escape(slowStockLabel)}</h1><pre>${escape(slowStockText({...report,rows:[]}).replace('Είδη: 0',`Είδη: ${report.rows.length}`))}</pre><table><thead><tr>${['Είδος','Κωδικός','Μονάδα','Τελευταία αγορά','Απόθεμα','Πωλήσεις','Επιστροφές','Καθαρή κίνηση'].map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody>${report.rows.map(r=>'<tr>'+[r.name,r.sku,r.unit,formatSlowStockPurchaseDate(r.lastPurchaseDate),r.stock,r.sold,r.returned,r.net].map(x=>'<td>'+escape(x)+'</td>').join('')+'</tr>').join('')}</tbody></table></html>`;
}
