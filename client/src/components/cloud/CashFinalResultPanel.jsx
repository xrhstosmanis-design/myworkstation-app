import React,{useEffect,useRef,useState} from "react";

// Read-only final cash result for one day: the same calculation as the daily
// owner email. It never changes amounts, reviews or approvals.
const previousDay=day=>{const d=new Date(`${day}T12:00:00Z`);d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10);};
const label=day=>day.split("-").reverse().join("/");
const messages={
  DAY_NOT_COMPLETE:"Το τελικό αποτέλεσμα βγαίνει όταν κλείσει η επιχειρηματική ημέρα.",
  NOT_CONFIGURED:"Δεν έχουν οριστεί ακόμη οι βάρδιες και τα ταμεία του καταστήματος για την αυτόματη αναφορά.",
  NOT_ENABLED:"Η αυτόματη συμφωνία ταμείων δεν είναι ενεργή για το κατάστημα.",
  UNAVAILABLE:"Δεν υπάρχουν ακόμη πλήρη στοιχεία για την ημέρα (π.χ. ανοιχτή βάρδια ή εκκρεμής καταμέτρηση)."
};

export default function CashFinalResultPanel({api,storeId,date}){
  const [day,setDay]=useState(date),[result,setResult]=useState(null),[error,setError]=useState(""),[loading,setLoading]=useState(false);
  const sequence=useRef(0),apiRef=useRef(api);
  apiRef.current=api;
  useEffect(()=>{setDay(date)},[date,storeId]);
  useEffect(()=>{
    if(!day||!storeId)return;
    const current=++sequence.current;
    setLoading(true);setError("");setResult(null);
    apiRef.current(`/api/cash-reconciliation/stores/${encodeURIComponent(storeId)}/final-result?${new URLSearchParams({date:day})}`)
      .then(value=>{if(current===sequence.current)setResult(value)})
      .catch(err=>{if(current===sequence.current)setError(err.message||"Δεν φορτώθηκε το τελικό αποτέλεσμα.")})
      .finally(()=>{if(current===sequence.current)setLoading(false)});
    return()=>{sequence.current++;};
  },[storeId,day]);
  const lines=result?.lines||[];
  const tone=result?.status==="AGREES"?"agreement":result?.status?"needs-review":"";
  return <section className={`cash-daily-summary ${tone}`} style={{display:"block"}} aria-label="Τελικό αποτέλεσμα ταμείων">
    <header style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap",marginBottom:8}}>
      <h4 style={{margin:0}}>Τελικό αποτέλεσμα · {day?label(day):"—"}{result?.provisional?" · προσωρινό":""}</h4>
      <span style={{display:"flex",gap:6}}>
        <button type="button" onClick={()=>setDay(previousDay(day))} disabled={loading}>Προηγούμενη ημέρα</button>
        {day!==date&&<button type="button" onClick={()=>setDay(date)} disabled={loading}>Επιλεγμένη ημέρα</button>}
      </span>
    </header>
    {loading&&<p>Φόρτωση…</p>}
    {error&&<p className="cash-negative">{error}</p>}
    {!loading&&result&&!lines.length&&<p>{messages[result.status]||"Δεν υπάρχει αποτέλεσμα για την ημέρα."}</p>}
    {lines.length>0&&<div>{lines.slice(1).map((line,index)=>{
      const heading=line==="Προς έλεγχο",first=index===0,note=index===lines.length-2;
      return <div key={index} style={{margin:"3px 0",fontWeight:first||heading?"bold":"normal",fontSize:note?12:first?16:14,marginTop:heading?10:3,color:note?"#516575":undefined}}>{line}</div>;
    })}</div>}
  </section>;
}
