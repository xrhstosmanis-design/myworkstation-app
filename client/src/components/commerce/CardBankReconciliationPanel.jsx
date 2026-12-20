import React,{useEffect,useRef,useState} from "react";
import "./card-bank-reconciliation.css";

const eur=cents=>(Number(cents||0)/100).toLocaleString("el-GR",{style:"currency",currency:"EUR"});
const day=value=>value?new Date(`${value}T12:00:00Z`).toLocaleDateString("el-GR",{weekday:"short",day:"2-digit",month:"2-digit",year:"numeric",timeZone:"UTC"}):"—";
const time=value=>value?new Date(value).toLocaleTimeString("el-GR",{hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:"Europe/Athens"}):"";
const readBase64=file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||"").split(",").pop()||"");r.onerror=()=>reject(new Error("Δεν διαβάστηκε το αρχείο."));r.readAsDataURL(file)});
const reasons={MISSING:"Λείπει πίστωση",BEFORE_FILE:"Πιθανόν πιστώθηκε πριν από το αρχείο",AFTER_FILE:"Αναμένεται μετά το τέλος του αρχείου"};
const kinds={DAY:"1 ημέρα",MULTI_DAY:"Πολλές ημέρες μαζί",SPLIT:"2 πιστώσεις"};

export default function CardBankReconciliationPanel({api,storeId}){
  const [file,setFile]=useState(null),[allCredits,setAllCredits]=useState(false),[fee,setFee]=useState("3"),[lag,setLag]=useState("5");
  const [data,setData]=useState(null),[error,setError]=useState(""),[locked,setLocked]=useState(false),[busy,setBusy]=useState(false);
  const request=useRef(0);
  // Αλλαγή καταστήματος: καθαρίζει την προβολή και απορρίπτει καθυστερημένα αποτελέσματα.
  useEffect(()=>{request.current++;setData(null);setError("");setLocked(false)},[storeId]);

  const run=async()=>{
    if(!storeId)return setError("Επίλεξε κατάστημα.");
    if(!file)return setError("Επίλεξε το αρχείο κινήσεων λογαριασμού από την τράπεζα.");
    const current=++request.current;
    setBusy(true);setError("");setLocked(false);setData(null);
    try{
      const dataBase64=await readBase64(file);
      const result=await api("/api/commerce/card-bank/preview",{method:"POST",body:JSON.stringify({storeId,filename:file.name,dataBase64,includeAllCredits:allCredits,maxFeePct:Number(fee)||0,maxLagDays:Math.trunc(Number(lag)||0)})});
      if(request.current===current&&result.storeId===storeId)setData(result);
    }catch(e){
      if(request.current!==current)return;
      if(e.status===403&&/module/i.test(e.message||""))setLocked(true);
      setError(e.message||"Δεν ολοκληρώθηκε ο έλεγχος.");
    }finally{if(request.current===current)setBusy(false)}
  };

  const missing=data?.unmatchedDays?.filter(d=>d.reason==="MISSING")||[];
  return <section className="card-bank">
    <header>
      <h2>Κάρτες έναντι τράπεζας</h2>
      <p>Ανέβασε την κίνηση λογαριασμού της τράπεζας (Excel ή CSV). Συγκρίνεται το σύνολο EFTPOS κάθε ημέρας από τα κλεισίματα βαρδιών με τις πιστώσεις καρτών. Προεπισκόπηση μόνο — δεν καταχωρίζεται τίποτα.</p>
    </header>
    <div className="card-bank-filter">
      <label>Αρχείο τράπεζας<input type="file" accept=".xlsx,.xls,.csv" onChange={e=>{setFile(e.target.files?.[0]||null);setData(null)}}/></label>
      <label>Μέγιστη προμήθεια %<input type="number" min="0" max="10" step="0.1" value={fee} onChange={e=>setFee(e.target.value)}/></label>
      <label>Ημέρες αναμονής πίστωσης<input type="number" min="0" max="10" step="1" value={lag} onChange={e=>setLag(e.target.value)}/></label>
      <label className="card-bank-check"><input type="checkbox" checked={allCredits} onChange={e=>setAllCredits(e.target.checked)}/>Όλες οι πιστώσεις (όχι μόνο όσες μοιάζουν με κάρτες)</label>
      <button type="button" onClick={run} disabled={busy||!file||!storeId}>{busy?"Έλεγχος…":"Έλεγχος"}</button>
    </div>
    {locked&&<div className="card-bank-locked"><b>Ο έλεγχος καρτών με την τράπεζα ανήκει στο module «Αυτόματος Έλεγχος Ταμείων».</b><span>Ζήτησε ενεργοποίηση για αυτό το κατάστημα.</span></div>}
    {error&&!locked&&<div className="card-bank-error">{error}</div>}
    {data&&<>
      <div className={`card-bank-summary${missing.length?" has-missing":""}`}>
        <b>{missing.length?`${missing.length} ημέρες χωρίς πίστωση στο αρχείο (${eur(data.totals.missingCents)})`:"Όλες οι ημέρες μέσα στο αρχείο βρήκαν πίστωση."}</b>
        <span>Αρχείο {day(data.statementFrom)} – {day(data.statementTo)} · {data.creditsInFile} πιστώσεις ({data.cardCreditsInFile} καρτών{data.includeAllCredits?", χρησιμοποιήθηκαν όλες":""}) · βάρδιες {day(data.shiftsFrom)} – {day(data.shiftsTo)}</span>
        <span>EFTPOS που ταίριαξε {eur(data.totals.matchedCardCents)} · πιστώθηκαν {eur(data.totals.matchedCreditCents)} · προμήθειες {eur(data.totals.feeCents)}</span>
        {!data.cardCreditsInFile&&!data.includeAllCredits&&<span>Δεν αναγνωρίστηκε καμία πίστωση καρτών από την αιτιολογία. Δοκίμασε «Όλες οι πιστώσεις».</span>}
      </div>
      {missing.length>0&&<div className="card-bank-block"><h3>Ημέρες για έλεγχο</h3>
        {missing.map(d=><div className="card-bank-missing" key={d.day}><b>{day(d.day)} · EFTPOS {eur(d.cents)}</b>
          <ul>{d.shifts.map(s=><li key={s.id}>{time(s.openedAt)} · {s.terminal||"Ταμείο"} · {s.operator||"—"} · {s.closed?`EFTPOS ${eur(s.eftposCents)}${s.posCents!==s.eftposCents?` (POS ${eur(s.posCents)})`:""}`:"ανοιχτή βάρδια"}</li>)}</ul></div>)}
      </div>}
      <div className="card-bank-block"><h3>Αντιστοιχίσεις</h3>
        {!data.matches.length?<p>Δεν βρέθηκε καμία αντιστοίχιση.</p>:<div className="card-bank-table-wrap"><table className="card-bank-table"><thead><tr><th>Ημέρες βαρδιών</th><th>EFTPOS</th><th>Πίστωση τράπεζας</th><th>Ποσό</th><th>Προμήθεια</th><th>Τύπος</th></tr></thead><tbody>
          {data.matches.map(m=><tr key={m.days.join("|")+m.credits.map(c=>c.id).join("|")}><td>{m.days.map(day).join(" + ")}</td><td>{eur(m.cardCents)}</td><td>{m.credits.map(c=><div key={c.id}>{day(c.day)} · {c.description||"—"}</div>)}</td><td>{eur(m.creditCents)}</td><td className={m.feePct>2.5?"high":""}>{eur(m.feeCents)} ({m.feePct.toLocaleString("el-GR")}%)</td><td>{kinds[m.kind]}</td></tr>)}
        </tbody></table></div>}
      </div>
      {data.unmatchedDays.some(d=>d.reason!=="MISSING")&&<div className="card-bank-block"><h3>Ημέρες στα όρια του αρχείου</h3><ul>{data.unmatchedDays.filter(d=>d.reason!=="MISSING").map(d=><li key={d.day}>{day(d.day)} · EFTPOS {eur(d.cents)} · {reasons[d.reason]}</li>)}</ul></div>}
      {data.unmatchedCredits.length>0&&<div className="card-bank-block"><h3>Πιστώσεις χωρίς αντιστοίχιση</h3><ul>{data.unmatchedCredits.map(c=><li key={c.id}>{day(c.day)} · {eur(c.cents)} · {c.description||"—"}</li>)}</ul></div>}
      <p className="card-bank-notice">{data.notice}</p>
    </>}
  </section>;
}
