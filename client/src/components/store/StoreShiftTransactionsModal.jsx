import React,{useEffect,useMemo,useRef,useState} from "react";
import {ArrowLeft,CreditCard,RefreshCw,RotateCcw,ShoppingCart,Trash2,WalletCards,X} from "lucide-react";
import PosSaleHistoryControls from "./PosSaleHistoryControls.jsx";
import PaymentAmountCorrectionAction from "./PaymentAmountCorrectionAction.jsx";
import MyShiftEntriesPanel from "./MyShiftEntriesPanel.jsx";
import "./store-shift-menu.css";
import "./pos-shift-transactions-readable.css";
const money=value=>Number(value||0).toLocaleString("el-GR",{style:"currency",currency:"EUR"});
const when=value=>value?new Date(value).toLocaleString("el-GR",{...({day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}),timeZone:"Europe/Athens",hour12:false}):"—";
const paymentLabel=method=>method==="CASH"?"ΜΕΤΡΗΤΑ":method==="CARD"?"ΚΑΡΤΑ":method==="IRIS"?"IRIS":String(method||"ΠΛΗΡΩΜΗ");
const isVoid=row=>/^POS\s+ΑΚΥΡΩΣΗ\b/i.test(String(row?.description||""));
export default function StoreShiftTransactionsModal({api,store,operator,allowAll=false,onClose,onChanged}){
 const [overview,setOverview]=useState(null),[sales,setSales]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const [eftposAttempts,setEftposAttempts]=useState([]);
 const loadVersion=useRef(0);
 const [history,setHistory]=useState({query:"",sort:"newest",page:1,hasMore:false});
 const [paymentsVersion,setPaymentsVersion]=useState(0);
 const paymentChanged=()=>{setPaymentsVersion(v=>v+1);load();onChanged?.()};
 const [overviewLoading,setOverviewLoading]=useState(true),[salesError,setSalesError]=useState("");
 const read=async(path,label)=>{let timer;try{return await Promise.race([api(path),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(`Η φόρτωση ${label} καθυστέρησε. Πάτησε Ανανέωση.`)),15000)})])}finally{clearTimeout(timer)}};
 const load=async({query=history.query,sort=history.sort,page=history.page,sessionId=overview?.openSession?.id||""}={})=>{const version=++loadVersion.current;setHistory({query,sort,page,hasMore:false});setLoading(true);setOverviewLoading(true);setError("");setSalesError("");
  await Promise.all([
   (async()=>{try{const o=await read(`/api/transactions/stores/${store.id}/overview`,"της βάρδιας");if(version!==loadVersion.current)return;if(o.store?.id!==store.id)throw new Error("Η απάντηση δεν αντιστοιχεί στο κατάστημα.");setOverview(o)}catch(e){if(version===loadVersion.current){setOverview(null);setError(e.message)}}finally{if(version===loadVersion.current)setOverviewLoading(false)}})(),
   (async()=>{try{const params=new URLSearchParams({view:"SHIFT",includeEftpos:"1",history:"1",page:String(page),sort,q:query,...(sessionId?{sessionId}:{})});const s=await read(`/api/store-pos/stores/${store.id}/sales/recent?${params}`,"των πωλήσεων");if(version!==loadVersion.current)return;if(s.store?.id!==store.id)throw new Error("Η απάντηση δεν αντιστοιχεί στο κατάστημα.");setSales(s.rows||[]);setEftposAttempts(s.eftposAttempts||[]);setHistory({query,sort,page,hasMore:Boolean(s.pageInfo?.hasMore)})}catch(e){if(version===loadVersion.current){setSales([]);setSalesError(e.message)}}})()
  ]);if(version===loadVersion.current)setLoading(false)
 };
 useEffect(()=>{setOverview(null);setSales([]);setEftposAttempts([]);load({query:"",sort:"newest",page:1,sessionId:""});return()=>{loadVersion.current++}},[store.id,allowAll,operator?.id]);
 const rows=useMemo(()=>{const open=overview?.openSession;if(!open)return[];const sessionId=String(open.id||"").trim();if(!sessionId)return[];const allowed=row=>allowAll||(row.operatorEmployeeId?row.operatorEmployeeId===operator?.employeeId:row.actorId===operator?.id);const saleRows=sales.filter(s=>String(s.sessionId||"").trim()===sessionId).filter(allowed).map(s=>({id:`sale-${s.id}`,at:s.occurredAt||s.createdAt,kind:s.source==="WASTE"?"WASTE":s.source==="POS_REVERSAL"?(s.reversalKind==="CANCEL"?"VOID":"RETURN"):Number(s.total)<0?"RETURN":s.source==="EXCHANGE"?"EXCHANGE":"SALE",actor:s.actorName||"POS",receiptNumber:s.receiptNumber,amount:Number(s.total||0),lines:s.lines||[],payments:s.payments||[],reversed:Boolean(s.reversalState),reversalReason:s.reversalReason||"",pendingRbs:s.transactionMode==="INTERNAL_RETURN_PENDING_RBS",originalSaleId:s.originalSaleId||null}));const voidSaleIds=new Set(saleRows.filter(row=>row.kind==="VOID").map(row=>row.id.slice(5)));const transferRows=(overview?.shiftTransfers||[]).filter(row=>String(row.sessionId||"").trim()===sessionId&&/^shift-cash-transfer-[a-f0-9]{64}-(out|in)$/.test(row.id));const transferIds=new Set(transferRows.map(row=>row.id));const ledgerRows=[...(overview?.recent||[]).filter(row=>!transferIds.has(row.id)),...transferRows].filter(row=>String(row.sessionId||"").trim()===sessionId).filter(row=>transferIds.has(row.id)||allowed(row)).filter(row=>isVoid(row)||!["SALE_CASH","SALE_CARD","SALE_IRIS"].includes(row.type)).filter(row=>!isVoid(row)||![...voidSaleIds].some(id=>String(row.description||"").includes(id))).map(row=>({id:`ledger-${row.id}`,at:row.occurredAt||row.createdAt,kind:isVoid(row)?"VOID":row.type==="SUPPLIER_PAYMENT"?"SUPPLIER":row.type==="OTHER_EXPENSE"?"EXPENSE":["TRANSFER_AMOUNT","TRANSFER_OUT"].includes(row.type)?"TRANSFER":row.type==="PERCENTAGES"?"PERCENTAGES":"OTHER",type:row.type,actor:row.actorName||"POS",amount:Number(row.amount||0),description:[row.description||row.supplierName||"",row.counterpartTerminalPos?`${row.counterpartTerminalPos} · ${row.counterpartShiftLabel||"Βάρδια"}`:""].filter(Boolean).join(" · "),supplierName:row.supplierName||"",lines:[],payments:[],reversed:Boolean(row.reversedAt),reversalReason:row.reversalReason||"",subtractFromShift:Boolean(row.subtractFromShift),canCorrectAmount:row.canCorrectAmount}));return [...saleRows,...(history.query?[]:ledgerRows)].sort((a,b)=>history.sort==="oldest"?new Date(a.at)-new Date(b.at):new Date(b.at)-new Date(a.at))},[overview,sales,allowAll,operator?.id,operator?.employeeId,history.query,history.sort]);
 const shiftEftposAttempts=eftposAttempts.filter(attempt=>overview?.openSession
  &&attempt.terminalPos===overview.openSession.terminalPos
  &&new Date(attempt.createdAt)>=new Date(overview.openSession.openedAt));
 const printNonFiscalCopy=async row=>{
  if(row.kind!=="SALE"||!row.id.startsWith("sale-"))return;
  const popup=window.open("","_blank","width=480,height=700");
  if(!popup){setError("Ο browser μπλόκαρε το παράθυρο εκτύπωσης.");return}
  try{
   await api(`/api/store-pos/stores/${store.id}/audit`,{method:"POST",body:JSON.stringify({actionType:"NON_FISCAL_COPY_PRINT_REQUEST",saleId:row.id.slice(5),details:{sessionId:overview?.openSession?.id,terminalPos:overview?.openSession?.terminalPos||null}})});
   const doc=popup.document;doc.title="Αντίγραφο NON_FISCAL πώλησης";doc.body.style.cssText="font:16px Arial,sans-serif;max-width:380px;margin:28px auto;line-height:1.5";
   const add=(tag,value)=>{const el=doc.createElement(tag);el.textContent=value;doc.body.appendChild(el);return el};
   add("h2","ΑΝΤΙΓΡΑΦΟ · NON_FISCAL");add("p",store.name);add("p",`${when(row.at)} · ${overview?.openSession?.terminalPos||"POS"} · ${row.actor}`);add("p",`Πώληση ${row.id.slice(5)}`);
   row.lines.forEach(line=>add("p",`${Math.abs(Number(line.quantity||0))} × ${line.description||"Προϊόν"} — ${money(line.lineTotal)}`));
   add("hr","");add("h3",`Σύνολο ${money(row.amount)}`);
   row.payments.forEach(payment=>add("p",`${paymentLabel(payment.method)} ${money(payment.amount)}`));
   add("p","Αντίγραφο εικονικής LAB καταχώρισης. Δεν αποτελεί φορολογική απόδειξη.");
   popup.focus();popup.print();
  }catch(err){popup.close();setError(err.message||"Δεν καταγράφηκε η επανεκτύπωση στο Audit.")}
 };
 const icon=row=>row.kind==="RETURN"||row.kind==="VOID"||row.kind==="PERCENTAGES"?<RotateCcw/>:row.kind==="WASTE"||row.kind==="SUPPLIER"||row.kind==="EXPENSE"?<Trash2/>:row.kind==="SALE"||row.kind==="EXCHANGE"?<ShoppingCart/>:row.kind==="TRANSFER"?<WalletCards/>:<CreditCard/>;
 const defaultSaleLabel=row=>row.kind==="WASTE"?"Κλείσιμο χωρίς εκτύπωση":"Πώληση";
 const label=row=>row.pendingRbs?"Εσωτερική επιστροφή · Εκκρεμεί φορολογική επιστροφή RBS":row.id.startsWith("ledger-shift-cash-transfer-")?(row.type==="TRANSFER_OUT"?"Μετρητά προς άλλη βάρδια":"Παραλαβή μετρητών από άλλη βάρδια"):row.type==="TRANSFER_OUT"?"Μετρητά προς Ιδιοκτήτη":({RETURN:"Επιστροφή",VOID:"ΑΚΥΡΩΣΗ / VOID",EXCHANGE:"Αλλαγή είδους",SUPPLIER:"Πληρωμή προμηθευτή",EXPENSE:"Πληρωμή προς τρίτους",TRANSFER:"Μεταφορά ποσού",PERCENTAGES:"Ποσοστά",OTHER:"Κίνηση βάρδιας"}[row.kind]||defaultSaleLabel(row));
 return <div className="shift-overlay pos-shift-transactions-overlay"><section className="shift-timeline-modal pos-shift-transactions-readable" role="dialog" aria-modal="true" aria-labelledby="pos-shift-transactions-title"><header><div><small>MYWORKSTATION · ΕΝΕΡΓΗ ΒΑΡΔΙΑ</small><h2 id="pos-shift-transactions-title">Συναλλαγές βάρδιας</h2><p>{overview?.openSession?.shiftLabel||store.name}</p></div><button type="button" aria-label="Κλείσιμο συναλλαγών βάρδιας" onClick={onClose}><X/></button></header><div className="shift-timeline-tools"><button onClick={onClose}><ArrowLeft/>Επιστροφή στο POS</button><span>{overviewLoading?"Έλεγχος ενεργής βάρδιας…":!overview&&error?"Δεν ολοκληρώθηκε ο έλεγχος βάρδιας":overview?.openSession?`${when(overview.openSession.openedAt)} · ${allowAll?"Όλες οι κινήσεις":"Οι δικές μου κινήσεις"}`:"Δεν υπάρχει ανοιχτή βάρδια"}</span><button onClick={()=>load({page:1,sessionId:""})} disabled={loading}><RefreshCw/>Ανανέωση</button></div>{error&&<div className="shift-timeline-error">{error}</div>}{salesError&&<div className="shift-timeline-error">{salesError}</div>}{overview?.openSession&&<PosSaleHistoryControls {...history} busy={loading} onSearch={(query,sort)=>load({query,sort,page:1})} onPage={page=>load({page})}/>}<div className="shift-timeline-list">
 {!loading&&!salesError&&!history.query&&shiftEftposAttempts.length>0&&<section aria-label="Απορριφθείσες και μη επιβεβαιωμένες EFTPOS">
  <h3>Απορριφθείσες και μη επιβεβαιωμένες EFTPOS</h3>
  {shiftEftposAttempts.map(attempt=><article key={attempt.id}>
   <div className="shift-timeline-icon"><CreditCard/></div>
   <div className="shift-timeline-content">
    <div className="shift-timeline-title">
     <b>{attempt.operatorOutcome==="NO"?"Απορρίφθηκε · ΟΧΙ":"Μη επιβεβαιωμένη · ΑΒΕΒΑΙΟ"}</b>
     <strong>{money(attempt.amount)}</strong>
    </div>
    <small>{when(attempt.createdAt)} · {attempt.actorName||"Άγνωστος χειριστής"} · {attempt.terminalPos}</small>
   </div>
  </article>)}
 </section>}
 {loading?<div className="shift-timeline-empty">Φόρτωση συναλλαγών…</div>:(!overview&&error)||salesError?<div className="shift-timeline-empty">Η λίστα δεν φορτώθηκε πλήρως. Πάτησε Ανανέωση.</div>:rows.length===0?<div className="shift-timeline-empty">{history.query?"Δεν βρέθηκαν πωλήσεις για την αναζήτηση.":"Δεν υπάρχουν συναλλαγές σε αυτή τη σελίδα της ενεργής βάρδιας."}</div>:rows.map(row=><article key={row.id} className={`${row.kind==="RETURN"||row.kind==="VOID"?"return":""} ${row.reversed?"reversed":""}`}><div className="shift-timeline-icon">{icon(row)}</div><div className="shift-timeline-content"><div className="shift-timeline-title"><b>{label(row)}</b><strong>{money(row.amount)}</strong></div><small>{when(row.at)} · {row.actor}{row.receiptNumber?` · Απόδειξη ${row.receiptNumber}`:""}{row.kind==="WASTE"?" · Χωρίς απόδειξη":""}{row.reversed?" · ΑΝΤΙΛΟΓΙΣΜΕΝΗ":""}</small>{row.lines.length>0&&<div className="shift-timeline-products">{row.lines.map((line,index)=><div key={line.id||index}><span><b>{Math.abs(Number(line.quantity||0))}×</b> {line.description||"Προϊόν"}</span><span>{money(line.lineTotal)}</span></div>)}</div>}{row.pendingRbs&&<small>Αρχική απόδειξη: {row.originalSaleId}</small>}{row.description&&<div className="shift-timeline-products"><div><span>{row.description}</span>{row.supplierName&&row.supplierName!==row.description?<span>{row.supplierName}</span>:null}</div></div>}{row.payments.length>0&&<div className="shift-timeline-payments"><WalletCards/>{row.payments.map(p=>`${paymentLabel(p.method)} ${money(p.amount)}`).join(" + ")}</div>}{["SUPPLIER_PAYMENT","OTHER_EXPENSE"].includes(row.type)&&<div className="shift-timeline-payments"><WalletCards/>{row.subtractFromShift?"Αφαιρέθηκε από τη βάρδια":"Εξωτερική πληρωμή"}</div>}{row.reversed&&row.reversalReason&&<small>Αιτία αντιλογισμού: {row.reversalReason}</small>}{row.canCorrectAmount&&<PaymentAmountCorrectionAction api={api} storeId={store.id} transactionId={row.id.slice(7)} onChanged={paymentChanged}/>}{row.kind==="SALE"&&<button type="button" onClick={()=>printNonFiscalCopy(row)}>Εκτύπωση αντιγράφου NON_FISCAL</button>}</div></article>)}</div><MyShiftEntriesPanel api={api} store={store} operator={operator} refreshKey={paymentsVersion} onChanged={paymentChanged}/></section></div>
}

