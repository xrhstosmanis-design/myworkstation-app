import React,{useEffect,useRef,useState} from "react";
import {centralSalesProductTotals} from "./central-sales-totals.js";

const euro=new Intl.NumberFormat("el-GR",{style:"currency",currency:"EUR"});
const units=new Intl.NumberFormat("el-GR",{maximumFractionDigits:4});

function ProductTable({title,products,total}){
  return <div className="business-picture-table-wrap"><table>
    <caption>{title}</caption>
    <thead><tr><th>Είδος</th><th>Κωδικός</th><th>Barcode</th><th>Ποσότητα</th><th>Αξία</th></tr></thead>
    <tbody>{products.length?products.map(product=><tr key={product.key??product.productId??product.name}>
      <td>{product.name}</td><td>{product.sku||"—"}</td><td>{product.barcode||"—"}</td>
      <td>{units.format(product.quantity)}</td><td>{euro.format(product.amount)}</td>
    </tr>):<tr><td colSpan={5}>Δεν βρέθηκαν πωλήσεις ειδών.</td></tr>}</tbody>
    <tfoot><tr><th colSpan={3}>Σύνολο</th><td>{units.format(total.quantity)}</td><td>{euro.format(total.amount)}</td></tr></tfoot>
  </table></div>;
}

export default function CentralSalesBreakdown({api,filters,store,onClose}){
  const [data,setData]=useState(null);
  const [error,setError]=useState("");
  const [printError,setPrintError]=useState("");
  const printable=useRef(null);
  const heading=useRef(null);
  useEffect(()=>{heading.current?.focus()},[]);
  useEffect(()=>{
    let active=true;
    const query=new URLSearchParams({kind:"products",detail:"products",...filters});
    if(store)query.set("storeId",store.id);
    api(`/api/owner-central-reports?${query}`).then(result=>{
      if(active)setData(result);
    }).catch(cause=>{if(active)setError(cause.message)});
    return ()=>{active=false};
  },[api,filters,store]);
  const print=()=>{
    const popup=window.open("","_blank");
    if(!popup){setPrintError("Επίτρεψε το αναδυόμενο παράθυρο για την εκτύπωση.");return}
    setPrintError("");
    popup.opener=null;
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="el"><meta charset="utf-8"><title>Ανάλυση πωλήσεων ειδών</title>
      <style>@page{size:A4 landscape;margin:12mm}body{font:13px Arial,sans-serif;color:#172b42}
      table{border-collapse:collapse;width:100%;margin:12px 0 20px}caption{text-align:left;font-weight:bold;padding:6px 0}
      th,td{border:1px solid #b9c6d4;padding:6px;text-align:left;overflow-wrap:anywhere}
      thead{display:table-header-group}tfoot{display:table-row-group}tr{break-inside:avoid}
      @media print{button{display:none}}</style>
      <button type="button" onclick="window.print()">Εκτύπωση / Αποθήκευση PDF</button><h1>Ανάλυση πωλήσεων ειδών</h1>${printable.current.innerHTML}</html>`);
    popup.document.close();
    popup.focus();
  };
  return <section aria-label="Ανάλυση πωλήσεων ειδών">
    <h3 ref={heading} tabIndex={-1}>Ανάλυση πωλήσεων ειδών</h3>
    <div className="store-operations-actions">
      <button className="primary" type="button" disabled={!data?.rows.length} onClick={print}>Εκτύπωση</button>
      <button type="button" onClick={onClose}>Κλείσιμο ανάλυσης</button>
    </div>
    {printError&&<p role="alert">{printError}</p>}
    {error?<p role="alert">{error}</p>:!data?<p role="status">Φόρτωση ανάλυσης…</p>:
      <div ref={printable}>
        <p>{filters.from} έως {filters.to}{filters.q&&` · ${filters.q}`}</p>
        {data.excluded.length>0&&<p>Εταιρείες χωρίς διαθέσιμη αναφορά · {data.excluded.join(", ")}</p>}
        {!data.rows.length&&<p role="status">Δεν υπάρχει διαθέσιμη ανάλυση.</p>}
        {!store&&data.rows.length>0&&<ProductTable title="Γενικό σύνολο ανά είδος" products={centralSalesProductTotals(data.rows)} total={data.total}/>}
        {data.rows.map(row=><ProductTable key={row.id} title={`${row.store} · ${row.company}`}
          products={[...row.products].sort((a,b)=>a.name.localeCompare(b.name,"el"))} total={row}/>)}
      </div>}
  </section>;
}
