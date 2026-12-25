import React,{useState} from 'react';

// Super Admin: repair approved purchase lines whose case was posted as one
// unit. The list is pasted as JSON [{lineId,factor}] or as "lineId,factor"
// lines; nothing is written before the preview is confirmed.
const money=v=>Number(v||0).toLocaleString('el-GR',{minimumFractionDigits:2,maximumFractionDigits:3});
const reasons={NOT_FOUND:'Δεν βρέθηκε',ALREADY_REPAIRED:'Έχει ήδη διορθωθεί',NOT_APPROVED:'Δεν είναι εγκεκριμένη',NO_STOCK_POSTING:'Χωρίς κίνηση αποθήκης',PACK_ALREADY_SET:'Έχει ήδη συσκευασία',NO_QUANTITY:'Χωρίς ποσότητα'};

export function parsePackRepairList(text){
  const raw=String(text||'').trim();
  if(!raw)return [];
  if(raw.startsWith('['))return JSON.parse(raw).map(i=>({lineId:String(i.lineId||'').trim(),factor:Number(i.factor)}));
  return raw.split(/\r?\n/).map(l=>l.trim()).filter(Boolean).map(l=>{const [lineId,factor]=l.split(/[,;\t ]+/);return {lineId:String(lineId||'').trim(),factor:Number(factor)}});
}

export default function PurchasePackRepairPanel({request}){
  const [text,setText]=useState(''),[preview,setPreview]=useState(null),[receipt,setReceipt]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const items=()=>parsePackRepairList(text);
  const load=async()=>{setBusy(true);setError('');setPreview(null);setReceipt(null);try{setPreview(await request('/api/platform/purchase-pack-repair/preview',{method:'POST',body:JSON.stringify({items:items()})}))}catch(e){setError(e.message)}finally{setBusy(false)}};
  const apply=async()=>{if(busy||!preview)return;setBusy(true);setError('');try{const r=await request('/api/platform/purchase-pack-repair/apply',{method:'POST',body:JSON.stringify({items:items(),confirm:true,previewHash:preview.hash})});setReceipt(r);setPreview(null)}catch(e){setError(e.message+' Κάνε νέα προεπισκόπηση πριν από νέα προσπάθεια.');setPreview(null)}finally{setBusy(false)}};
  const ok=preview?.lines?.filter(l=>l.ok)||[],bad=preview?.lines?.filter(l=>!l.ok)||[];
  const [reversal,setReversal]=useState(null),[reversalReceipt,setReversalReceipt]=useState(null);
  const loadReversal=async()=>{setBusy(true);setError('');setReversal(null);setReversalReceipt(null);try{setReversal(await request('/api/platform/purchase-pack-repair/count-reversal/preview',{method:'POST',body:'{}'}))}catch(e){setError(e.message)}finally{setBusy(false)}};
  const applyReversal=async()=>{if(busy||!reversal)return;setBusy(true);setError('');try{setReversalReceipt(await request('/api/platform/purchase-pack-repair/count-reversal/apply',{method:'POST',body:JSON.stringify({confirm:true,previewHash:reversal.hash})}));setReversal(null)}catch(e){setError(e.message+' Κάνε νέο έλεγχο πριν από νέα προσπάθεια.');setReversal(null)}finally{setBusy(false)}};
  return <section className="platform-security-card" aria-label="Διόρθωση συσκευασίας αγορών">
    <h3>Διόρθωση συσκευασίας εγκεκριμένων αγορών</h3>
    <p>Για γραμμές όπου η κούτα καταχωρήθηκε ως 1 τεμάχιο. Προσθέτει τα τεμάχια που λείπουν, γράφει τη συσκευασία στον προμηθευτή (και κεντρικά) και διορθώνει κόστος που είναι πάνω από τη λιανική. Μία φορά ανά γραμμή.</p>
    <label>Γραμμές (lineId,συσκευασία ανά γραμμή ή JSON)<textarea aria-label="Γραμμές διόρθωσης" rows={6} value={text} onChange={e=>{setText(e.target.value);setPreview(null)}}/></label>
    <button disabled={busy||!text.trim()} onClick={load}>{busy&&!preview?'Έλεγχος…':'Προεπισκόπηση'}</button>
    {error&&<p role="alert">{error}</p>}
    {preview&&<div role="status" aria-label="Προεπισκόπηση διόρθωσης">
      <p><b>{preview.summary.accepted}</b> γραμμές θα διορθωθούν · <b>+{money(preview.summary.stockUnitsAdded)}</b> τεμάχια απόθεμα · <b>{preview.summary.productCostsUpdated}</b> κόστη ειδών{preview.summary.awaitingInvoiceLines?<> · <b>{preview.summary.awaitingInvoiceLines}</b> σε αναμονή τιμολογίου (μόνο συσκευασία)</>:null}{preview.summary.stockExcludedLines?<> · <b>{preview.summary.stockExcludedLines}</b> τιμολογήθηκαν χωρίς αποθήκη (χωρίς αλλαγή αποθέματος)</>:null}{preview.summary.countedLines?<> · <b>{preview.summary.countedLines}</b> μετρήθηκαν σε μεταγενέστερη απογραφή (χωρίς αλλαγή αποθέματος)</>:null} · {preview.summary.rejected} εκτός</p>
      <details><summary>Αναλυτικά</summary><ul>{ok.map(l=><li key={l.lineId}>{l.productName} · {l.invoiceNumber} · {l.quantity} × {l.factor} → {l.counted?'απογραφή: χωρίς αλλαγή αποθέματος':l.excluded?'τιμολογήθηκε χωρίς αποθήκη: χωρίς αλλαγή αποθέματος':l.lineOnly?'αναμονή τιμολογίου':`+${money(l.stockDelta)} τμχ`} · {money(l.pieceCost)} €/τμχ{l.updatesProductCost?' · νέο κόστος':''}</li>)}{bad.map(l=><li key={l.lineId}>{l.productName||l.lineId}: {reasons[l.reason]||l.reason}</li>)}</ul></details>
      <button disabled={busy||!ok.length} onClick={apply}>{busy?'Εφαρμογή…':`Εφαρμογή ${ok.length} διορθώσεων`}</button>
    </div>}
    {receipt&&<div role="status" aria-label="Αποτέλεσμα διόρθωσης"><b>Ολοκληρώθηκε:</b> {receipt.results.filter(r=>!r.skipped).length} γραμμές · {receipt.results.filter(r=>r.centralLearned).length} στην κεντρική γνώση · {receipt.results.filter(r=>r.costUpdated).length} κόστη · {receipt.results.filter(r=>r.skipped).length+receipt.rejected.length} εκτός</div>}
    <h4>Διορθώσεις πάνω σε απογραφή</h4>
    <p>Βρίσκει διορθώσεις που πρόσθεσαν τεμάχια σε είδη που είχαν ήδη μετρηθεί σε μεταγενέστερη απογραφή και αφαιρεί μόνο αυτά τα τεμάχια. Η συσκευασία και το κόστος της γραμμής μένουν.</p>
    <button disabled={busy} onClick={loadReversal}>{busy&&!reversal?'Έλεγχος…':'Έλεγχος απογραφών'}</button>
    {reversal&&<div role="status" aria-label="Προεπισκόπηση αντιστροφής">
      <p><b>{reversal.summary.lines}</b> γραμμές · <b>−{money(reversal.summary.units)}</b> τεμάχια{Object.entries(reversal.summary.byStore||{}).map(([store,v])=><span key={store}> · {store}: {v.lines} γραμμές, −{money(v.units)}</span>)}</p>
      <details><summary>Αναλυτικά</summary><ul>{reversal.lines.map(l=><li key={l.lineId}>{l.storeName} · {l.productName} · {l.invoiceNumber} · −{money(l.quantity)} τμχ</li>)}</ul></details>
      <button disabled={busy||!reversal.lines.length} onClick={applyReversal}>{busy?'Αντιστροφή…':`Αντιστροφή ${reversal.lines.length} γραμμών`}</button>
    </div>}
    {reversalReceipt&&<div role="status" aria-label="Αποτέλεσμα αντιστροφής"><b>Ολοκληρώθηκε:</b> {reversalReceipt.results.filter(r=>!r.skipped).length} γραμμές · −{money(-reversalReceipt.results.reduce((s,r)=>s+(r.stockDelta||0),0))} τεμάχια</div>}
  </section>;
}
