import CashPosPaperReport from './CashPosPaperReport.jsx';
import CashPaperReadingPanel from "../shared/CashPaperReadingPanel.jsx";
import CashReconciliationPanel from "../shared/CashReconciliationPanel.jsx";
import CashReceiptNumbering from "./CashReceiptNumbering";
import RegisterReturnsPanel from "./RegisterReturnsPanel.jsx";
import CashFinalResultPanel from "./CashFinalResultPanel.jsx";
import CashReportPeriodFields from "../platform/CashReportPeriodFields.jsx";
import StorePendingInvoicePanel from "../store/StorePendingInvoicePanel.jsx";
import {cashChatEvidenceLines} from "../../lib/cash-chat-evidence.js";
import {cashReportPeriod} from "../../lib/cash-report-period.js";
import React,{useEffect,useMemo,useState,useRef} from "react";
import {CheckCircle2,Coins,RefreshCw,ShieldCheck,TrendingDown,TrendingUp,WalletCards} from "lucide-react";
import "./cash-control.css";

const number=value=>Number(value||0);
const money=value=>value==null?"—":number(value).toLocaleString("el-GR",{style:"currency",currency:"EUR"});
const OFFLINE_STALE_MS=24*3600000;
const offlineSaleLabel=row=>row.status==="SYNCED"?"ΣΥΓΧΡΟΝΙΣΤΗΚΕ":Date.now()-new Date(row.lastReportedAt).getTime()>OFFLINE_STALE_MS?"ΠΙΘΑΝΩΣ ΧΑΜΕΝΗ ΠΩΛΗΣΗ":row.status==="FAILED"?"ΑΠΟΤΥΧΙΑ":"ΣΕ ΑΝΑΜΟΝΗ";
const when=value=>value?new Date(value).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false}):"—";
const initialAmounts={drawer:"0",custody:"0",coins:"0",safe:"0"};
const findingLabels={CASH_SHORTAGE:"Έλλειμμα μετρητών",CASH_SURPLUS:"Πλεόνασμα μετρητών",POS_EFTPOS_DIFFERENCE:"Διαφορά POS–EFTPOS",EXPENSE_WITHOUT_DOCUMENT:"Έξοδο χωρίς παραστατικό",REVERSED_TRANSACTION:"Αντιλογισμένη συναλλαγή",ACTION_AFTER_SHIFT_CLOSE:"Ακύρωση ή επιστροφή μετά το κλείσιμο",ACTION_WITHOUT_ORIGINAL_SALE:"Ενέργεια χωρίς αρχική πώληση",MULTIPLE_ACTIONS_ON_SAME_SALE:"Πολλαπλές ενέργειες στην ίδια πώληση",ACTION_BY_DIFFERENT_OPERATOR:"Ενέργεια από διαφορετικό χειριστή",AMOUNT_MATCHES_CASH_DIFFERENCE:"Ποσό που ταιριάζει με τη διαφορά",REPEATED_AUDIT_AMOUNT:"Επαναλαμβανόμενο ποσό στα συμβάντα"};
const findingLabel=code=>findingLabels[code]||String(code||"").replace(/^AUDIT_/,"Συμβάν: ").replaceAll("_"," ");
// Stable export/audit vocabulary. These labels are intentionally not rendered as aggregate cards.
const cashControlExportLabels=["ΣΗΜΕΡΙΝΟΣ ΑΥΤΟΜΑΤΟΣ ΕΛΕΓΧΟΣ","Έξοδα χωρίς σωστό παραστατικό","κανόνας: μόνο Διαφορά και POS–EFTPOS","KAT RECONCILIATION 52-57","Store","Delivery","Online","Returns / Voids","Pending fiscalizations","Fail-closed alerts","EFTPOS ανά συσκευή"];

export default function CashControlPanel({api,store,readOnly=false,canReview=false,from,to,onFrom,onTo}){
  const [data,setData]=useState(null);
  const closeContext=useRef(null);closeContext.current={storeId:store.id,sessionId:data?.openSession?.id};
  const [daily,setDaily]=useState(null);
  const loadSequence=useRef(0);
  const [period,setPeriod]=useState(readOnly?"CUSTOM":"DAY"),[rangeFrom,setRangeFrom]=useState(""),[rangeTo,setRangeTo]=useState("");
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [eftposReview,setEftposReview]=useState(null);
  const [investigation,setInvestigation]=useState(null);
  const investigationSequence=useRef(0),investigationStore=useRef(store.id);
  investigationStore.current=store.id;
  const [reportDate,setReportDate]=useState(()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Athens",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()));
  const [fromTime,setFromTime]=useState("00:00"),[toTime,setToTime]=useState("23:59");
  const [openForm,setOpenForm]=useState({shiftLabel:"Πρωινή βάρδια",...initialAmounts,note:""});
  const [closeForm,setCloseForm]=useState({cashSales:"0",cardSales:"0",eftposTotal:"0",expenses:"0",transferIn:"0",transferOut:"0",...initialAmounts,note:""});

  const load=async()=>{
    if(readOnly)return;
    const sequence=++loadSequence.current;
    setLoading(true);setError("");
    try{
      const range=cashReportPeriod({period,date:reportDate,from:rangeFrom,to:rangeTo});
      const [result,dailyResult]=await Promise.all([api(`/api/cash/stores/${store.id}/overview`),api(`/api/cash/stores/${store.id}/daily-summary?${new URLSearchParams({...range,date:reportDate})}`)]);
      if(sequence!==loadSequence.current)return;
      if(!result||typeof result!=="object")throw new Error("Ο έλεγχος ταμείων δεν επέστρεψε στοιχεία. Πάτησε Ανανέωση.");
      setData(result);
      setDaily(dailyResult);
      if(!result.openSession){
        const suggested=result.suggestedOpening||{};
        setOpenForm(form=>({...form,
          drawer:String(suggested.drawer||0),custody:String(suggested.custody||0),
          coins:String(suggested.coins||0),safe:String(suggested.safe||0)
        }));
      }else{
        let ledgerSummary=null;
        try{
          const ledger=await api(`/api/transactions/stores/${store.id}/overview`);
          ledgerSummary=ledger.summaryBySession?.[result.openSession.id]||ledger.summary||null;
        }catch{}
        if(sequence!==loadSequence.current)return;
        setCloseForm(form=>({...form,
          cashSales:String(ledgerSummary?.cashSales??form.cashSales??0),
          cardSales:String(ledgerSummary?.cardSales??form.cardSales??0),
          expenses:String(ledgerSummary?.expensesTotal??form.expenses??0),
          transferIn:String(ledgerSummary?.transferIn??form.transferIn??0),
          transferOut:String(ledgerSummary?.transferOut??form.transferOut??0),
          drawer:String(result.openSession.openingDrawer||0),
          custody:String(result.openSession.openingCustody||0),
          coins:String(result.openSession.openingCoins||0),
          safe:String(result.openSession.openingSafe||0)
        }));
      }
    }catch(err){if(sequence===loadSequence.current){setDaily(null);setError(err.message)}}finally{if(sequence===loadSequence.current)setLoading(false)}
  };
  useEffect(()=>{setDaily(null);setInvestigation(null);setBusy(false);investigationSequence.current++;load();return()=>{loadSequence.current++;investigationSequence.current++;}},[store.id,reportDate,period,rangeFrom,rangeTo,readOnly]);
  const visibleSessions=useMemo(()=>[...(daily?.sessions||[])].filter(row=>{const value=new Date(row.closedAt).toLocaleTimeString("el-GR",{timeZone:"Europe/Athens",hour:"2-digit",minute:"2-digit",hour12:false});return value>=fromTime&&value<=toTime}).sort((a,b)=>new Date(a.closedAt)-new Date(b.closedAt)),[daily,fromTime,toTime]);

  const openingOperational=useMemo(()=>number(openForm.drawer)+number(openForm.custody)+number(openForm.coins),[openForm]);
  const expectedOpening=number(data?.suggestedOpening?.operational);
  const openingVariance=openingOperational-expectedOpening;
  const closingOperational=useMemo(()=>number(closeForm.drawer)+number(closeForm.custody)+number(closeForm.coins),[closeForm]);
  const expectedOperational=useMemo(()=>{
    const opening=number(data?.openSession?.openingOperational);
    return opening+number(closeForm.cashSales)+number(closeForm.transferIn)-number(closeForm.expenses)-number(closeForm.transferOut);
  },[data,closeForm.cashSales,closeForm.transferIn,closeForm.expenses,closeForm.transferOut]);
  const variance=closingOperational-expectedOperational;
  const lastClosed=(data?.recent||[]).find(row=>row.status==="CLOSED");

  const updateOpen=(key,value)=>setOpenForm(form=>({...form,[key]:value}));
  const updateClose=(key,value)=>setCloseForm(form=>({...form,[key]:value}));
  const investigate=async sessionId=>{const sequence=++investigationSequence.current,storeId=store.id;setBusy(true);setError("");setInvestigation(null);const current=()=>sequence===investigationSequence.current&&investigationStore.current===storeId;try{const result=await api(`/api/cash/sessions/${sessionId}/investigation`);if(current()&&result?.session?.storeId===storeId&&result.session.id===sessionId)setInvestigation(result)}catch(err){if(current())setError(err.message)}finally{if(current())setBusy(false)}};
  const addReview=async decision=>{if(!investigation||investigation.status==="AWAITING_COUNT")return;let amount=0;if(decision==="EXPLANATION"){if(investigation.unexplainedVariance==null)return setError("Το υπόλοιπο είναι άγνωστο. Απαιτείται επανέλεγχος των εξηγήσεων.");const entered=window.prompt("Ποσό που εξηγείται (€):",Math.abs(number(investigation.unexplainedVariance)).toFixed(2));if(entered===null)return;amount=number(String(entered).replace(",","."));if(amount<=0)return setError("Γράψε θετικό ποσό εξήγησης.")}const note=String(window.prompt(decision==="CONFIRMED_SHORTAGE"?"Υποχρεωτική αιτιολογία οριστικοποίησης ελλείμματος:":"Υποχρεωτικό σχόλιο ελέγχου:","")||"").trim();if(note.length<5)return setError("Το σχόλιο πρέπει να έχει τουλάχιστον 5 χαρακτήρες.");setBusy(true);setError("");try{await api(`/api/cash/sessions/${investigation.session.id}/reviews`,{method:"POST",body:JSON.stringify({decision,amount,note})});await investigate(investigation.session.id)}catch(err){setError(err.message)}finally{setBusy(false)}};

  const openShift=async event=>{
    event.preventDefault();setBusy(true);setError("");setMessage("");setEftposReview(null);
    try{
      await api(`/api/cash/stores/${store.id}/sessions/open`,{method:"POST",body:JSON.stringify({
        shiftLabel:openForm.shiftLabel,drawer:number(openForm.drawer),custody:number(openForm.custody),
        coins:number(openForm.coins),safe:number(openForm.safe),note:openForm.note
      })});
      setMessage("Η βάρδια άνοιξε και καταγράφηκε ονομαστικά.");await load();
    }catch(err){setError(err.message)}finally{setBusy(false)}
  };

  const closeShift=async event=>{
    event.preventDefault();setBusy(true);setError("");setMessage("");
    const context={storeId:store.id,sessionId:data?.openSession?.id},current=()=>closeContext.current?.storeId===context.storeId&&closeContext.current?.sessionId===context.sessionId;
    try{
      const fresh=await api(`/api/cash/stores/${encodeURIComponent(context.storeId)}/overview`);
      if(!current()||fresh?.store?.id!==context.storeId||fresh?.openSession?.id!==context.sessionId)return;
      if(fresh.pendingInvoices?.count>0){
        setError("Η βάρδια δεν μπορεί να κλείσει μέχρι να συνδεθούν τα εκκρεμή παραστατικά με τις πληρωμές τους.");
        return;
      }
      const result=await api(`/api/cash/sessions/${data.openSession.id}/close`,{method:"POST",body:JSON.stringify({
        cashSales:number(closeForm.cashSales),cardSales:number(closeForm.cardSales),eftposTotal:number(closeForm.eftposTotal),expenses:number(closeForm.expenses),
        drawer:number(closeForm.drawer),custody:number(closeForm.custody),coins:number(closeForm.coins),
        safe:number(closeForm.safe),note:closeForm.note
      })});
      if(!current())return;
      setMessage(`Η βάρδια έκλεισε. Διαφορά: ${money(result.variance)}. Έναρξη επόμενης: ${money(result.nextOpeningTotal)}.`);
      if(result.emailNotification?.status==="SENT")setMessage(`Η βάρδια έκλεισε και η αναφορά στάλθηκε με email. Διαφορά: ${money(result.variance)}. Έναρξη επόμενης: ${money(result.nextOpeningTotal)}.`);
      if(result.emailNotification?.status==="FAILED")setError("Η βάρδια έκλεισε κανονικά, αλλά το email αναφοράς δεν στάλθηκε. Ενημέρωσε τον διαχειριστή.");
      setEftposReview(result);
      setCloseForm({cashSales:"0",cardSales:"0",eftposTotal:"0",expenses:"0",transferIn:"0",transferOut:"0",...initialAmounts,note:""});await load();
    }catch(err){setError(err.message)}finally{setBusy(false)}
  };

  const changeReadPeriod=(nextPeriod,nextDate=reportDate)=>{
    setPeriod(nextPeriod);setReportDate(nextDate);
    if(nextPeriod==="CUSTOM")return;
    try{const range=cashReportPeriod({period:nextPeriod,date:nextDate});onFrom(range.from);onTo(range.to)}catch{onFrom("");onTo("")}
  };
  return <article className="cloud-panel cash-module">
    {!readOnly&&<StorePendingInvoicePanel key={store.id} api={api} store={store} allowCreate={false}/>}
    <div className="cloud-panel-head cash-heading">
      <div><h3><WalletCards/>Αυτόματος Έλεγχος Ταμείων</h3><p>Αυτόματη διασταύρωση βαρδιών, POS–EFTPOS, εξόδων και παραστατικών. Η έναρξη βάρδιας γίνεται μόνο από το POS / Store Mode.</p></div>
      {!readOnly&&<button className="cash-refresh" type="button" onClick={load} disabled={loading||busy}><RefreshCw/>Ανανέωση</button>}
    </div>
    {(!readOnly||store.profile==="MANAGER"||store.capabilities?.includes("cash.photos"))&&<CashPosPaperReport key={`cash-photos-${store.id}`} api={api} storeId={store.id} staff={readOnly}/>}
    {readOnly?<>
      <section className="cash-shift-search" aria-label="Περίοδος αναφοράς ταμείων"><CashReportPeriodFields period={period} date={reportDate} from={from} to={to} onPeriod={value=>changeReadPeriod(value)} onDate={value=>changeReadPeriod(period,value)} onFrom={onFrom} onTo={onTo}/></section>
      <CashReconciliationPanel key={store.id} api={api} storeId={store.id} from={from} to={to} readOnly delegatedReview={canReview}/>
    </>:<>
    {error&&<div className="cloud-alert cloud-error">{error}</div>}
    {message&&<div className="cloud-alert cloud-success">{message}</div>}
    {eftposReview&&Math.abs(number(eftposReview.cardVariance))>0.009&&<div className="cloud-alert cloud-error cash-eftpos-review">
      <b>Έλεγχος POS–EFTPOS: διαφορά {money(eftposReview.cardVariance)}</b>
      <span>POS {money(eftposReview.cardSales)} · EFTPOS {money(eftposReview.eftposTotal)}. Δεν έγινε αυτόματη ακύρωση ή αλλαγή συναλλαγής.</span>
      {(eftposReview.duplicateReview||[]).length>0?<><strong>Πιθανές διαδοχικές ίδιες συναλλαγές:</strong>{eftposReview.duplicateReview.map(match=><span key={`${match.firstSaleId}-${match.secondSaleId}`}>{when(match.firstAt)} → {when(match.secondAt)} · {money(match.total)} · {match.products.join(", ")}</span>)}</>:<span>Δεν βρέθηκαν δύο ίδιες συναλλαγές η μία αμέσως μετά την άλλη μέσα στη βάρδια.</span>}
    </div>}
    {loading?<div className="cloud-loading">Φόρτωση ελέγχου ταμείου…</div>:<>
      <section className="cash-shift-search" aria-label="Αναζήτηση βαρδιών"><CashReportPeriodFields period={period} date={reportDate} from={rangeFrom} to={rangeTo} onPeriod={value=>{if(value==="CUSTOM"){setRangeFrom(reportDate);setRangeTo(reportDate)}setPeriod(value)}} onDate={setReportDate} onFrom={setRangeFrom} onTo={setRangeTo}/><label>Από ώρα<input type="time" value={fromTime} onChange={e=>setFromTime(e.target.value)}/></label><label>Έως ώρα<input type="time" value={toTime} onChange={e=>setToTime(e.target.value)}/></label><strong>{visibleSessions.length} βάρδιες</strong></section>
      <p>Προσωρινή σύνοψη καταγεγραμμένων βαρδιών — ο ολοκληρωμένος έλεγχος κινήσεων και συνέχειας παραμένει εκκρεμής.</p><div className="cash-shift-sequence">{visibleSessions.length?visibleSessions.map((row,index)=>{const awaitingCount=row.closeReconciliationStatus==="AWAITING_COUNT",variance=number(row.effectiveVariance??row.variance),cardVariance=number(row.cardVariance),needsReview=awaitingCount||Math.abs(variance)>.009||Math.abs(cardVariance)>.009;return <section className={`cash-shift-check ${needsReview?"needs-review":"agreement"}`} key={row.id}><header><span>ΒΑΡΔΙΑ {index+1}</span><strong>{row.shiftLabel||"Βάρδια"} · {row.terminalPos||"MAIN"}</strong><small>{when(row.openedAt)} → {when(row.closedAt)}</small></header><div><span>Χειριστής</span><b>{row.closedByName||row.openedByName||"—"}</b></div><div><span>Μετρητά</span><b>{money(row.cashSales)}</b></div><div><span>Κάρτες / EFTPOS</span><b>{money(row.cardSales)} / {awaitingCount?"—":money(row.eftposTotal)}</b></div><div><span>Διαφορά</span><b className={Math.abs(variance)>.009?"cash-negative":"cash-positive"}>{awaitingCount?"—":money(variance)}</b></div><div><span>Κατάσταση</span><b>{awaitingCount?"ΕΚΚΡΕΜΕΙ ΚΑΤΑΜΕΤΡΗΣΗ":needsReview?"ΧΡΕΙΑΖΕΤΑΙ ΕΛΕΓΧΟΣ":"ΣΥΜΦΩΝΙΑ"}</b></div><button type="button" className="cash-investigate" disabled={busy} onClick={()=>investigate(row.id)}>Ανάλυση παράδοσης και χειρόγραφων</button></section>}):<div className="cloud-empty">Δεν βρέθηκαν κλεισμένες βάρδιες στην ημερομηνία και ώρα που επέλεξες.</div>}</div>
      <section className={`cash-daily-summary ${(data?.offlineSync?.counts?.pending||data?.offlineSync?.counts?.failed)?"needs-review":"agreement"}`} data-offline-sync-evidence="true">
        <div><span>OFFLINE ΣΥΓΧΡΟΝΙΣΜΟΣ</span><strong>{(data?.offlineSync?.counts?.pending||data?.offlineSync?.counts?.failed)?"ΧΡΕΙΑΖΕΤΑΙ ΕΛΕΓΧΟΣ":"ΣΥΜΦΩΝΙΑ"}</strong><small>Αμετάβλητο audit ανά transaction ID</small></div>
        <div><span>Αναμονή</span><strong>{data?.offlineSync?.counts?.pending||0}</strong></div>
        <div><span>Αποτυχίες</span><strong className={data?.offlineSync?.counts?.failed?"cash-negative":"cash-positive"}>{data?.offlineSync?.counts?.failed||0}</strong></div>
        <div><span>Συγχρονίστηκαν</span><strong className="cash-positive">{data?.offlineSync?.counts?.synced||0}</strong></div>
        <div><span>Idempotent replay</span><strong>{data?.offlineSync?.counts?.replays||0}</strong></div>
      </section>
      {(data?.offlineSync?.rows||[]).length>0&&<div className="cash-history"><h4>Offline συναλλαγές</h4><div className="cash-history-list">{data.offlineSync.rows.slice(0,10).map(row=><div className="cash-history-row" key={row.clientTransactionId}><div><b>{offlineSaleLabel(row)} · {String(row.clientTransactionId).slice(0,8)}</b><small>{when(row.firstReportedAt||row.lastReportedAt)} · προσπάθειες {row.attempts}{row.idempotentReplay?" · DUPLICATE/REPLAY":""}</small></div><span className={`status-pill ${row.status==="SYNCED"?"active":"revoked"}`}>{offlineSaleLabel(row)}</span><div><span>Sale</span><b>{row.saleId||"—"}</b></div><div><span>Σφάλμα</span><b>{row.lastErrorCode||"—"}</b></div></div>)}</div></div>}
      {investigation?.session?.storeId===store.id&&<section className="cash-investigation" aria-label="Στοιχεία παράδοσης και χειρόγραφων"><header><h4>{investigation.session.openedByName||"Βάρδια"} · {when(investigation.session.openedAt)}</h4><button type="button" onClick={()=>{investigationSequence.current++;setInvestigation(null);setBusy(false)}}>Κλείσιμο</button></header>{investigation.status==="AWAITING_COUNT"&&<p>Εκκρεμεί η πραγματική καταμέτρηση της βάρδιας.</p>}<p>Αρχική διαφορά μετρητών: {money(investigation.initialVariance)}. Διαφορά POS–EFTPOS: {money(investigation.cardVariance)}.</p>{investigation.reviewEvidence?cashChatEvidenceLines(investigation.reviewEvidence).map((line,index)=><p key={index}>{line}</p>):<p>Δεν υπάρχουν διαθέσιμα πρόσθετα στοιχεία για τον συγκεκριμένο ρόλο.</p>}</section>}
      <CashReceiptNumbering numbering={daily?.receiptNumbering}/>
      <RegisterReturnsPanel key={`returns-${store.id}`} api={api} storeId={store.id} from={daily?.from||daily?.date||reportDate} to={daily?.to||daily?.date||reportDate}/>
      {period==="DAY"&&<CashFinalResultPanel api={api} storeId={store.id} date={reportDate}/>}
      <CashPaperReadingPanel api={api} storeId={store.id}/>
      <CashReconciliationPanel api={api} storeId={store.id} from={daily?.from||daily?.date||reportDate} to={daily?.to||daily?.date||reportDate}/>
      <div className="cloud-alert"><b>Οι βάρδιες ανοίγουν και κλείνουν αποκλειστικά από το POS / Store Mode.</b><br/>Το BackOffice εμφανίζει μόνο τον αυτόματο έλεγχο, τη συμφωνία και τις αποκλίσεις.</div>
    </>}</>}
  </article>;
}
