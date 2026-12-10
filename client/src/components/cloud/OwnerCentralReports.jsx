import React,{useEffect,useState} from "react";
import CentralSalesBreakdown from "./CentralSalesBreakdown.jsx";
import {businessPicturePreset} from "./business-picture-dates.js";

const categories={turnover:"Τζίρος",expenses:"Έξοδα",products:"Πωλήσεις ειδών"};
const euro=new Intl.NumberFormat("el-GR",{style:"currency",currency:"EUR"});
const units=new Intl.NumberFormat("el-GR",{maximumFractionDigits:4});

function Reports({api,onClose}){
  const [kind,setKind]=useState("turnover");
  const [filters,setFilters]=useState(()=>({...businessPicturePreset("CURRENT_MONTH"),q:""}));
  const [submitted,setSubmitted]=useState(filters);
  const [drilldown,setDrilldown]=useState(null);
  const [data,setData]=useState(null),[error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    setData(null);
    setError("");
    const query=new URLSearchParams({kind,from:submitted.from,to:submitted.to});
    if(kind==="products")query.set("q",submitted.q);
    api(`/api/owner-central-reports?${query}`).then(result=>{
      if(active)setData(result);
    }).catch(cause=>{if(active)setError(cause.message)});
    return ()=>{active=false};
  },[api,kind,submitted]);
  const change=event=>setFilters({...filters,[event.target.name]:event.target.value});
  return <section className="panel" aria-label="Αναφορές ιδιοκτήτη">
    <div className="store-operations-actions">
      {Object.entries(categories).map(([key,label])=><button type="button" key={key} aria-pressed={kind===key} onClick={()=>{setDrilldown(null);setKind(key);setSubmitted(filters)}}>{label}</button>)}
      <button type="button" onClick={onClose}>Κλείσιμο</button>
    </div>
    <form className="business-picture-criteria" onSubmit={event=>{event.preventDefault();setDrilldown(null);setSubmitted({...filters})}}>
      <label>Από<input required type="date" name="from" value={filters.from} onChange={change}/></label>
      <label>Έως<input required type="date" name="to" value={filters.to} onChange={change}/></label>
      {kind==="products"&&<label>Είδος, κωδικός ή barcode<input type="search" name="q" maxLength={160} value={filters.q} onChange={change}/></label>}
      <button type="submit">Αναζήτηση</button>
    </form>
    {error?<p role="alert">{error}</p>:!data?<p role="status">Φόρτωση αναφοράς…</p>:<>
      {data.excluded.length>0&&<p role="status">Εταιρείες χωρίς διαθέσιμη αναφορά για αυτή την κατηγορία · {data.excluded.join(", ")}</p>}
      {!data.rows.length&&<p role="status">Δεν υπάρχουν διαθέσιμα καταστήματα για αυτή την αναφορά.</p>}
      <div className="business-picture-table-wrap"><table>
        <caption>{categories[kind]} · {submitted.from} έως {submitted.to}{kind==="products"&&submitted.q?` · ${submitted.q}`:""}</caption>
        <thead><tr><th>Επιχείρηση</th><th>Κατάστημα</th>{kind==="products"&&<th>Ποσότητα</th>}<th>Αξία</th></tr></thead>
        <tbody>{data.rows.map(row=><tr key={row.id}><td>{row.company}</td><td>{row.store}</td>{kind==="products"&&<td><button type="button" className="business-expense-link" aria-label={`Ανάλυση ποσότητας για ${row.store}: ${units.format(row.quantity)}`} onClick={()=>setDrilldown({store:row})}>{units.format(row.quantity)}</button></td>}<td>{euro.format(row.amount)}</td></tr>)}</tbody>
        {data.rows.length>0&&<tfoot><tr><th colSpan={2}>{data.excluded.length?"Σύνολο διαθέσιμων καταστημάτων":"Γενικό σύνολο"}</th>{kind==="products"&&<td><button type="button" className="business-expense-link" aria-label={`Ανάλυση γενικού συνόλου: ${units.format(data.total.quantity)}`} onClick={()=>setDrilldown({store:null})}>{units.format(data.total.quantity)}</button></td>}<td>{euro.format(data.total.amount)}</td></tr></tfoot>}
      </table></div>
      {kind==="products"&&drilldown&&<CentralSalesBreakdown key={drilldown.store?.id??"all"}
        api={api} filters={submitted} store={drilldown.store} onClose={()=>setDrilldown(null)}/>}
    </>}
  </section>;
}

export default function OwnerCentralReports({api}){
  const [open,setOpen]=useState(false);
  return <div><button className="primary" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>Αναφορές</button>
    {open&&<Reports api={api} onClose={()=>setOpen(false)}/>}
  </div>;
}
