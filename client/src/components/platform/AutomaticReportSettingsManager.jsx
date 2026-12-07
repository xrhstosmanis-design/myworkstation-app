import React,{useEffect,useId,useRef,useState} from "react";
import "./automatic-report-settings.css";
import AutomaticReportDispatchManager from './AutomaticReportDispatchManager.jsx';

const deliveryScheduleLabels=[
  ["cashDaily","Ημερήσια ταμεία"],
  ["cashWeekly","Εβδομαδιαία ταμεία"],
  ["cashMonthly","Μηνιαία ταμεία"],
  ["supplierMonthly","Μηνιαία σύγκριση προμηθευτών"],
  ["promotionResult","Αποτελέσματα προσφορών"],
  ["inventoryResult","Αποτελέσματα απογραφής"],
  ["monthlyInventorySummary","Μηνιαία σύνοψη απογραφής"],
  ["invoiceStockExclusion","Γραμμές τιμολογίων εκτός αποθήκης"]
];
const dateTime=value=>new Date(value).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false});
const money=v=>Number(v).toLocaleString("el-GR",{style:"currency",currency:"EUR"});
const modeNames={FULL:"Πλήρης έλεγχος",DIFFERENCE_ONLY:"Μόνο διαφορά",POS_EFTPOS_ONLY:"Μόνο POS / EFTPOS"};
const holdNames={TERMINALS_NOT_CONFIGURED:"Δεν έχουν δηλωθεί ταμεία.",THIRD_SHIFT_NOT_CONFIGURED:"Δεν έχει δηλωθεί τρίτη βάρδια.",BUSINESS_DAY_NOT_FINISHED:"Δεν έχει ολοκληρωθεί η επιχειρησιακή ημέρα.",SOURCE_SCOPE_OR_ID_INVALID:"Υπάρχει ασαφής, επικαλυπτόμενη ή προηγούμενη ανολοκλήρωτη βάρδια.",UNCONFIGURED_TERMINAL:"Βρέθηκε ταμείο που δεν περιλαμβάνεται στη ρύθμιση.",SHIFT_NOT_CLOSED:"Η βάρδια δεν έχει έγκυρο κλείσιμο.",SHIFT_VARIANCE_UNKNOWN:"Δεν έχει καταγραφεί έγκυρη διαφορά βάρδιας.",MISSING_SHIFTS:"Λείπουν αναμενόμενες βάρδιες.",SHIFT_SLOT_MISSING:"Λείπει αναμενόμενη πρωινή ή απογευματινή βάρδια.",THIRD_SHIFT_MISSING:"Λείπει η τρίτη βάρδια.",THIRD_SHIFT_OPEN:"Η τρίτη βάρδια παραμένει ανοιχτή.",SOURCE_LIMIT_EXCEEDED:"Τα δεδομένα υπερβαίνουν το όριο ανάγνωσης· δεν εμφανίζονται μερικά σύνολα.",CASH_RULE_NOT_CONFIGURED:"Δεν έχει επιβεβαιωθεί ο κανόνας ταμείου.",CASH_MODE_UNSUPPORTED:"Η αναφορά διαφοράς μετρητών δεν υποστηρίζεται στη λειτουργία μόνο POS / EFTPOS.",DELIVERY_PATTERN_NOT_CONFIGURED:"Δεν έχει προσδιοριστεί η αλυσίδα delivery.",CASH_RULE_CHANGED:"Ο κανόνας ταμείου άλλαξε. Ανανέωσε και επιβεβαίωσε ξανά τις ρυθμίσεις.",REPORT_SETTINGS_CHANGED:"Οι ρυθμίσεις άλλαξαν. Πάτησε Ανανέωση."};

export default function AutomaticReportSettingsManager({company,store,request,onClose}){
  const id=useId(),sequence=useRef(0);
  const [data,setData]=useState(null),[draft,setDraft]=useState(null),[day,setDay]=useState("");
  const [frequency,setFrequency]=useState("DAILY");
  const [busy,setBusy]=useState("load"),[error,setError]=useState(""),[message,setMessage]=useState(""),[confirmed,setConfirmed]=useState(false),[dirty,setDirty]=useState(false),[report,setReport]=useState(null);
  const path=`/api/platform/companies/${encodeURIComponent(company.id)}/stores/${encodeURIComponent(store.id)}/report-settings`;
  const load=async()=>{
    const token=++sequence.current;setBusy("load");setError("");setMessage("");setReport(null);setData(null);setDraft(null);setConfirmed(false);setDirty(false);
    try{
      const result=await request(path);
      if(token!==sequence.current)return;
      setData(result);setDraft(result.settings?.configuration||{dayStartHour:7,secondShiftStartHour:15,thirdShiftStartHour:23,terminals:[],cashRule:result.cashRule});setDay(result.suggestedDay);
    }catch(e){if(token===sequence.current)setError(e.message)}finally{if(token===sequence.current)setBusy("")}
  };
  useEffect(()=>{load();return()=>{sequence.current++}},[path,request]);
  const change=next=>{setDraft(next);setDirty(true);setReport(null);setMessage("")};
  const changeSchedule=(key,schedule)=>{
    const next={...draft,deliverySchedules:{...draft.deliverySchedules,[key]:schedule}};
    if(key==="cashDaily")delete next.dailySendTime;
    change(next);
  };
  const save=async event=>{
    event.preventDefault();if(!confirmed||!data||!draft||busy)return;
    const token=++sequence.current;setBusy("save");setError("");setMessage("");setReport(null);
    try{
      const result=await request(path,{method:"PUT",body:JSON.stringify({expectedVersion:data.settings?.version||0,configuration:{...draft,thirdShiftStartHour:draft.thirdShiftStartHour===""?null:draft.thirdShiftStartHour,cashRule:data.cashRule}})});
      if(token!==sequence.current)return;
      setData({...data,settings:result.settings});setDraft(result.settings.configuration);setDirty(false);setConfirmed(false);setMessage("Οι ρυθμίσεις αποθηκεύτηκαν. Δεν στάλθηκε email.");
    }catch(e){if(token===sequence.current)setError(e.message)}finally{if(token===sequence.current)setBusy("")}
  };
  const preview=async()=>{
    if(busy||dirty||!data?.settings||!day)return;
    const token=++sequence.current;setBusy("preview");setError("");setReport(null);
    try{const result=await request(path+"/preview",{method:"POST",body:JSON.stringify({day,expectedVersion:data.settings.version,...(frequency!=="DAILY"?{frequency}:{})})});if(token===sequence.current)setReport(result)}
    catch(e){if(token===sequence.current)setError(e.message)}finally{if(token===sequence.current)setBusy("")}
  };
  return <div className="platform-modal automatic-report-settings-modal"><section role="dialog" aria-modal="true" aria-labelledby={id} className="platform-report-settings">
    <button type="button" className="modal-close" aria-label="Κλείσιμο ρυθμίσεων αναφορών" onClick={onClose}>×</button>
    <h2 id={id}>Ρυθμίσεις αναφορών ταμείων</h2><p>{company.name} · <strong>{store.name}</strong></p>
    <p className="report-settings-note">Εδώ αποθηκεύονται οι βάρδιες και ελέγχεται η προεπισκόπηση. Η κατάσταση αποστολής εμφανίζεται στην ενότητα «Αυτόματες αποστολές». Ο προγραμματισμός εφαρμόζεται σε καταστήματα με ενεργή εξουσιοδότηση στις «Αυτόματες αποστολές».</p>
    <button type="button" className="secondary" disabled={Boolean(busy)} onClick={load}>Ανανέωση ρυθμίσεων</button>
    {busy==="load"&&<p role="status">Φόρτωση ρυθμίσεων…</p>}{error&&<p role="alert" className="store-pos-alert error">{error}</p>}{message&&<p role="status">{message}</p>}
    {draft&&data&&<><form onSubmit={save}><fieldset disabled={Boolean(busy)}><legend>Επιχειρησιακή ημέρα και βάρδιες · ώρα Ελλάδας</legend>
      <div className="report-settings-hours">{[["dayStartHour","Αλλαγή ημέρας / έναρξη 1ης",5,12],["secondShiftStartHour","Έναρξη 2ης βάρδιας",6,22],["thirdShiftStartHour","Έναρξη 3ης βάρδιας",7,23]].map(([key,label,min,max])=><label key={key}>{label}<input aria-label={label} type="number" required={key!=="thirdShiftStartHour"||draft.terminals.some(t=>t.requiredSlots.includes(3))} min={min} max={max} step="1" value={draft[key]??""} onChange={e=>change({...draft,[key]:e.target.value===""?"":Number(e.target.value)})}/></label>)}</div>
      <p>Ώρες έναρξης, όχι κλεισίματος. Για δύο βάρδιες επίλεξε μόνο 1η και 2η στο ταμείο· η ώρα τρίτης μπορεί να μείνει κενή. Η τελευταία βάρδια μπορεί να κλείνει μετά τα μεσάνυχτα και ανήκει στην επιχειρησιακή ημέρα που άνοιξε. Οι βάρδιες αντιστοιχίζονται από την πραγματική ώρα ανοίγματος στα δηλωμένα όρια· πρώιμα ή έκτακτα ανοίγματα χρειάζονται έλεγχο.</p>
      <fieldset><legend>Προγραμματισμός αυτόματων αποστολών</legend>
        <p>Η ώρα είναι το νωρίτερο σημείο αποστολής, σε ώρα Ελλάδας. Οι έτοιμες αναφορές αποστέλλονται στα email που έχεις αποθηκεύσει στις «Αυτόματες αποστολές».</p>
        <label><input type="checkbox" checked={draft.deliverySchedules?.priceCheckerDaily?.enabled===true}
          onChange={event=>changeSchedule("priceCheckerDaily",{enabled:event.target.checked})}/>
          Ημερήσιο email Price Checker (από τις 08:00) στους δηλωμένους παραλήπτες ημερήσιων αναφορών του καταστήματος
        </label>
        {deliveryScheduleLabels.map(([key,label])=>{
          const schedule=draft.deliverySchedules?.[key]??{enabled:true,sendTime:key==="cashDaily"?draft.dailySendTime:undefined};
          return <div className="report-settings-hours" key={key}>
            <label><input type="checkbox" checked={schedule.enabled} onChange={e=>changeSchedule(key,{...schedule,enabled:e.target.checked})}/>{label}</label>
            <label>Ώρα αποστολής<input aria-label={`Ώρα αποστολής · ${label}`} type="time" value={schedule.sendTime??""} disabled={!schedule.enabled} onChange={e=>changeSchedule(key,{...schedule,sendTime:e.target.value||undefined})}/></label>
            {key==="cashMonthly"&&<label><input type="checkbox" checked={schedule.includeTurnover??data.monthlyTurnoverDefault??false} disabled={!schedule.enabled} onChange={e=>changeSchedule(key,{...schedule,includeTurnover:e.target.checked})}/>Να περιλαμβάνει τζίρο και ανάλυση βαρδιών</label>}
          </div>;
        })}
      </fieldset>
      <h3>Αναμενόμενα ταμεία</h3><p>Δήλωσε κάθε ταμείο με τον ακριβή κωδικό του και τις βάρδιες που πρέπει να λειτουργεί. Το delivery μπορεί να έχει μόνο πρωινή βάρδια.</p>
      <datalist id={id+"-terminals"}>{data.observedTerminals.map(value=><option key={value} value={value}/>)}</datalist>
      {draft.terminals.map((terminal,index)=><div className="report-settings-terminal" key={index}><label>Ταμείο {index+1}<input aria-label={`Κωδικός ταμείου ${index+1}`} required maxLength="120" list={id+"-terminals"} value={terminal.terminalPos} onChange={e=>change({...draft,terminals:draft.terminals.map((t,i)=>i===index?{...t,terminalPos:e.target.value}:t)})}/></label>
        <div role="group" aria-label={`Βάρδιες ταμείου ${index+1}`}>{[1,2,3].map(slot=><label key={slot}><input type="checkbox" checked={terminal.requiredSlots.includes(slot)} onChange={e=>change({...draft,terminals:draft.terminals.map((t,i)=>i===index?{...t,requiredSlots:e.target.checked?[...t.requiredSlots,slot].sort():t.requiredSlots.filter(s=>s!==slot)}:t)})}/>{slot}η</label>)}</div>
        <label><input type="checkbox" checked={terminal.sundayFirstShiftOnly===true} onChange={e=>change({...draft,terminals:draft.terminals.map((t,i)=>i===index?{...t,sundayFirstShiftOnly:e.target.checked}:t)})}/>Κυριακή μόνο 1η βάρδια</label>
        <button type="button" className="secondary" aria-label={`Αφαίρεση ταμείου ${index+1}`} onClick={()=>change({...draft,terminals:draft.terminals.filter((_,i)=>i!==index)})}>Αφαίρεση</button></div>)}
      <button type="button" className="secondary" disabled={draft.terminals.length>=100} onClick={()=>change({...draft,terminals:[...draft.terminals,{terminalPos:"",requiredSlots:[1,2,3]}]})}>+ Προσθήκη ταμείου</button>
      <p>Τρέχων κανόνας: <strong>{modeNames[data.cashRule.mode]||data.cashRule.mode}</strong> · αναγνώριση delivery: <strong>{data.cashRule.deliveryTerminalPattern}</strong>. Η ρύθμιση αναφορών δεν αλλάζει τον κανόνα λειτουργίας του ταμείου.</p>
      <label><input type="checkbox" checked={draft.reviewedReconciliation===true} onChange={e=>change({...draft,reviewedReconciliation:e.target.checked,...(!e.target.checked&&draft.automaticPaperReading?{automaticPaperReading:false}:{})})}/>Αναφορά με ελεγμένους επανυπολογισμούς</label>
      {draft.reviewedReconciliation===true&&<label><input type="checkbox" checked={draft.automaticPaperReading===true} onChange={e=>change({...draft,automaticPaperReading:e.target.checked})}/>Αυτόματη ανάγνωση χειρόγραφων από Chat → Ταμεία πριν από την ημερήσια αποστολή (χρέωση AI)</label>}
      <label className="report-settings-confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Επιβεβαιώνω τον εμφανιζόμενο κανόνα και τις αναμενόμενες βάρδιες αυτού του καταστήματος.</label>
      {!draft.terminals.length&&<p>Μπορείς να αποθηκεύσεις το πρόγραμμα τώρα. Οι αναφορές ταμείων περιμένουν μέχρι να δηλωθούν τα πραγματικά ταμεία και οι βάρδιες.</p>}
      <button type="submit" disabled={!confirmed||!draft.terminals.length&&!draft.dailySendTime&&!Object.keys(draft.deliverySchedules??{}).length}>{busy==="save"?"Αποθήκευση…":"Αποθήκευση ρυθμίσεων αναφορών"}</button>
    </fieldset></form>
    <div className="report-settings-preview"><h3>Προεπισκόπηση αποθηκευμένων ρυθμίσεων</h3>{!data.settings&&<p>Αποθήκευσε πρώτα τις βάρδιες και τα ταμεία.</p>}{dirty&&<p>Υπάρχουν αλλαγές. Αποθήκευσέ τες πριν την προεπισκόπηση ή πάτησε Ανανέωση για απόρριψη.</p>}
      <label>Περίοδος αναφοράς<select aria-label="Περίοδος αναφοράς" value={frequency} disabled={Boolean(busy)} onChange={e=>{setFrequency(e.target.value);setReport(null)}}><option value="DAILY">Ημερήσια</option><option value="WEEKLY">Εβδομαδιαία · Δευτέρα–Κυριακή</option><option value="MONTHLY">Μηνιαία · ημερολογιακός μήνας</option></select></label>
      {frequency==="WEEKLY"&&<p>Επίλεξε οποιαδήποτε ημέρα της εβδομάδας. Η περίοδος αρχίζει τη Δευτέρα και τελειώνει στην επόμενη πρωινή έναρξη Δευτέρας. Η αναφορά περιλαμβάνει και τις βάρδιες της Κυριακής που κλείνουν μετά τα μεσάνυχτα. Ελέγχονται και οι επτά ημέρες. Ανοιχτή ή ελλιπής βάρδια κρατά ολόκληρη την αναφορά σε αναμονή.</p>}
      {frequency==="MONTHLY"&&<p>Επίλεξε οποιαδήποτε ημέρα του μήνα. Ελέγχονται όλες οι ημέρες του ημερολογιακού μήνα έως την πρωινή έναρξη του επόμενου μήνα. Ανοιχτή ή ελλιπής βάρδια κρατά ολόκληρη την αναφορά σε αναμονή. Οι αρχικές γραμμές παραμένουν ανά ημέρα και ταμείο. Η μηνιαία σύνοψη αφορά μόνο καταγεγραμμένους χειριστές ανοίγματος, όχι συγκέντρωση μισθοδοσίας ή κατανομή χρεώσεων σε υπαλλήλους.</p>}
      <label>Ημέρα αναφοράς<input aria-label="Ημέρα αναφοράς" type="date" value={day} disabled={Boolean(busy)} onChange={e=>{setDay(e.target.value);setReport(null)}}/></label><button type="button" disabled={Boolean(busy)||dirty||!data.settings||!day} onClick={preview}>{busy==="preview"?"Ανάγνωση βαρδιών…":"Προεπισκόπηση αναφοράς"}</button>
      {report&&<div aria-live="polite"><h3>Προσωρινή αναφορά ταμείων — προεπισκόπηση</h3><p>{report.ready?"Ολοκληρωμένα δεδομένα βαρδιών — προεπισκόπηση":"Αναμονή ολοκλήρωσης / ελέγχου"}</p><p>Η ολοκλήρωση των βαρδιών αφορά μόνο την ετοιμότητα της πηγής. Η προεπισκόπηση δεν πιστοποιεί ολοκληρωμένη οικονομική συμφωνία: δεν έχουν επαληθευτεί από αυτή την προεπισκόπηση η συμφωνία παραστατικών με πληρωμές, οι εξηγήσεις ελεγκτή και τα φυσικά μετρητά με τα υπόλοιπα ελέγχου. Δεν αποτελεί τελική πιστοποίηση ή οριστική χρέωση υπαλλήλου.</p>{report.period&&<p>Περίοδος: {report.period.fromDay} έως {report.period.toDay} · από {dateTime(report.period.from)} έως {dateTime(report.period.to)} (ώρα Ελλάδας, η επόμενη πρωινή έναρξη δεν περιλαμβάνεται).</p>}<p>{report.sourceCount} καταγεγραμμένες βάρδιες · ρύθμιση {report.settingsVersion}. Πρόκειται για καταγεγραμμένες διαφορές, όχι τελική πιστοποίηση ελεγκτή.</p>
        {!!report.holds.length&&<ul>{report.holds.map((hold,i)=><li key={i}>{holdNames[hold.code]||"Απαιτείται έλεγχος της πηγής."}{hold.day?` · ημέρα ${hold.day}`:""}{hold.terminalPos?` · ${hold.terminalPos}`:""}{hold.slot?` · ${hold.slot}η βάρδια`:""}{hold.sessionId?` · βάρδια ${hold.sessionId}`:""}</li>)}</ul>}
        {report.reviewedReconciliation===true&&<section><h4>Αποτέλεσμα μετά από έλεγχο</h4>{report.reviewedCash?.companyId===company.id&&report.reviewedCash?.storeId===store.id&&typeof report.reviewedCash?.report?.text==="string"?<><p>{report.reviewedCash.status==="READY"?"Οι βάρδιες έχουν ελεγχθεί.":"Υπάρχουν βάρδιες υπό έλεγχο."}</p><pre style={{whiteSpace:"pre-wrap"}}>{report.reviewedCash.report.text}</pre></>:<p>Το ελεγμένο αποτέλεσμα δεν είναι διαθέσιμο. Απαιτείται έλεγχος των στοιχείων.</p>}</section>}
        {report.frequency==="MONTHLY"&&report.ready&&report.openingOperatorSummary&&<section><h4>Μηνιαίες αρχικές διαφορές ανά χειριστή ανοίγματος</h4><p>Ο χειριστής είναι ο καταγεγραμμένος χρήστης που άνοιξε τη βάρδια. Δεν πιστοποιείται υπάλληλος μισθοδοσίας ή ευθύνη για τη διαφορά. Τα ποσά παραμένουν προσωρινά, χωρίς κατανομή συμψηφισμού ή χρέωση.</p>{report.openingOperatorSummary.complete?<div className="report-settings-table"><table><thead><tr><th>Χειριστής ανοίγματος / καταγεγραμμένα ονόματα</th><th>Αλυσίδα</th><th>Βάρδιες</th><th>Αρχικά ελλείμματα</th><th>Αρχικά πλεονάσματα</th><th>Καταγεγραμμένη καθαρή διαφορά</th></tr></thead><tbody>{report.openingOperatorSummary.operators.map((operator,index)=><tr key={index}><td>{operator.operatorId||"Χωρίς καταγεγραμμένη ταυτότητα"}{operator.recordedNames.length?` · ${operator.recordedNames.join(" / ")}`:""}</td><td>{operator.cashChain==="DELIVERY"?"Delivery":"Κατάστημα"}</td><td>{operator.sessionCount}</td><td>{money(operator.originalShortage)}</td><td>{money(operator.originalSurplus)}</td><td>{money(operator.netVariance)}</td></tr>)}</tbody></table></div>:<p>Η συγκέντρωση χειριστών δεν είναι διαθέσιμη: απαιτείται έλεγχος ταυτοτήτων ή ποσών πηγής. Οι αρχικές γραμμές παραμένουν παρακάτω.</p>}</section>}
        {report.groups?.map(group=><section key={group.terminalPos+group.cashChain+group.day}><h4>{group.terminalPos} · {group.cashChain==="DELIVERY"?"Delivery":"Κατάστημα"} · {group.day}</h4><p>Αρχικά ελλείμματα: {money(group.originalShortage)} · πλεονάσματα: {money(group.originalSurplus)} · πιθανός συμψηφισμός: {money(group.offset)} · καθαρή διαφορά: <strong>{money(group.netVariance)}</strong></p><div className="report-settings-table"><table><thead><tr><th>Υπάλληλος</th><th>Αρχική διαφορά</th></tr></thead><tbody>{group.rows.map(row=><tr key={row.sessionId}><td>{row.employeeName||row.employeeId||"Δεν καταγράφηκε όνομα"}</td><td>{money(row.variance)}</td></tr>)}</tbody></table></div></section>)}
      </div>}
    </div></>}
    <AutomaticReportDispatchManager key={`${company.id}:${store.id}`} company={company} store={store} request={request}/>
  </section></div>;
}
