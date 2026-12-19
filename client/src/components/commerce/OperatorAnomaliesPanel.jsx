import React,{useEffect,useRef,useState} from "react";
import "./operator-anomalies.css";

const eur=value=>Number(value||0).toLocaleString("el-GR",{style:"currency",currency:"EUR"});
const per100=value=>value==null?"—":Number(value).toLocaleString("el-GR",{minimumFractionDigits:1,maximumFractionDigits:1});
const athensToday=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Athens",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const shiftDate=(date,days)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*86400000).toISOString().slice(0,10);

export default function OperatorAnomaliesPanel({api,storeId}){
  const today=athensToday();
  const [from,setFrom]=useState(shiftDate(today,-6)),[to,setTo]=useState(today);
  const [data,setData]=useState(null),[error,setError]=useState(""),[locked,setLocked]=useState(false),[loading,setLoading]=useState(false);
  const request=useRef(0);

  const load=async()=>{
    if(!storeId){setData(null);setError("Επίλεξε κατάστημα.");return}
    const current=++request.current;
    setLoading(true);setError("");setLocked(false);
    try{
      const result=await api(`/api/commerce/operator-anomalies?storeId=${encodeURIComponent(storeId)}&from=${from}&to=${to}`);
      if(request.current===current&&result.storeId===storeId)setData(result);
    }catch(e){
      if(request.current!==current)return;
      setData(null);
      if(e.status===403&&/module/i.test(e.message||""))setLocked(true);
      setError(e.message||"Δεν φορτώθηκαν τα στοιχεία.");
    }finally{if(request.current===current)setLoading(false)}
  };
  // Αλλαγή καταστήματος: καθαρίζει την προηγούμενη προβολή και απορρίπτει καθυστερημένα αποτελέσματα.
  useEffect(()=>{setData(null);load()},[storeId]);

  return <section className="operator-anomalies" data-store-id={storeId||""}>
    <header>
      <h2>Ασυνήθιστες κινήσεις χειριστών</h2>
      <p>Σύγκριση κάθε χειριστή με τους υπόλοιπους του ίδιου καταστήματος, ανά 100 είδη που πέρασε στο ταμείο. Μόνο προβολή· δεν αλλάζει τίποτα.</p>
    </header>
    <form className="operator-anomalies-filter" onSubmit={e=>{e.preventDefault();load()}}>
      <label>Από<input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)}/></label>
      <label>Έως<input type="date" value={to} min={from} max={today} onChange={e=>setTo(e.target.value)}/></label>
      <button type="submit" disabled={loading}>{loading?"Φόρτωση…":"Εμφάνιση"}</button>
    </form>
    {locked&&<div className="operator-anomalies-locked"><b>Το module «Ασυνήθιστες Κινήσεις Χειριστών» δεν είναι ενεργό για αυτό το κατάστημα.</b><span>Ζήτησε ενεργοποίηση από τη MyWorkStation.</span></div>}
    {error&&!locked&&<div className="commerce-error">{error}</div>}
    {data&&<>
      <div className={`operator-anomalies-summary ${data.flaggedCount?"has-flags":""}`}>
        {data.flaggedCount
          ?<b>{data.flaggedCount===1?"1 χειριστής χρειάζεται έλεγχο":`${data.flaggedCount} χειριστές χρειάζονται έλεγχο`}</b>
          :<b>Καμία ασυνήθιστη κίνηση για την περίοδο</b>}
        <span>{data.from} έως {data.to} · {data.totals.items.toLocaleString("el-GR")} είδη στο ταμείο</span>
        {!data.comparable&&<span>Χρειάζονται τουλάχιστον δύο χειριστές με αρκετές κινήσεις για σύγκριση.</span>}
      </div>
      {data.operators.filter(row=>row.needsReview).map(row=><article key={row.operatorId||row.operatorName} className="operator-anomalies-flag">
        <h3>{row.operatorName}</h3>
        <ul>{row.flags.map(flag=><li key={flag.category}>{flag.text}</li>)}</ul>
      </article>)}
      <div className="operator-anomalies-table-wrap">
        <table className="operator-anomalies-table">
          <thead><tr><th>Χειριστής</th><th>Είδη</th><th>Αφαιρέσεις / ακυρώσεις</th><th>Μειώσεις τιμής</th><th>Επιστροφές</th><th>Εκπτώσεις κοινού</th></tr></thead>
          <tbody>{data.operators.map(row=>{const m=row.metrics,flagged=new Set(row.flags.map(flag=>flag.category));return <tr key={row.operatorId||row.operatorName} className={row.needsReview?"flagged":""}>
            <td>{row.operatorName}</td>
            <td>{row.items.toLocaleString("el-GR")}</td>
            <td className={flagged.has("voids")?"flag":""}>{m.voids.count} · {eur(m.voids.value)}<small>{per100(m.voids.ratePer100)}/100 (υπόλοιποι {per100(m.voids.othersRatePer100)}) · είδη {m.voids.removals.count}, καλάθια {m.voids.cancels.count}</small></td>
            <td className={flagged.has("priceDowns")?"flag":""}>{m.priceDowns.count} · {eur(m.priceDowns.value)}<small>{per100(m.priceDowns.ratePer100)}/100 (υπόλοιποι {per100(m.priceDowns.othersRatePer100)})</small></td>
            <td className={flagged.has("returns")?"flag":""}>{m.returns.count} · {eur(m.returns.value)}<small>{per100(m.returns.ratePer100)}/100 (υπόλοιποι {per100(m.returns.othersRatePer100)})</small></td>
            <td>{row.discounts}</td>
          </tr>})}</tbody>
        </table>
      </div>
      <p className="operator-anomalies-notice">{data.notice} Ένδειξη εμφανίζεται όταν ο χειριστής έχει τουλάχιστον {data.options.minCount} κινήσεις και διπλάσιο ή μεγαλύτερο ποσοστό από τους υπόλοιπους.</p>
    </>}
  </section>;
}
