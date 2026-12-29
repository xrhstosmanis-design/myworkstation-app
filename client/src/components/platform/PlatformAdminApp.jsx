import {clearSupportSession} from "../../utils/support-session-cleanup.mjs";
import StoreEmail from "../store/StoreEmail.jsx";
import LykovrysiCoffeeTransfer from './LykovrysiCoffeeTransfer.jsx';
import PurchasePackRepairPanel from './PurchasePackRepairPanel.jsx';
import AttendedRemoteController from "./AttendedRemoteController.jsx";
import CashPaperReadingPanel from "../shared/CashPaperReadingPanel.jsx";
import CashReconciliationPanel from "../shared/CashReconciliationPanel.jsx";
import AiOwnerWalletAdmin from "./AiOwnerWalletAdmin.jsx";
import AiModelTest from "./AiModelTest.jsx";
import StoreLifecyclePanel from "./StoreLifecyclePanel.jsx";
import PlatformCompanyWorkspace from "./PlatformCompanyWorkspace.jsx";
import CompanyIdentityEditor from "./CompanyIdentityEditor.jsx";
import TerminalDeleteButton from "./TerminalDeleteButton.jsx";
import CashEmailPreviewDialog from "./CashEmailPreviewDialog.jsx";
import {cashChatEvidenceLines} from "../../lib/cash-chat-evidence.js";
import {cashReportPeriod,cashReportRowDay} from "../../lib/cash-report-period.js";
import AutomaticReportSettingsManager from "./AutomaticReportSettingsManager.jsx";
import ReportRecipientFields from "./ReportRecipientFields.jsx";
import AssistantChatPage from "../voice/AssistantChatPage.jsx";
import {requestPlatformAssistant,requestPlatformAssistantExport,requestPlatformAssistantStatus} from "./platform-assistant-context.mjs";
import React,{useEffect,useMemo,useRef,useState} from "react";
import {readBackofficeContext} from "../../utils/backofficeSessionBoundary.mjs";
import {n40ReadHeaders,n40PublishRead} from "../../../../shared/n40-read-trace.mjs";
import {AlertTriangle,BrainCircuit,Building2,CalendarDays,Camera,CheckCircle2,Copy,DatabaseBackup,Download,ExternalLink,Globe2,KeyRound,LayoutDashboard,LayoutTemplate,LogOut,MessageCircle,Monitor,Plus,Printer,RefreshCw,Send,ShieldCheck,ShoppingBag,Store,Trash2,Users,UsersRound,WalletCards,X} from "lucide-react";
import CashShiftAnalysis from "./CashShiftAnalysis.jsx";
import PlatformSecureLogin from "./PlatformSecureLogin.jsx";
import PlatformSecurityPanel from "./PlatformSecurityPanel.jsx";
import PosDesignerPanel from "./PosDesignerPanel.jsx";
import OnlineStoreManager from "./OnlineStoreManager.jsx";
import StoreLabelSettingsManager from "./StoreLabelSettingsManager.jsx";
import StorePaidModulesManager from "./StorePaidModulesManager.jsx";
import PlatformProductionPrinterManager from "./PlatformProductionPrinterManager.jsx";
import CustomerDemoCenter from "./CustomerDemoCenter.jsx";
import VideoConnectionManager from "./VideoConnectionManager.jsx";
import ScreenRecorderWindowLauncher from "../commerce/ScreenRecorderWindowLauncher.jsx";
import DeviceOperationsCenter from "./DeviceOperationsCenter.jsx";
import SuperAdminInstallationCenter from "./SuperAdminInstallationCenter.jsx";
import SuperAdminStaffScheduler from "./SuperAdminStaffScheduler.jsx";
import SuperAdminOnlineRadioCenter from "./SuperAdminOnlineRadioCenter.jsx";
import InvoicePassCenter from "./InvoicePassCenter.jsx";
import StoreFiscalIntegrations from "./StoreFiscalIntegrations.jsx";
import SupplierSettlementReviewCenter from "./SupplierSettlementReviewCenter.jsx";
import OtherExpenseReviewCenter from "./OtherExpenseReviewCenter.jsx";
import BankLedgerReviewCenter from "./BankLedgerReviewCenter.jsx";
import SuperAdminEventsCenter from "./SuperAdminEventsCenter.jsx";
import SuperAdminChecksAnalytics from "./SuperAdminChecksAnalytics.jsx";
import {TWIN_DESTINATIONS,resolveTwinContext,withTwinScope,twinScopeKey,guardTwinRequest,rememberTwinReturn,readTwinReturn,clearTwinReturn} from "./ai-command-twin-navigation.js";
import AiCommandCenter from "./AiCommandCenter.jsx";
import AiCreditAlert from "./AiCreditAlert.jsx";
import FiscalBridgeDryRunCenter from "./FiscalBridgeDryRunCenter.jsx";
import StoreChatPanel from "../store/StoreChatPanel.jsx";
import InternetProductSearchPanel from "../commerce/InternetProductSearchPanel.jsx";
import {deviceRoutingFormValues,buildDeviceRoutingUpdate} from "./device-routing-form.js";
import "./platform-admin.css";
import "./backup-monitor.css";
import "./platform-superadmin-inspection.css";
import "./platform-super-access.css";
import "./terminal-manager.css";

const plans=["TRIAL","PILOT","BASIC","PRO","ENTERPRISE"];
const planLabels={TRIAL:"Δοκιμαστικό",PILOT:"Πιλοτικό",BASIC:"Basic",PRO:"Pro",ENTERPRISE:"Enterprise"};
const when=value=>value?new Date(value).toLocaleDateString("el-GR",{timeZone:"Europe/Athens"}):"—";
const athensTime=value=>value?new Intl.DateTimeFormat("el-GR",{timeZone:"Europe/Athens",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(value)):"—";
const cashNumber=value=>Number(value||0);
const cashMoney=value=>value===null?"—":cashNumber(value).toLocaleString("el-GR",{style:"currency",currency:"EUR"});
const cashEventTime=value=>value?new Intl.DateTimeFormat("el-GR",{timeZone:"Europe/Athens",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(value)):"—";
const cashReportDateLabel=value=>value?new Intl.DateTimeFormat("el-GR",{timeZone:"Europe/Athens",weekday:"long",day:"2-digit",month:"2-digit",year:"numeric"}).format(new Date(`${value}T12:00:00+03:00`)):"—";
const cashConclusionLabels={AGREEMENT:"Ο ΕΛΕΓΧΟΣ ΟΛΟΚΛΗΡΩΘΗΚΕ — ΣΥΜΦΩΝΙΑ",UNEXPLAINED_SHORTAGE:"Ο ΕΛΕΓΧΟΣ ΟΛΟΚΛΗΡΩΘΗΚΕ — ΑΝΕΞΗΓΗΤΟ ΕΛΛΕΙΜΜΑ",SHORTAGE_WITH_FINDINGS:"Ο ΕΛΕΓΧΟΣ ΟΛΟΚΛΗΡΩΘΗΚΕ — ΕΛΛΕΙΜΜΑ ΜΕ ΕΥΡΗΜΑΤΑ",UNEXPLAINED_SURPLUS:"Ο ΕΛΕΓΧΟΣ ΟΛΟΚΛΗΡΩΘΗΚΕ — ΑΝΕΞΗΓΗΤΟ ΠΛΕΟΝΑΣΜΑ",SURPLUS_WITH_FINDINGS:"Ο ΕΛΕΓΧΟΣ ΟΛΟΚΛΗΡΩΘΗΚΕ — ΠΛΕΟΝΑΣΜΑ ΜΕ ΕΥΡΗΜΑΤΑ",FINDINGS_WITHOUT_CASH_VARIANCE:"Ο ΕΛΕΓΧΟΣ ΟΛΟΚΛΗΡΩΘΗΚΕ — ΒΡΕΘΗΚΑΝ ΣΥΜΒΑΝΤΑ"};
const cashRecordedCorrectionLabel=sale=>{
  const r=sale.recordedCorrections;if(!r)return "";
  if(r.recordedNet===null)return " Διορθωτικές κινήσεις: άγνωστο καθαρό ποσό — απαιτείται επανέλεγχος ή η πηγή δεν είναι διαθέσιμη.";
  const state=r.status==="FULL_AMOUNT_CORRECTED"?"Το ποσό έχει ήδη διορθωθεί ολόκληρο":r.status==="PARTIAL_AMOUNT_CORRECTED"?"Το ποσό έχει ήδη διορθωθεί μερικώς":"Δεν βρέθηκε καταγεγραμμένη διόρθωση στην ίδια βάρδια";
  return ` ${state}. ${(r.entries||[]).map(e=>`${e.kind} ${e.saleId} · ${cashEventTime(e.occurredAt)} · ${cashMoney(e.amount)} · κινήσεις ${(e.transactionIds||[]).join(", ")}`).join(" / ")}. Καταγεγραμμένο καθαρό ποσό πώλησης ${cashMoney(r.recordedNet)}. Ήδη στο ταμείο· δεν αφαιρείται ξανά.`;
};
const cashFindingLabel=finding=>{
  const code=String(finding?.code||"");
  const at=`${cashEventTime(finding.at)} · `;
  if(code==="REVIEW_SOURCE_UNAVAILABLE")return `${at}Η πηγή επιβεβαιωμένων εξηγήσεων δεν είναι διαθέσιμη. Το ανεξήγητο υπόλοιπο είναι άγνωστο.`;
  if(code==="REVIEW_BALANCE_RECHECK")return `${at}Απαιτείται επανέλεγχος επιβεβαιωμένων εξηγήσεων: ${finding.reason==="STALE_REVIEW"?"άλλαξαν οι κινήσεις μετά τον έλεγχο":finding.reason==="EXPLANATIONS_EXCEED_VARIANCE"?"οι εξηγήσεις ξεπερνούν την αρχική διαφορά":"μη έγκυρα ποσά"}. Δεν εμφανίζεται πλασματικό υπόλοιπο.`;
  if(code==="AUDIT_ASSOCIATION_UNRESOLVED")return `${at}${finding.count} συμβάντα δεν συνδέθηκαν με βεβαιότητα με αυτή τη βάρδια. Παραμένουν προς αντιστοίχιση και δεν θεωρούνται αιτία της διαφοράς.`;
  if(code==="SALE_LINE_DUPLICATE_CANDIDATE")return `${at}Πιθανό διπλοχτύπημα σε ${finding.secondsApart} δευτερόλεπτα · ${cashMoney(finding.amount)}. ${(finding.transactions||[]).map(s=>`${s.receiptNumber?`Απόδειξη ${s.receiptNumber}`:`Πώληση ${s.saleId} (χωρίς καταγεγραμμένο αριθμό απόδειξης)`} [${s.saleId}] · ${cashEventTime(s.occurredAt)} · ${(s.products||[]).map(p=>`${p.description} × ${p.quantity}`).join(", ")} · ${(s.payments||[]).map(p=>`${p.method} ${cashMoney(p.amount)}`).join(", ")}.${cashRecordedCorrectionLabel(s)}`).join(" / ")}${finding.recordedCorrectionSummary?finding.recordedCorrectionSummary.recordedNet===null?" Καθαρό ποσό ζεύγους άγνωστο — απαιτείται επανέλεγχος.":` Καταγεγραμμένο καθαρό ποσό ζεύγους ${cashMoney(finding.recordedCorrectionSummary.recordedNet)} — πληροφοριακό, χωρίς αλλαγή της αρχικής διαφοράς.`:""} Ένδειξη προς επιβεβαίωση· δεν αφαιρείται αυτόματα από τη διαφορά.`;
  if(code==="SHIFT_CHAIN_OFFSET_CANDIDATE")return `${at}Πιθανή αντιστάθμιση με ${finding.shiftDistance===1?"γειτονική":"μεθεπόμενη/προηγούμενη δεύτερη"} βάρδια ${finding.relatedSessionId} (${finding.relatedOperator||"—"}): αρχική διαφορά ${cashMoney(finding.originalVariance)}, άλλη βάρδια ${cashMoney(finding.relatedVariance)}, άθροισμα ${cashMoney(finding.netVariance)}. Στοιχεία εκτός περιόδου χρησιμοποιούνται μόνο ως πλαίσιο· χωρίς αλλαγή συνόλων ή καταλογισμό.`;
  if(code==="SHIFT_VARIANCE_OFFSET")return `${at}Πιθανή μη καταμετρημένη φύλαξη μεταξύ βαρδιών: ${cashMoney(finding.previousVariance)} (${finding.previousOperator||"—"}) και ${cashMoney(finding.currentVariance)} (${finding.currentOperator||"—"}). Καθαρή διαφορά ${cashMoney(finding.netVariance)} · ένδειξη προς επιβεβαίωση, χωρίς αυτόματο καταλογισμό.`;
  if(code==="EXPENSE_WITHOUT_DOCUMENT")return `${at}Έξοδο ${cashMoney(finding.amount)} χωρίς παραστατικό.`;
  if(code==="EXPENSE_DOCUMENT_MISMATCH"||code==="EXPENSE_DOCUMENT_PARTIAL")return `${at}${code==="EXPENSE_DOCUMENT_PARTIAL"?"Μερική εξόφληση παραστατικού":"Πληρωμές πάνω από το παραστατικό"}: ${finding.paymentCount} κινήσεις, σύνολο ${cashMoney(finding.documentPaymentTotal)} / παραστατικό ${cashMoney(finding.documentTotal)} · από ταμείο ${cashMoney(finding.cashPaymentTotal)} · εκτός ταμείου ${cashMoney(finding.externalPaymentTotal)}${code==="EXPENSE_DOCUMENT_PARTIAL"?` · υπόλοιπο ${cashMoney(finding.remainingDocumentAmount)}`:` · διαφορά ${cashMoney(finding.difference)}`} (όλες οι καταχωρημένες ενεργές πληρωμές, ανεξαρτήτως περιόδου). Ήδη καταχωρημένες κινήσεις· δεν αφαιρούνται ξανά.`;
  if(code==="EXPENSE_DOCUMENT_UNVERIFIED")return `${at}Πληρωμή ${cashMoney(finding.amount)}: ${finding.documentStatus==="ATTACHMENT_ONLY"?"υπάρχει συνημμένο, χωρίς επιβεβαιωμένη συμφωνία ποσών":finding.documentStatus==="DOCUMENT_UNRESOLVED"?"το παραστατικό δεν βρέθηκε στο ίδιο κατάστημα":finding.documentStatus==="SOURCE_UNAVAILABLE"?"η πηγή παραστατικού/πληρωμών δεν είναι διαθέσιμη":"το παραστατικό ή οι πληρωμές χρειάζονται επανέλεγχο"}. Δεν εξηγεί αυτόματα διαφορά ταμείου.`;
  if(code==="REVERSED_TRANSACTION")return `${at}Αντιλογισμένη συναλλαγή ${cashMoney(finding.amount)}${finding.actorName?` από ${finding.actorName}`:""}. Έχουν πάρει τα χρήματα;`;
  if(code==="CASH_TRANSFER_DIFFERENCE")return `${at}SOS — ανεξήγητη διαφορά μεταφοράς ταμείου ${cashMoney(finding.amount)}${finding.delivery?" στην αλυσίδα DELIVERY":" στο ίδιο POS"}.`;
  if(code==="CARD_RECORDED_CASH_PAID")return `${at}Πιθανή πώληση που καταχωρίστηκε ως κάρτα αλλά πληρώθηκε με μετρητά (${cashMoney(finding.amount)}).`;
  if(code==="EFTPOS_CONFIRMED_AS_FAILED")return `${at}Πιθανή επιλογή «ΟΧΙ» αντί «ΝΑΙ» στην επιβεβαίωση «πέρασε η κάρτα;» (${cashMoney(finding.amount)}).`;
  if(code==="POS_EFTPOS_DIFFERENCE")return `${at}Διαφορά POS–EFTPOS ${cashMoney(finding.amount)}.`;
  if(code==="DUPLICATE_CANDIDATES"||/DUPLICATE|REPLAY/.test(code))return `${at}Ένδειξη διπλής ή επαναληφθείσας συναλλαγής${finding.count?` (${finding.count})`:""}.`;
  if(code==="ACTION_AFTER_SHIFT_CLOSE")return `${at}Ενέργεια συναλλαγής μετά το κλείσιμο της βάρδιας.`;
  if(code==="ACTION_WITHOUT_ORIGINAL_SALE")return `${at}Ακύρωση ή επιστροφή χωρίς σύνδεση με την αρχική πώληση.`;
  if(code==="MULTIPLE_ACTIONS_ON_SAME_SALE")return `${at}Πολλαπλές ακυρώσεις ή επιστροφές στην ίδια πώληση.`;
  if(code==="ACTION_BY_DIFFERENT_OPERATOR")return `${at}Ενέργεια από διαφορετικό χειριστή${finding.actorName?` (${finding.actorName})`:""}.`;
  if(code==="AMOUNT_MATCHES_CASH_DIFFERENCE")return `${at}Συμβάν με ποσό ίσο με τη διαφορά ταμείου (${cashMoney(finding.amount)}).`;
  if(/CANCEL|RETURN|VOID|REVERSE/.test(code))return `${at}Ακύρωση, επιστροφή ή αντιλογισμός.`;
  return `${at}${code.replace(/^AUDIT_/,"").replaceAll("_"," ")}.`;
};

const cashReviewBalanceLabel=row=>{
  const balance=row.investigation?.reviewBalance;if(!balance||balance.status==="NOT_APPLICABLE")return "";
  const prefix=`${cashEventTime(row.closedAt)} · ${row.openedByName||"Βάρδια"} · `;
  if(balance.status==="AWAITING_COUNT")return `${prefix}Εκκρεμεί φυσική καταμέτρηση.`;
  if(balance.status!=="VALID")return `${prefix}Το ανεξήγητο υπόλοιπο δεν μπορεί να υπολογιστεί αξιόπιστα· ${balance.status==="UNAVAILABLE"?"η πηγή εξηγήσεων δεν είναι διαθέσιμη":"οι εξηγήσεις χρειάζονται επανέλεγχο"}. Αρχική διαφορά ${cashMoney(row.variance)}.`;
  return `${prefix}Αρχική διαφορά ${cashMoney(balance.initialVariance)} · επιβεβαιωμένες εξηγήσεις ${cashMoney(balance.explainedAmount)} · ανεξήγητο υπόλοιπο ${cashMoney(balance.unexplainedVariance)}. Οι αρχικές κινήσεις παραμένουν αμετάβλητες.`;
};

const cashWrittenReport=row=>{
  if(row.closeReconciliationStatus==="AWAITING_COUNT")return {paragraphs:(row.investigation?.findings||[]).map(cashFindingLabel),alert:true,conclusion:"ΕΚΚΡΕΜΕΙ ΦΥΣΙΚΗ ΚΑΤΑΜΕΤΡΗΣΗ"};
  const variance=cashNumber(row.variance);
  const cardVariance=cashNumber(row.cardVariance);
  const undocumented=cashNumber(row.expensesWithoutDocument);
  const duplicates=cashNumber(row.duplicateCandidates);
  const investigation=row.investigation||{};
  const findings=Array.isArray(investigation.findings)?investigation.findings:[];
  const conclusion=investigation.conclusion||(variance<-.009?"UNEXPLAINED_SHORTAGE":variance>.009?"UNEXPLAINED_SURPLUS":"AGREEMENT");
  const result=variance<-.009?`έλλειμμα ${cashMoney(Math.abs(variance))}`:variance>.009?`πλεόνασμα ${cashMoney(variance)}`:"μηδενική διαφορά μετρητών";
  const remainingVariance=investigation.reviewBalance?.status==="VALID"?cashNumber(investigation.reviewBalance.unexplainedVariance):variance;
  const fullyExplained=investigation.reviewBalance?.status==="VALID"&&cashNumber(investigation.reviewBalance.explainedAmount)>0&&remainingVariance===0;
  const paragraphs=findings.length?findings.map(cashFindingLabel):fullyExplained?["Οι επιβεβαιωμένες εξηγήσεις καλύπτουν την αρχική διαφορά. Ο συνολικός έλεγχος παραμένει προσωρινός."]:remainingVariance<-.009?[`${cashEventTime(row.closedAt)} · Ανεξήγητο έλλειμμα ${cashMoney(Math.abs(remainingVariance))}.`]:remainingVariance>.009?[`${cashEventTime(row.closedAt)} · Ανεξήγητο πλεόνασμα ${cashMoney(remainingVariance)}.`]:["Δεν εντοπίστηκε περίεργο συμβάν."];
  return{paragraphs,alert:conclusion!=="AGREEMENT",conclusion:investigation.completed===true?(cashConclusionLabels[conclusion]||cashConclusionLabels.AGREEMENT):"ΠΡΟΣΩΡΙΝΟ — ΕΚΚΡΕΜΕΙ ΟΛΟΚΛΗΡΩΜΕΝΟΣ ΕΛΕΓΧΟΣ"};
};

const cashShiftResult=row=>{
  if(row.closeReconciliationStatus==="AWAITING_COUNT")return "Εκκρεμεί φυσική καταμέτρηση";
  const variance=cashNumber(row.variance),cardVariance=cashNumber(row.cardVariance),findings=row.investigation?.findings||[];
  if(variance<-.009)return `Έλλειμμα ${cashMoney(Math.abs(variance))} — ${row.openedByName||"Χωρίς όνομα"}`;
  if(variance>.009)return `Πλεόνασμα ${cashMoney(variance)} — ${row.openedByName||"Χωρίς όνομα"}`;
  if(Math.abs(cardVariance)>.02)return `Διαφορά POS / EFTPOS ${cashMoney(cardVariance)} — ${row.openedByName||"Χωρίς όνομα"}`;
  return findings.length?"Βρέθηκε περίεργο συμβάν":row.cardVariance===null?"Χωρίς διαφορά μετρητών":"Χωρίς διαφορά";
};

async function request(path,options={}){
  if(path==="/api/platform/ai-command-center/ask"){
    return requestPlatformAssistant(rawPlatformRequest,path,options,localStorage,sessionStorage);
  }
  if(path==="/api/platform/ai-command-center/export")return requestPlatformAssistantExport(rawPlatformRequest,path,options,localStorage,sessionStorage);
  if(path.startsWith("/api/platform/ai-command-center/status"))return requestPlatformAssistantStatus(rawPlatformRequest,path,options,localStorage,sessionStorage);
  return rawPlatformRequest(path,options);
}
async function rawPlatformRequest(path,options={}){
  const {n40Scope,remoteStream,downloadBlob,...fetchOptions}=options;
  const trace=n40ReadHeaders(path,n40Scope,options.method||"GET");
  const token=localStorage.getItem("token");
  const response=await fetch(path,{
    ...fetchOptions,
    headers:{"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`}:{}) ,...(options.headers||{}),...(trace?.headers||{})}
  });
  if(trace)n40PublishRead(path,n40Scope,trace.traceId,response.status);
  if(remoteStream===true&&/^\/api\/remote-support\/controller\/[a-f0-9-]{36}\/stream$/.test(path)&&response.ok)return response.body;
  if(downloadBlob===true&&response.ok)return response.blob();
  const text=await response.text();
  let data={};
  if(text){try{data=JSON.parse(text)}catch{data={error:"Ο server επέστρεψε μη αναμενόμενη απάντηση."}}}
  if(!response.ok)throw Object.assign(new Error(data.error||`Σφάλμα ${response.status}`),{status:response.status});
  return data;
}

// Τα πλωτά κουμπιά «Video Events»/«Διασυνδέσεις» (ένα ανά κατάστημα) στέκονται πάνω από τη λίστα καταστημάτων.
// Ο χώρος στο τέλος της λίστας μεγαλώνει με τον αριθμό καταστημάτων ώστε το τελευταίο κατάστημα και η φόρμα
// «Νέο κατάστημα» να μπορούν πάντα να κυλήσουν πάνω από αυτά (LIVE εύρημα 20/12/2026).
export function storeListLauncherPadding(company,narrow=typeof window!=="undefined"&&typeof window.matchMedia==="function"&&window.matchMedia("(max-width: 720px)").matches){
  const stores=Array.isArray(company?.stores)?company.stores.length:0;
  // Σε στενή οθόνη οι δύο στήλες κουμπιών μπαίνουν η μία πάνω από την άλλη, άρα χρειάζεται διπλός χώρος.
  return stores?`${Math.max(170,60+stores*56*(narrow?2:1))}px`:undefined;
}

export default function PlatformAdminApp(){
  const [productionPrinterTarget,setProductionPrinterTarget]=useState(null);
  const [user,setUser]=useState(()=>{
    try{return JSON.parse(localStorage.getItem("platformUser")||"null")}catch{return null}
  });
  const [returnedTwin]=useState(()=>localStorage.getItem("supportContext")?null:readTwinReturn(sessionStorage,user?.id));
  useEffect(()=>{if(!localStorage.getItem("supportContext"))clearTwinReturn(sessionStorage)},[]);
  const overviewLoadSequence=useRef(0), storePanelLoadSequence=useRef(0);
  const [data,setData]=useState(null);
  const [backupMonitor,setBackupMonitor]=useState(null);
  const [owners,setOwners]=useState([]);
  const [homeSection,setHomeSection]=useState("customers");
  const [newOwnerCompany,setNewOwnerCompany]=useState(null);
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [showNew,setShowNew]=useState(false);
  const [showSecurity,setShowSecurity]=useState(false);
  const [showPosDesigner,setShowPosDesigner]=useState(false);
  const [showCustomerDemos,setShowCustomerDemos]=useState(false);
  const [ownerCompany,setOwnerCompany]=useState(null);
  const [resetCompany,setResetCompany]=useState(null);
  const [storeCompany,setStoreCompany]=useState(null);
  const [storeLifecycle,setStoreLifecycle]=useState(null);
  const [storeEdit,setStoreEdit]=useState(null);
  const [reportSettingsStore,setReportSettingsStore]=useState(null);
  const [labelSettingsTarget,setLabelSettingsTarget]=useState(null);
  const [readiness,setReadiness]=useState(null);
  const [accessMatrix,setAccessMatrix]=useState(null);
  const [paidModulesTarget,setPaidModulesTarget]=useState(null);
  const [recoveryWorkflow,setRecoveryWorkflow]=useState(null);
  const [cashReport,setCashReport]=useState(null);
  const [cashEmailDraft,setCashEmailDraft]=useState(null);
  const [cashEmailSending,setCashEmailSending]=useState(false);
  const [cashSessionId,setCashSessionId]=useState("");
  const [cashRangeFrom,setCashRangeFrom]=useState(()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Athens"}).format(new Date()));
  const [cashRangeTo,setCashRangeTo]=useState(()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Athens"}).format(new Date()));
  const [cashFromTime,setCashFromTime]=useState("00:00");
  const [cashToTime,setCashToTime]=useState("23:59");
  const [cashOperator,setCashOperator]=useState("");
  const [companyIdentityEdit,setCompanyIdentityEdit]=useState(null);
  const [terminalManager,setTerminalManager]=useState(null);
  const [routingTerminalPos,setRoutingTerminalPos]=useState("");
  const [deviceOperationsManager,setDeviceOperationsManager]=useState(null);
  const [showInstallationCenter,setShowInstallationCenter]=useState(false);
  const [showOnlineRadioCenter,setShowOnlineRadioCenter]=useState(false);
  const [showInvoicePass,setShowInvoicePass]=useState(false);
  const [workforceTarget,setWorkforceTarget]=useState(null);
  const [openDeviceCenter,setOpenDeviceCenter]=useState(false);
  const [terminalActivationNotice,setTerminalActivationNotice]=useState(null);
  const [onlineStoreManager,setOnlineStoreManager]=useState(null);
  const [videoConnectionManager,setVideoConnectionManager]=useState(null);
  const [cashStoreIds,setCashStoreIds]=useState([]);
  const cashStoreId=cashStoreIds.length===1?cashStoreIds[0]:"";
  const [deleteCompany,setDeleteCompany]=useState(null);
  const [fiscalIntegrations,setFiscalIntegrations]=useState(null);
  const [showSupplierSettlementReview,setShowSupplierSettlementReview]=useState(false);
  const [showOtherExpenseReview,setShowOtherExpenseReview]=useState(false);
  const [showBankLedgerReview,setShowBankLedgerReview]=useState(false);
  const [showEventsCenter,setShowEventsCenter]=useState(false);
  const [analyticsResult,setAnalyticsResult]=useState(null);
  const [showFiscalDryRun,setShowFiscalDryRun]=useState(false);
  const [chatStore,setChatStore]=useState(null);
  const [showChatChooser,setShowChatChooser]=useState(false);
  const [showInternetSearch,setShowInternetSearch]=useState(false);
  const [showAiCommandCenter,setShowAiCommandCenter]=useState(Boolean(returnedTwin));
  const [showAiOwnerWallet,setShowAiOwnerWallet]=useState(false);
  const [showAiModelTest,setShowAiModelTest]=useState(false);
  const [showAssistantPage,setShowAssistantPage]=useState(false),[assistantAllScope,setAssistantAllScope]=useState(false);
  const [aiTwinSelection,setAiTwinSelection]=useState(returnedTwin);
  const [aiTwinOrigin,setAiTwinOrigin]=useState(null);
  const [aiTwinNavigationError,setAiTwinNavigationError]=useState("");
  const aiTwinOriginRef=useRef(null),dataRef=useRef(data),cashLoadSequence=useRef(0),cashEmailSendInFlight=useRef(false),cashEmailPreviewRequest=useRef(null);
  dataRef.current=data;
  const currentTwinOrigin=origin=>Boolean(origin&&aiTwinOriginRef.current===origin&&resolveTwinContext(dataRef.current?.companies,origin));
  const twinRequest=useMemo(()=>aiTwinOrigin?guardTwinRequest((path,options={})=>request(path,{...options,n40Scope:aiTwinOrigin}),()=>currentTwinOrigin(aiTwinOrigin)):request,[aiTwinOrigin]);
  const scopeFor=destination=>aiTwinOrigin?.destination===destination?aiTwinOrigin:null;
  const requestFor=destination=>scopeFor(destination)?twinRequest:request;
  const clearTwinOrigin=()=>{aiTwinOriginRef.current=null;setAiTwinOrigin(null);cashLoadSequence.current++;setCashEmailDraft(null)};
  const returnFromTwin=destination=>{
    if(aiTwinOriginRef.current?.destination!==destination)return;
    clearTwinOrigin();setBusy("");setShowAiCommandCenter(true);
  };
  const closeAiCommandCenter=()=>{clearTwinOrigin();setBusy("");setShowAiCommandCenter(false)};
  const rememberTwinSelection=selection=>{
    const origin=aiTwinOriginRef.current;
    if(origin&&twinScopeKey(origin)!==twinScopeKey(selection)){clearTwinOrigin();setBusy("")}
    setAiTwinNavigationError("");setAiTwinSelection(selection);
  };
  const twinContext=resolveTwinContext(data?.companies,aiTwinOrigin);
  const twinCompanies=twinContext?[{...twinContext.company,stores:[twinContext.store]}]:[];
  useEffect(()=>{
    if(!aiTwinOrigin||!data||resolveTwinContext(data.companies,aiTwinOrigin))return;
    clearTwinOrigin();setCashReport(null);setAnalyticsResult(null);setShowSupplierSettlementReview(false);setShowBankLedgerReview(false);setVideoConnectionManager(null);setWorkforceTarget(null);setBusy("");
    setAiTwinNavigationError("Το κατάστημα δεν είναι πλέον διαθέσιμο. Επίλεξε ξανά κατάστημα στο Full Digital Twin.");setShowAiCommandCenter(true);
  },[data,aiTwinOrigin]);
  const routingFormValues=useMemo(()=>deviceRoutingFormValues(terminalManager?.routing,routingTerminalPos),[terminalManager?.routing,routingTerminalPos]);
  const routingFormKey=[routingFormValues.terminalPos,routingFormValues.fiscalDeviceCode,routingFormValues.fiscalDisplayName,routingFormValues.storeEftposCode,routingFormValues.storeEftposName,routingFormValues.deliveryEftposCode,routingFormValues.deliveryEftposName,routingFormValues.storeTransactionMode,routingFormValues.deliveryTransactionMode,routingFormValues.fiscalActive,routingFormValues.storeEftposActive,routingFormValues.deliveryEftposActive].join("|");

  useEffect(()=>{
    if(!readiness)return undefined;
    const closeOnEscape=event=>{if(event.key==="Escape")setReadiness(null)};
    window.addEventListener("keydown",closeOnEscape);
    return()=>window.removeEventListener("keydown",closeOnEscape);
  },[readiness]);

  const clearSession=(clearError=true)=>{
    overviewLoadSequence.current++;cancelStorePanelLoad();setLoading(false);
    setStoreCompany(null);setTerminalManager(null);setDeviceOperationsManager(null);setAccessMatrix(null);setReadiness(null);setShowInstallationCenter(false);
    localStorage.removeItem("token");localStorage.removeItem("platformUser");clearSupportSession(localStorage,sessionStorage);
    setShowAssistantPage(false);setAssistantAllScope(false);setUser(null);setData(null);setShowSecurity(false);setAiTwinSelection(null);clearTwinOrigin();clearTwinReturn(sessionStorage);setShowAiCommandCenter(false);setCashReport(null);setAnalyticsResult(null);setShowSupplierSettlementReview(false);setShowBankLedgerReview(false);setVideoConnectionManager(null);setWorkforceTarget(null);if(clearError)setError("");
  };
  const logout=async(clearError=true)=>{
    try{if(localStorage.getItem("token"))await request("/api/auth/logout",{method:"POST",body:"{}"})}catch{}
    clearSession(clearError);
  };
  const load=async()=>{
    const sequence=++overviewLoadSequence.current;
    const {key:context,token:sentToken}=readBackofficeContext(localStorage);
    const current=()=>sequence===overviewLoadSequence.current&&readBackofficeContext(localStorage).key===context;
    setLoading(true);setError("");
    try{
      const [overview,linkedOwners,backup]=await Promise.all([request("/api/platform/overview"),request("/api/platform/owners"),request("/api/platform/backup-monitoring").catch(()=>({configured:false,status:"OVERDUE",lastSuccess:null}))]);
      if(!current())return;
      setData(overview);setOwners(linkedOwners.owners||[]);setBackupMonitor(backup);
    }catch(err){
      if(!current())return;
      setError(err.message);
      if(/σύνδεση|συνεδρία|Super Admin|2FA/i.test(err.message)&&localStorage.getItem("token")===sentToken)clearSession(false);
    }finally{if(current())setLoading(false)}
  };
  useEffect(()=>{if(user)load();return()=>{overviewLoadSequence.current++}},[user]);

  const runSuperAdminAnalytics=async()=>{
    setBusy("super-admin-analytics");setError("");setMessage("");
    try{const [result,bank]=await Promise.all([request("/api/platform/super-admin-analytics/execute",{method:"POST",body:JSON.stringify({})}),request("/api/transactions/bank-ledger/summary")]);setAnalyticsResult({...result,bank});setMessage(result.status==="ΟΚ"?"Ο έλεγχος ολοκληρώθηκε χωρίς διαφορές.":`Ο έλεγχος ολοκληρώθηκε: ${result.findings.length} εύρημα(τα) χρειάζονται έλεγχο.`)}catch(err){setError(err.message)}finally{setBusy("")}
  };

  const createCompany=async event=>{
    event.preventDefault();setBusy("create");setError("");setMessage("");
    const form=new FormData(event.currentTarget);
    const body=Object.fromEntries(form.entries());
    body.trialDays=Number(body.trialDays||14);
    try{
      const result=await request("/api/platform/companies",{method:"POST",body:JSON.stringify(body)});
      setMessage(`Ο πελάτης «${result.company.name}» δημιουργήθηκε με πρώτο κατάστημα «${result.store.name}».`);
      setShowNew(false);event.currentTarget.reset();await load();
    }catch(err){setError(err.message)}finally{setBusy("")}
  };

  const archiveStore=async(company,store)=>{
    if(!window.confirm(`Αφαίρεση του «${store.name}» από την «${company.name}»; Επιτρέπεται μόνο αν δεν έχει προσωπικό, πρόγραμμα ή ενεργοποιημένο POS.`))return;
    setBusy(`archive:${store.id}`);setError("");setMessage("");
    try{await request(`/api/platform/companies/${company.id}/stores/${store.id}`,{method:"DELETE",body:"{}"});setMessage(`Το κενό κατάστημα «${store.name}» αφαιρέθηκε από τις ενεργές εγκαταστάσεις.`);setStoreCompany(null);await load()}
    catch(err){setError(err.message)}finally{setBusy("")}
  };

  const createOwnerCompany=async event=>{
    event.preventDefault();setBusy("owner-company-create");setError("");setMessage("");
    const form=new FormData(event.currentTarget);const body=Object.fromEntries(form.entries());body.trialDays=Number(body.trialDays||14);
    try{const result=await request(`/api/platform/owners/${newOwnerCompany.id}/companies`,{method:"POST",body:JSON.stringify(body)});setMessage(`Η εταιρεία «${result.company.name}» με ΑΦΜ ${result.company.taxId} και πρώτο κατάστημα «${result.store.name}» συνδέθηκε με ${newOwnerCompany.fullName}.`);setNewOwnerCompany(null);await load()}
    catch(err){setError(err.message)}finally{setBusy("")}
  };

  const updateCompany=async(companyId,body,label)=>{
    setBusy(companyId);setError("");setMessage("");
    try{
      await request(`/api/platform/companies/${companyId}`,{method:"PATCH",body:JSON.stringify(body)});
      setMessage(label);await load();
    }catch(err){setError(err.message)}finally{setBusy("")}
  };

  const permanentlyDeleteCompany=async event=>{
    event.preventDefault();setBusy("delete-company");setError("");setMessage("");
    const form=new FormData(event.currentTarget);
    try{
      const result=await request(`/api/platform/companies/${deleteCompany.id}`,{method:"DELETE",body:JSON.stringify({confirmationName:form.get("confirmationName"),confirmationPhrase:form.get("confirmationPhrase")})});
      setDeleteCompany(null);
      setMessage(`Η δοκιμαστική εταιρεία «${result.deleted.name}» διαγράφηκε οριστικά μαζί με ${result.deleted.stores} κατάστημα, ${result.deleted.users} χρήστες και ${result.deleted.employees} εργαζομένους.`);
      await load();
    }catch(err){setError(err.message)}finally{setBusy("")}
  };

  const saveOwner=async event=>{
    event.preventDefault();setBusy("owner");setError("");setMessage("");
    const form=new FormData(event.currentTarget);
    const body={
      fullName:form.get("fullName"),
      email:form.get("email"),
      temporaryPassword:form.get("temporaryPassword")||""
    };
    try{
      const result=await request(`/api/platform/companies/${ownerCompany.id}/owner`,{method:"PUT",body:JSON.stringify(body)});
      setMessage(`Ο/Η ${result.fullName} ορίστηκε ως ιδιοκτήτης του πελάτη ${ownerCompany.name}.`);
      setOwnerCompany(null);await load();
    }catch(err){setError(err.message)}finally{setBusy("")}
  };

  const resetPassword=async event=>{
    event.preventDefault();setBusy("reset");setError("");setMessage("");
    const form=new FormData(event.currentTarget);
    try{
      await request(`/api/platform/companies/${resetCompany.id}/reset-owner-password`,{method:"POST",body:JSON.stringify({temporaryPassword:form.get("temporaryPassword")})});
      setMessage(`Ο προσωρινός κωδικός του ${resetCompany.owner?.fullName||"ιδιοκτήτη"} άλλαξε.`);
      setResetCompany(null);
    }catch(err){setError(err.message)}finally{setBusy("")}
  };

  const saveStore=async event=>{
    event.preventDefault();setBusy("store");setError("");setMessage("");
    const form=new FormData(event.currentTarget);
    try{
      await request(`/api/platform/companies/${storeCompany.id}/stores/${storeEdit.id}`,{method:"PUT",body:JSON.stringify({
        name:form.get("name"),city:form.get("city")||"",address:form.get("address")||"",responsibleEmail:form.get("responsibleEmail")||"",cashCloseEmailEnabled:storeEdit.cashCloseEmailEnabled!==false
      })});
      setMessage(`Το κατάστημα «${form.get("name")}» ενημερώθηκε.`);
      setStoreEdit(null);setStoreCompany(null);await load();
    }catch(err){setError(err.message)}finally{setBusy("")}
  };

  const createStore=async event=>{
    event.preventDefault();setBusy("store-create");setError("");setMessage("");
    const form=new FormData(event.currentTarget);
    try{
      const result=await request(`/api/platform/companies/${storeCompany.id}/stores`,{method:"POST",body:JSON.stringify({name:form.get("name"),city:form.get("city")||""})});
      setStoreCompany(company=>({...company,stores:[...company.stores,result.store]}));
      setMessage(`Δημιουργήθηκε το κατάστημα «${result.store.name}».`);
      event.currentTarget.reset();await load();
    }catch(err){setError(err.message)}finally{setBusy("")}
  };

  const openCustomer=async(company,store,destination,twinOrigin=null)=>{
    setBusy(`access:${store?.id||company.id}:${destination}`);setError("");
    try{
      const accessRequest=twinOrigin?guardTwinRequest(request,()=>currentTwinOrigin(twinOrigin)):request;
      const result=await accessRequest(`/api/platform/companies/${company.id}/support-access`,{method:"POST",body:JSON.stringify({storeId:store?.id||null,destination})});
      if(twinOrigin&&!rememberTwinReturn(sessionStorage,twinOrigin,user?.id))throw new Error("Δεν αποθηκεύτηκε η επιστροφή στο Full Digital Twin. Δοκίμασε ξανά.");
      if(!twinOrigin)clearTwinReturn(sessionStorage);
      sessionStorage.setItem("platformToken",localStorage.getItem("token")||"");
      localStorage.setItem("token",result.token);localStorage.setItem("user",JSON.stringify(result.user));localStorage.setItem("supportContext",JSON.stringify(result.supportContext));
      const query=new URLSearchParams({supportPage:destination==="SHIFTS"?"schedule":"stores"});
      if(store?.id)query.set("supportStore",store.id);
      window.location.href=`/?${query}`;
    }catch(err){if(twinOrigin)throw err;setError(err.message);setBusy("")}
  };

  const cancelStorePanelLoad=()=>{
    storePanelLoadSequence.current++;
    setBusy(value=>/^(terminals|readiness|access-matrix):/.test(value)?"":value);
  };
  const loadStorePanel=async(kind,company,store,loadPanel,showPanel)=>{
    const sequence=++storePanelLoadSequence.current;
    const {key:context}=readBackofficeContext(localStorage);
    const current=()=>sequence===storePanelLoadSequence.current&&readBackofficeContext(localStorage).key===context;
    const busyKey=`${kind}:${store.id}`;
    setBusy(busyKey);setError("");
    try{
      const result=await loadPanel();
      if(!current())return;
      const currentCompany=dataRef.current?.companies?.find(item=>item.id===company.id);
      const currentStore=currentCompany?.stores?.find(item=>item.id===store.id);
      if(currentStore)showPanel(result,currentCompany,currentStore);
    }catch(err){if(current())setError(err.message)}
    finally{if(current())setBusy(value=>value===busyKey?"":value)}
  };
  const checkReadiness=(company,store)=>loadStorePanel("readiness",company,store,
    ()=>request(`/api/platform/companies/${company.id}/stores/${store.id}/pilot-readiness`),
    result=>{setReadiness(result);setRecoveryWorkflow(null)}
  );
  const checkAccessMatrix=(company,store)=>loadStorePanel("access-matrix",company,store,
    ()=>request(`/api/platform/store-modules/companies/${company.id}/stores/${store.id}/access-matrix`),setAccessMatrix
  );

  const savePilotProfile=async event=>{
    event.preventDefault();setBusy("pilot-profile");setError("");setMessage("");
    const form=new FormData(event.currentTarget);
    try{
      await request(`/api/platform/companies/${readiness.company.id}/stores/${readiness.store.id}/pilot-profile`,{method:"PUT",body:JSON.stringify({
        pcName:form.get("pcName"),operatingHours:form.get("operatingHours"),responsibleName:form.get("responsibleName"),notes:form.get("notes")||"",
        designFrozen:form.get("designFrozen")==="on",databaseFrozen:form.get("databaseFrozen")==="on",
        loginTested:form.get("loginTested")==="on",shiftOpenTested:form.get("shiftOpenTested")==="on",shiftCloseTested:form.get("shiftCloseTested")==="on",kioskUnaffected:form.get("kioskUnaffected")==="on"
      })});
      setReadiness(await request(`/api/platform/companies/${readiness.company.id}/stores/${readiness.store.id}/pilot-readiness`));
      setMessage("Το πιλοτικό scope του καταστήματος αποθηκεύτηκε.");
    }catch(err){setError(err.message)}finally{setBusy("")}
  };

  const downloadPilotBackup=async()=>{
    setBusy("pilot-backup");setError("");setMessage("");
    try{
      const token=localStorage.getItem("token");
      const response=await fetch(`/api/platform/companies/${readiness.company.id}/stores/${readiness.store.id}/pilot-backup`,{method:"POST",headers:{...(token?{Authorization:`Bearer ${token}`}:{})}});
      if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||`Σφάλμα ${response.status}`)}
      const blob=await response.blob();
      const disposition=response.headers.get("Content-Disposition")||"";
      const filename=disposition.match(/filename="([^"]+)"/)?.[1]||"MyWorkStation_pilot-safety-backup.json";
      const link=document.createElement("a");link.href=URL.createObjectURL(blob);link.download=filename;document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(link.href);
      setReadiness(await request(`/api/platform/companies/${readiness.company.id}/stores/${readiness.store.id}/pilot-readiness`));
      setMessage("Το ασφαλές αντίγραφο κατέβηκε και καταγράφηκε στον έλεγχο ετοιμότητας.");
    }catch(err){setError(err.message)}finally{setBusy("")}
  };

  const verifyPilotBackup=async event=>{
    const file=event.target.files?.[0];event.target.value="";
    if(!file)return;
    setBusy("pilot-backup-verify");setError("");setMessage("");
    try{
      if(!/\.json$/i.test(file.name))throw new Error("Επίλεξε το αρχείο backup JSON του MyWorkStation.");
      if(file.size>10*1024*1024)throw new Error("Το αρχείο backup είναι μεγαλύτερο από 10 MB.");
      let document;try{document=JSON.parse(await file.text())}catch{throw new Error("Το αρχείο backup δεν περιέχει έγκυρο JSON.")}
      const result=await request(`/api/platform/companies/${readiness.company.id}/stores/${readiness.store.id}/pilot-backup/verify`,{method:"POST",body:JSON.stringify(document)});
      const total=Object.values(result.counts||{}).reduce((sum,value)=>sum+Number(value||0),0);
      const report=result.recoveryReport||{};
      setRecoveryWorkflow(result);
      setMessage(`Το backup επαληθεύτηκε χωρίς αλλαγή στη βάση · ${total} εγγραφές · SHA-256 ${result.checksum.slice(0,16)} · schema ${report.backupSchemaRevision||"—"} · app ${String(report.backupAppRevision||"UNKNOWN").slice(0,12)} · dry-run ${report.dryRunResult||"PASSED"}. Επόμενο: ${report.nextManualAction||"φύλαξε το report και το rollback checkpoint."}`);
    }catch(err){setError(err.message)}finally{setBusy("")}
  };

  const assignStoreModeManager=async event=>{
    event.preventDefault();setBusy("store-mode-manager");setError("");setMessage("");
    const form=new FormData(event.currentTarget);
    try{
      const result=await request(`/api/platform/companies/${readiness.company.id}/stores/${readiness.store.id}/store-mode-manager`,{method:"PUT",body:JSON.stringify({employeeId:form.get("employeeId")})});
      setReadiness(await request(`/api/platform/companies/${readiness.company.id}/stores/${readiness.store.id}/pilot-readiness`));
      setMessage(`Ο/Η ${result.displayName} ορίστηκε ως Υπεύθυνος Store Mode.`);
    }catch(err){setError(err.message)}finally{setBusy("")}
  };

  const storeModeUrl=store=>`${window.location.origin}/store/${encodeURIComponent(store.id)}`;
  const downloadStoreShortcut=store=>{
    const content=`[InternetShortcut]\r\nURL=${storeModeUrl(store)}\r\n`;
    const blob=new Blob([content],{type:"application/internet-shortcut;charset=utf-8"});
    const link=document.createElement("a");
    link.href=URL.createObjectURL(blob);
    link.download=`MyWorkStation Store Mode - ${store.name.replace(/[\\/:*?"<>|]/g,"-")}.url`;
    document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(link.href);
    setMessage(`Η συντόμευση Store Mode για το «${store.name}» δημιουργήθηκε.`);
  };

  const openTerminals=(company,store,openOperations=false)=>loadStorePanel("terminals",company,store,
    ()=>Promise.all([
      request(`/api/platform/companies/${company.id}/stores/${store.id}/installation-terminals`),
      request(`/api/platform/companies/${company.id}/stores/${store.id}/device-routing`)
    ]),
    ([result,routing],currentCompany,currentStore)=>{
      const manager={company:currentCompany,store:currentStore,terminals:result.terminals,routing,activationUrl:""};
      setRoutingTerminalPos("");setOpenDeviceCenter(openOperations);setShowInstallationCenter(false);
      setDeviceOperationsManager(openOperations?manager:null);
      setTerminalManager(openOperations?null:manager);
    }
  );
  const openFiscalIntegrations=async(company,store)=>{
    setBusy(`integrations:${store.id}`);setError("");
    try{const result=await request(`/api/platform/companies/${company.id}/stores/${store.id}/integrations`);setFiscalIntegrations({company,store,integrations:result.integrations||[]})}catch(err){setError(err.message)}finally{setBusy("")}
  };
  const refreshFiscalIntegrations=async()=>{
    const result=await request(`/api/platform/companies/${fiscalIntegrations.company.id}/stores/${fiscalIntegrations.store.id}/integrations`);
    setFiscalIntegrations(value=>({...value,integrations:result.integrations||[]}));setMessage("Οι κωδικοί του καταστήματος αποθηκεύτηκαν με ασφάλεια.");
  };
  const refreshTerminals=async(current=terminalManager)=>{
    const [result,routing]=await Promise.all([request(`/api/platform/companies/${current.company.id}/stores/${current.store.id}/installation-terminals`),request(`/api/platform/companies/${current.company.id}/stores/${current.store.id}/device-routing`)]);
    setTerminalManager(value=>value?.company.id===current.company.id&&value.store.id===current.store.id?{...value,terminals:result.terminals,routing}:value);
  };
  const createTerminal=async event=>{
    event.preventDefault();setBusy("terminal-create");setError("");
    const formElement=event.currentTarget;
    const form=new FormData(formElement);
    try{
      const result=await request(`/api/platform/companies/${terminalManager.company.id}/stores/${terminalManager.store.id}/installation-terminals`,{method:"POST",body:JSON.stringify({terminalPos:form.get("terminalPos"),displayName:form.get("displayName")})});
      const activationUrl=`${window.location.origin}${result.activationPath}`;
      formElement.reset();
      setTerminalActivationNotice({activationUrl,terminalPos:result.terminalPos});
      setTerminalManager(null);
      setMessage(`Δημιουργήθηκε το ${result.terminalPos}. Το παράθυρο έκλεισε αυτόματα και το εφάπαξ link παραμένει διαθέσιμο παρακάτω.`);
    }catch(err){setError(err.message)}finally{setBusy("")}
  };
  const rotateTerminalActivation=async terminal=>{
    setBusy(`terminal-link:${terminal.id}`);setError("");
    try{const result=await request(`/api/platform/companies/${terminalManager.company.id}/stores/${terminalManager.store.id}/installation-terminals/${terminal.id}/rotate-activation`,{method:"POST",body:"{}"});setTerminalManager(value=>({...value,activationUrl:`${window.location.origin}${result.activationPath}`,activationTerminal:terminal.terminalPos}));await refreshTerminals();setMessage(`Εκδόθηκε νέο εφάπαξ link για ${terminal.terminalPos}.`)}catch(err){setError(err.message)}finally{setBusy("")}
  };
  const toggleTerminal=async terminal=>{
    setBusy(`terminal-toggle:${terminal.id}`);setError("");
    try{await request(`/api/platform/companies/${terminalManager.company.id}/stores/${terminalManager.store.id}/installation-terminals/${terminal.id}`,{method:"PATCH",body:JSON.stringify({active:!terminal.active})});await refreshTerminals();setMessage(`${terminal.terminalPos}: ${terminal.active?"απενεργοποιήθηκε":"ενεργοποιήθηκε"}.`)}catch(err){setError(err.message)}finally{setBusy("")}
  };
  const inspectTerminal=async terminal=>{setBusy(`terminal-inspect:${terminal.id}`);setError("");try{const result=await request(`/api/platform/companies/${terminalManager.company.id}/stores/${terminalManager.store.id}/installation-terminals/${terminal.id}/inspect`,{method:"POST",body:"{}"});window.open(`${window.location.origin}${result.inspectionPath}`,"_blank","noopener,noreferrer")}catch(err){setError(err.message)}finally{setBusy("")}};
  const saveTerminalDeviceRouting=async event=>{
    event.preventDefault();setBusy("device-routing");setError("");
    const values=Object.fromEntries(new FormData(event.currentTarget)),terminalPos=String(values.terminalPos||"").toUpperCase();
    try{const mapping=buildDeviceRoutingUpdate(terminalManager.routing||{},values);await request(`/api/platform/companies/${terminalManager.company.id}/stores/${terminalManager.store.id}/device-routing`,{method:"PUT",body:JSON.stringify(mapping)});await refreshTerminals();setRoutingTerminalPos(terminalPos);setMessage(`Αποθηκεύτηκε η αντιστοίχιση ταμειακής / EFTPOS για ${terminalPos}.`)}catch(err){setError(err.message)}finally{setBusy("")}
  };
  const copyActivation=async()=>{try{await navigator.clipboard.writeText(terminalManager.activationUrl);setMessage(`Το link εγκατάστασης για ${terminalManager.activationTerminal} αντιγράφηκε.`)}catch{setError("Δεν ήταν δυνατή η αντιγραφή. Αντέγραψε χειροκίνητα το link.")}};
  const copyActivationNotice=async()=>{try{await navigator.clipboard.writeText(terminalActivationNotice.activationUrl);setMessage(`Το link εγκατάστασης για ${terminalActivationNotice.terminalPos} αντιγράφηκε.`)}catch{setError("Δεν ήταν δυνατή η αντιγραφή. Αντέγραψε χειροκίνητα το link.")}};
  const openActivationOnThisPc=activationUrl=>{if(activationUrl)window.location.assign(activationUrl)};
  const openOnlineStore=async(company,store)=>{
    setBusy(`online-store:${store.id}`);setError("");
    try{const result=await request(`/api/platform/companies/${company.id}/stores/${store.id}/online-store`);setOnlineStoreManager({...result,company,store})}
    catch(err){setError(err.message)}finally{setBusy("")}
  };
  const openLabelSettings=async(company,store)=>{setBusy(`labels:${store.id}`);setError("");try{const result=await request(`/api/platform/companies/${company.id}/stores/${store.id}/label-settings`);setLabelSettingsTarget({company,store,initialSettings:result.settings})}catch(err){setError(err.message)}finally{setBusy("")}};
  const openVideoConnection=async(company,store)=>{setBusy(`video:${store.id}`);setError("");try{const result=await request(`/api/platform/companies/${company.id}/stores/${store.id}/video-connection`);setVideoConnectionManager({...result,company,store})}catch(err){setError(err.message)}finally{setBusy("")}};
  const toggleTableService=async(company,store)=>{setBusy(`tables:${store.id}`);setError("");try{const current=await request(`/api/platform/companies/${company.id}/stores/${store.id}/table-service`),next=!current.enabled;if(!window.confirm(`${next?"Ενεργοποίηση":"Απενεργοποίηση"} Ασύρματης Παραγγελιοληψίας στο ${store.name};`))return;await request(`/api/platform/companies/${company.id}/stores/${store.id}/table-service`,{method:"PUT",body:JSON.stringify({enabled:next})});setMessage(`TABLE_SERVICE · ${store.name}: ${next?"ΕΝΕΡΓΟ":"ΑΝΕΝΕΡΓΟ"}.`)}catch(err){setError(err.message)}finally{setBusy("")}};

  const expiringTrials=useMemo(()=>{
    const now=Date.now(),week=7*24*60*60*1000;
    return (data?.companies||[]).filter(row=>row.plan==="TRIAL"&&row.trialEndsAt&&new Date(row.trialEndsAt).getTime()-now<=week).length;
  },[data]);

  const loadCashReport=async(date=cashRangeFrom,twinOrigin=aiTwinOriginRef.current?.destination==="cash"?aiTwinOriginRef.current:null)=>{
    const sequence=++cashLoadSequence.current;
    setBusy("cash-report");setError("");
    try{
      const api=twinOrigin?guardTwinRequest((path,options={})=>request(path,{...options,n40Scope:twinOrigin}),()=>currentTwinOrigin(twinOrigin)):request;
      const range=cashReportPeriod({period:"CUSTOM",date,from:cashRangeFrom,to:cashRangeTo});
      const filters=withTwinScope({...range,dateBasis:"SHIFT_OPENED_CALENDAR_DAY",...(!twinOrigin&&cashStoreIds.length?{storeIds:cashStoreIds.join(",")} : {}),...(cashSessionId?{sessionId:cashSessionId}:{}),operator:cashOperator.trim(),date,fromTime:cashFromTime,toTime:cashToTime},twinOrigin);
      const result=await api(`/api/platform/cash-control/daily?${new URLSearchParams(filters)}`);
      if(sequence!==cashLoadSequence.current)return false;
      setCashReport(result);return true;
    }catch(err){if(twinOrigin)throw err;if(sequence===cashLoadSequence.current)setError(err.message);return false}
    finally{if(sequence===cashLoadSequence.current)setBusy("")}
  };
  useEffect(()=>{cashLoadSequence.current++;setCashEmailDraft(null);setBusy(value=>value==="cash-report"?"":value)},[cashStoreIds,cashRangeFrom,cashRangeTo,cashFromTime,cashToTime,cashSessionId,cashOperator]);
  const cashReportMatchesSelection=()=>{
    if(!cashReport)return false;
    try{const range=cashReportPeriod({period:"CUSTOM",date:cashRangeFrom,from:cashRangeFrom,to:cashRangeTo});
      return range.from===cashReport.from&&range.to===cashReport.to&&cashReport.fromTime===cashFromTime&&cashReport.toTime===cashToTime&&(cashReport.sessionId||"")===cashSessionId&&(cashReport.operator||"")===cashOperator.trim()&&(cashReport.storeId||"")===(scopeFor("cash")?.storeId||"")&&(cashReport.storeIds||[]).join(",")===(scopeFor("cash")?"":cashStoreIds.join(","));
    }catch{return false;}
  };
  const refreshCashReport=()=>loadCashReport(cashRangeFrom).catch(err=>setError(err.message));
  const closeCashReport=()=>{cashLoadSequence.current++;setCashEmailDraft(null);setCashReport(null);returnFromTwin("cash")};
  const openTwinDestination=async(destination,selection)=>{
    if(!TWIN_DESTINATIONS.has(destination)||aiTwinOriginRef.current)return;
    const context=resolveTwinContext(dataRef.current?.companies,selection);
    if(!context){setAiTwinNavigationError("Το επιλεγμένο κατάστημα δεν είναι διαθέσιμο. Επίλεξέ το ξανά.");return}
    const origin={companyId:selection.companyId,storeId:selection.storeId,destination};
    aiTwinOriginRef.current=origin;setAiTwinOrigin(origin);setAiTwinSelection(selection);setAiTwinNavigationError("");
    const {company,store}=context,api=guardTwinRequest((path,options={})=>request(path,{...options,n40Scope:origin}),()=>currentTwinOrigin(origin));
    try{
      if(destination==="cash"){if(!await loadCashReport(cashRangeFrom,origin))return}
      else if(destination==="video"){
        setBusy(`video:${store.id}`);
        const result=await api(`/api/platform/companies/${company.id}/stores/${store.id}/video-connection`);
        setVideoConnectionManager({...result,company,store});
      }
      else if(destination==="stock"){await openCustomer(company,store,"BACKOFFICE",origin);return}
      else if(destination==="checks")setAnalyticsResult({page:true});
      else if(destination==="payments")setShowSupplierSettlementReview(true);
      else if(destination==="bank")setShowBankLedgerReview(true);
      else if(destination==="workforce")setWorkforceTarget({company,store});
      if(currentTwinOrigin(origin)){setShowAiCommandCenter(false);setBusy("")}
    }catch(err){
      if(aiTwinOriginRef.current!==origin)return;
      clearTwinOrigin();setBusy("");setAiTwinNavigationError(err.message||"Δεν άνοιξε η οθόνη του καταστήματος.");setShowAiCommandCenter(true);
    }
  };

  const openCashEmailPreview=async(store,mode)=>{
    if(cashEmailSendInFlight.current)return;
    if(!cashReportMatchesSelection())return setError("Τα φίλτρα άλλαξαν. Πάτησε Αναζήτηση πριν από εξαγωγή ή αποστολή.");
    if(!cashReport||cashReport.from!==cashReport.to||cashReport.sessionId||cashReport.fromTime!=="00:00"||cashReport.toTime!=="23:59")return setError("Το email καλύπτει μόνο πλήρη ημερολογιακή ημέρα έναρξης.");
    const sequence=++cashLoadSequence.current,date=cashReport.from||cashReport.date,api=requestFor("cash"),origin=scopeFor("cash"),context=readBackofficeContext(localStorage).key;
    const current=()=>sequence===cashLoadSequence.current&&readBackofficeContext(localStorage).key===context&&(origin?currentTwinOrigin(origin):aiTwinOriginRef.current?.destination!=="cash");
    const key="cash-"+(mode==="owners"?"email":"preview")+":"+store.storeId;
    const previewRequest={};
    cashEmailPreviewRequest.current=previewRequest;
    setCashEmailDraft(null);setBusy(key);setError("");setMessage("");
    try{
      const preview=await api("/api/platform/cash-control/stores/"+store.storeId+"/email-preview?date="+date+"&dateBasis=SHIFT_OPENED_CALENDAR_DAY"+(mode==="self"?"&mode=self":""),{signal:AbortSignal.timeout(30000)});
      if(!current())return;
      if(preview.storeId!==store.storeId||preview.date!==date||typeof preview.text!=="string"||!preview.text||!/^[a-f0-9]{64}$/.test(preview.reportHash)||!String(preview.generation).match(/^(0|[1-9][0-9]{0,18})$/)||!Array.isArray(preview.rows)||!Array.isArray(preview.recipients)||preview.recipients.some(recipient=>typeof recipient!=="string"))throw new Error("Ανανέωσε την προεπισκόπηση της αναφοράς.");
      if(mode==="self"&&(typeof preview.personalRecipient!=="string"||!preview.personalRecipient))throw new Error("Δεν βρέθηκε παραλήπτης προσωπικής δοκιμής.");
      const visibleSessions=new Set(cashReport.rows.filter(row=>row.storeId===store.storeId).map(row=>row.sessionId));
      if(preview.rows.length!==visibleSessions.size||preview.rows.some(row=>!visibleSessions.has(row.sessionId))){
        throw new Error("Η αναφορά email περιλαμβάνει διαφορετικές βάρδιες από την αναζήτηση. Ανανέωσε τα αποτελέσματα.");
      }
      setCashEmailDraft({...preview,mode,sequence,api,current,report:cashReport});
    }catch(err){
      if(current())setError(err.name==="TimeoutError"?"Η προεπισκόπηση δεν φορτώθηκε εγκαίρως. Δοκίμασε ξανά.":err.message);
    }finally{
      if(cashEmailPreviewRequest.current===previewRequest){
        cashEmailPreviewRequest.current=null;
        setBusy(value=>value===key?"":value);
      }
    }
  };
  const previewAndSendCashReport=store=>openCashEmailPreview(store,"owners");
  const sendCashPreviewToMe=store=>openCashEmailPreview(store,"self");
  const cancelCashEmailPreview=()=>{if(cashEmailSendInFlight.current)return;cashLoadSequence.current++;setCashEmailDraft(null)};

  const confirmCashEmail=async comment=>{
    const draft=cashEmailDraft;
    if(!draft||cashEmailSendInFlight.current||draft.attempted)return;
    if(!draft.current()||draft.report!==cashReport||!cashReportMatchesSelection()||!cashReport||cashReport.from!==draft.date||cashReport.to!==draft.date||!(cashReport.stores||[]).some(store=>store.storeId===draft.storeId)){
      setCashEmailDraft(null);setError("Τα δεδομένα ή τα φίλτρα άλλαξαν. Άνοιξε νέα προεπισκόπηση.");return;
    }
    if(draft.mode==="owners"&&(draft.readyToSend!==true||!draft.rows.length||!draft.recipients.length))return;
    cashEmailSendInFlight.current=true;draft.attempted=true;setCashEmailSending(true);
    const key="cash-email-send:"+draft.storeId;
    setBusy(key);setError("");setMessage("");
    try{
      const route=draft.mode==="owners"?"send-email":"send-preview";
      const sent=await draft.api("/api/platform/cash-control/stores/"+draft.storeId+"/"+route,{method:"POST",body:JSON.stringify({date:draft.date,dateBasis:"SHIFT_OPENED_CALENDAR_DAY",comment,reportHash:draft.reportHash,generation:draft.generation,expectedRecipient:draft.mode==="self"?draft.personalRecipient:undefined})});
      if(!draft.current())return;
      setCashEmailDraft(null);
      setMessage(draft.mode==="owners"?"Η αναφορά του "+draft.storeName+" στάλθηκε σε: "+sent.recipients.join(", ")+".":"Η δοκιμαστική αναφορά στάλθηκε μόνο στο "+sent.recipients.join(", ")+".");
    }catch(err){if(draft.current()){setCashEmailDraft(null);setError(err.message)}}
    finally{cashEmailSendInFlight.current=false;setCashEmailSending(false);setBusy(value=>value===key?"":value)}
  };

  const downloadShortages=async store=>{
    if(!cashReportMatchesSelection())return setError("Τα φίλτρα άλλαξαν. Πάτησε Αναζήτηση πριν από εξαγωγή ή αποστολή.");
    const key=`cash-export:${store?.storeId||"all"}`;setBusy(key);setError("");
    try{
      if(cashReport?.sessionId)throw new Error("Το Excel ελλειμμάτων αφορά ολόκληρη περίοδο, όχι μεμονωμένη βάρδια.");
      const query=new URLSearchParams({from:cashReport.from||cashReport.date,to:cashReport.to||cashReport.date,fromTime:cashReport.fromTime,toTime:cashReport.toTime,dateBasis:cashReport.dateBasis,...(scopeFor("cash")?{companyId:scopeFor("cash").companyId,storeId:scopeFor("cash").storeId}:store?{storeId:store.storeId}:cashReport.storeIds?.length?{storeIds:cashReport.storeIds.join(",")}:{}),...(cashReport.operator?{operator:cashReport.operator}:{})});
      const result=await requestFor("cash")(`/api/platform/cash-control/shortages?${query}`);
      const cell=value=>`"${String(value??"").replaceAll('"','""')}"`;
      const lines=[["Ημερομηνία","Άνοιγμα","Κλείσιμο","Εταιρεία","Κατάστημα","POS","Βάρδια","Χειριστής","Έλλειμμα","Διαφορά POS–EFTPOS"],...result.rows.map(row=>[row.date,athensTime(row.openedAt),athensTime(row.closedAt),row.companyName,row.storeName,row.terminalPos||"MAIN",row.shiftLabel,row.openedByName||"—",row.shortage.toFixed(2),row.cardVariance?.toFixed(2)])];
      const blob=new Blob(["\ufeff"+lines.map(line=>line.map(cell).join(";")).join("\n")],{type:"text/csv;charset=utf-8"});
      const link=document.createElement("a");link.href=URL.createObjectURL(blob);link.download=`Ελλείμματα_${store?.storeName||(scopeFor("cash")?twinContext?.store.name:"Όλα-τα-καταστήματα")}_${cashReport.from}_${cashReport.to}.csv`;document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(link.href);
      setMessage(`Το αρχείο ελλειμμάτων δημιουργήθηκε (${result.rows.length} εγγραφές · ${result.totalShortage.toFixed(2)} €).`);
    }catch(err){setError(err.message)}finally{setBusy("")}
  };

  if(!user)return <PlatformSecureLogin onLogin={setUser}/>;

  const remoteSupportId=new URLSearchParams(window.location.search).get("remoteSupport");
  if(remoteSupportId&&/^[a-f0-9-]{36}$/.test(remoteSupportId))return <AttendedRemoteController id={remoteSupportId} request={request}/>;
  return <div className="platform-shell platform-organized">
    <header className="platform-header">
      <div className="platform-brand"><div className="platform-logo">MW</div><div><b>MyWorkStation Platform Admin</b><span>Κεντρική εμπορική διαχείριση</span></div></div>
      <div className="platform-user"><div><small>Ιδιοκτήτης πλατφόρμας</small><b>{user.fullName}</b></div><ScreenRecorderWindowLauncher/><button onClick={()=>setShowSecurity(true)}><ShieldCheck/>Ασφάλεια</button><button onClick={()=>logout()}><LogOut/>Έξοδος</button></div>
    </header>
    <main className="platform-main">
      <nav className="platform-sidebar" aria-label="Κεντρική πλοήγηση">
        <button className={homeSection==="customers"?"active":""} aria-current={homeSection==="customers"?"page":undefined} onClick={()=>setHomeSection("customers")}><Users/>Πελάτες</button>
        <button onClick={()=>setShowInstallationCenter(true)}><Monitor/>Εγκαταστάσεις</button>
        <button className={homeSection==="finance"?"active":""} aria-current={homeSection==="finance"?"page":undefined} onClick={()=>setHomeSection("finance")}><WalletCards/>Οικονομικά & Έλεγχοι</button>
        <button className={homeSection==="tools"?"active":""} aria-current={homeSection==="tools"?"page":undefined} onClick={()=>setHomeSection("tools")}><LayoutDashboard/>Εργαλεία</button>
        <button onClick={()=>setShowAssistantPage(true)}><MessageCircle/>Βοηθός</button>
        <button onClick={()=>setShowSecurity(true)}><ShieldCheck/>Ασφάλεια</button>
      </nav>
      <div className="platform-home-content">
      <div className="platform-title"><div><span>MYWORKSTATION</span><h1>Πελάτες και εγκαταστάσεις</h1></div><div className="platform-action-utility"><button className="secondary" onClick={load} disabled={loading}><RefreshCw/>Ανανέωση</button></div></div>
      <div className="platform-title-actions"><button onClick={()=>setShowNew(true)}><Plus/>Νέος πελάτης</button></div>
      <section className="platform-home-launchers" hidden={homeSection!=="tools"} aria-label="Εργαλεία"><h2>Εργαλεία</h2><LykovrysiCoffeeTransfer request={request}/><PurchasePackRepairPanel request={request}/><div className="platform-action-group"><button onClick={()=>setShowAssistantPage(true)}><MessageCircle/>Βοηθός</button><button className="ai-command-launch" onClick={()=>setShowAiCommandCenter(true)}><BrainCircuit/>AI Command Center</button><button onClick={()=>setShowInstallationCenter(true)}><Monitor/>Εγκατάσταση</button><button onClick={()=>{const company=(data?.companies||[]).find(item=>item.active&&item.stores?.length===1);if(company)setWorkforceTarget({company,store:company.stores[0]});else setError("Επίλεξε πρώτα εταιρεία με ένα κατάστημα από τις Εγκαταστάσεις.")}}><UsersRound/>Προσωπικό & Πρόγραμμα</button><button onClick={()=>setShowPosDesigner(true)}><LayoutTemplate/>Σχεδιαστής POS</button><button type="button" onClick={()=>setShowInvoicePass(true)}>InvoicePass · Καταστήματα και κωδικοί</button><button type="button" onClick={()=>setShowOnlineRadioCenter(true)}>📻 Online Ράδιο · Διαχείριση</button><button type="button" onClick={()=>setShowCustomerDemos(true)}>Demo πελατών · Προετοιμασία</button><a href="/platform-admin/n40-audit" target="_blank" rel="noopener noreferrer">Νο40 · Εικονικός χρήστης Backoffice / έλεγχοι ανάγνωσης</a></div></section>
      <section className="platform-home-launchers" hidden={homeSection!=="finance"} aria-label="Οικονομικά και έλεγχοι"><h2>Οικονομικά & Έλεγχοι</h2><div className="platform-action-group"><button className="secondary" onClick={()=>loadCashReport()} disabled={busy==="cash-report"}><WalletCards/>Ταμεία</button><button className="secondary" onClick={()=>setShowSupplierSettlementReview(true)}><ShieldCheck/>Πληρωμές</button><button className="secondary" onClick={()=>setShowOtherExpenseReview(true)}><WalletCards/>Έξοδα</button><button className="secondary" onClick={()=>setShowBankLedgerReview(true)}><WalletCards/>Τράπεζα</button><button className="secondary" onClick={()=>setShowChatChooser(true)}><MessageCircle/>Chat</button><button className="secondary" onClick={()=>setShowInternetSearch(true)}><Globe2/>Αναζήτηση Internet</button><button className="secondary" onClick={()=>setShowEventsCenter(true)}><ShieldCheck/>Συμβάντα</button><button className="secondary" onClick={()=>setAnalyticsResult({page:true})}><AlertTriangle/>Κέντρο Ελέγχων</button><button className="secondary" onClick={()=>setShowFiscalDryRun(true)}><ShieldCheck/>Fiscal DRY RUN</button></div></section>
      <AiCreditAlert request={request} onOpenSettings={()=>setShowAiCommandCenter(true)}/>
      <button type="button" onClick={()=>setShowAiOwnerWallet(true)}>Υπόλοιπα AI πελατών</button>
      <button type="button" onClick={()=>setShowAiModelTest(true)}>Δοκιμή μοντέλου AI</button>
      {error&&<div className="platform-alert error">{error}</div>}
      {message&&<div className="platform-alert success">{message}</div>}
      {terminalActivationNotice&&<div className="terminal-created-notice"><button type="button" className="terminal-created-close" onClick={()=>setTerminalActivationNotice(null)}><X/></button><b>Το {terminalActivationNotice.terminalPos} δημιουργήθηκε</b><span>Το παράθυρο δημιουργίας έκλεισε. Το link ισχύει 24 ώρες και χρησιμοποιείται μία φορά.</span><input value={terminalActivationNotice.activationUrl} readOnly/><button type="button" onClick={copyActivationNotice}><Copy/> Αντιγραφή link εγκατάστασης</button><button type="button" onClick={()=>openActivationOnThisPc(terminalActivationNotice.activationUrl)}><ExternalLink/> Άνοιγμα σε αυτό το PC</button></div>}
      <div className="platform-stats">
        <article><Building2/><div><span>Εταιρείες</span><strong>{data?.stats?.companies||0}</strong><small>{data?.stats?.activeCompanies||0} ενεργές</small></div></article>
        <article><Store/><div><span>Καταστήματα</span><strong>{data?.stats?.stores||0}</strong><small>Σε όλη την πλατφόρμα</small></div></article>
        <article><Users/><div><span>Χρήστες</span><strong>{data?.stats?.users||0}</strong><small>{data?.stats?.employees||0} εργαζόμενοι</small></div></article>
        <article><UsersRound/><div><span>Δοκιμές</span><strong>{data?.stats?.trialCompanies||0}</strong><small>{expiringTrials} λήγουν σύντομα</small></div></article>
        <article className={`backup-monitor-stat ${backupMonitor?.configured?(backupMonitor?.status?.toLowerCase()||"pending"):"pending"}`} data-backup-monitoring="true"><DatabaseBackup/><div><span>Ημερήσιο backup 03:00</span><strong>{!backupMonitor?.configured?"ΡΥΘΜΙΣΗ":backupMonitor?.status==="OK"?"OK":backupMonitor?.status==="FAILED"?"FAIL":backupMonitor?.status==="OVERDUE"?"ΑΡΓΕΙ":"—"}</strong><small>{backupMonitor?.lastSuccess?`Τελευταίο ${new Date(backupMonitor.lastSuccess.completedAt||backupMonitor.lastSuccess.startedAt).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false})}`:backupMonitor?.configured?"Αναμονή πρώτου cron run":"Απαιτείται εξωτερική ρύθμιση"}</small></div></article>
      </div>
      <div hidden={homeSection!=="customers"}><PlatformCompanyWorkspace companies={data?.companies||[]} owners={owners} loading={loading} onNewOwnerCompany={setNewOwnerCompany} onCompanySelectionChange={cancelStorePanelLoad} renderManagement={company=><>
            <p className="platform-detail-owner"><b>{company.owner?.fullName||"Δεν έχει οριστεί ιδιοκτήτης"}</b><br/>{company.owner?.email||"—"}<br/><small>{company.city||"Χωρίς πόλη"} · {company.userCount??0} χρήστες · {company.employeeCount??0} εργαζόμενοι<br/>Δημιουργήθηκε {when(company.createdAt)}</small></p>
            <div className="platform-management-primary"><button className="secondary" onClick={()=>setCompanyIdentityEdit(company)}><Building2/>Στοιχεία εταιρείας</button><button className="secondary" onClick={()=>setStoreCompany(company)}><Store/>Καταστήματα</button><button className="secondary" onClick={()=>company.stores.length===1?openTerminals(company,company.stores[0]):setStoreCompany(company)} disabled={Boolean(busy&&company.stores.some(store=>busy===`terminals:${store.id}`))}><Monitor/>Τερματικά</button></div>
            <details className="platform-management-more"><summary>Συνδρομή και πρόσθετες ενέργειες</summary>
            <div className="platform-company-plan"><label>Πακέτο<select value={company.plan} onChange={e=>updateCompany(company.id,{plan:e.target.value},`Το πακέτο του ${company.name} ενημερώθηκε.`)} disabled={busy===company.id}>{plans.map(plan=><option value={plan} key={plan}>{planLabels[plan]}</option>)}</select></label><small>{company.plan==="TRIAL"?`Λήξη δοκιμής: ${when(company.trialEndsAt)}`:"Χωρίς ημερομηνία λήξης"}</small></div>
            <div className="platform-company-actions platform-management-actions">
              {company.stores.length===1&&<button className="secondary" onClick={()=>checkReadiness(company,company.stores[0])} disabled={busy===`readiness:${company.stores[0].id}`}><ShieldCheck/>{busy===`readiness:${company.stores[0].id}`?"Έλεγχος…":"Ετοιμότητα"}</button>}
              <button className="secondary" onClick={()=>setOwnerCompany(company)} disabled={Boolean(company.owner&&owners.some(owner=>owner.id===company.owner.id&&owner.companyId!==company.id))}><Users/>{company.owner?"Στοιχεία ιδιοκτήτη":"Ορισμός ιδιοκτήτη"}</button>
              <button className="secondary" onClick={()=>setResetCompany(company)} disabled={!company.owner||owners.some(owner=>owner.id===company.owner.id&&owner.companyId!==company.id)}><KeyRound/>Νέος κωδικός</button>
              <button className={company.active?"danger":"activate"} onClick={()=>updateCompany(company.id,{active:!company.active},company.active?`Ο πελάτης ${company.name} απενεργοποιήθηκε.`:`Ο πελάτης ${company.name} ενεργοποιήθηκε.`)} disabled={busy===company.id}>{company.active?"Απενεργοποίηση":"Ενεργοποίηση"}</button>
              {company.name==="KAT TEST"&&<button className="danger" onClick={()=>setDeleteCompany(company)} disabled={Boolean(busy)}><Trash2/>Οριστική διαγραφή</button>}
            </div>{owners.filter(owner=>owner.companyIds?.includes(company.id)).map(owner=><button className="secondary" key={owner.id} onClick={()=>setNewOwnerCompany(owner)}><Plus/>Νέα εταιρεία για {owner.fullName}</button>)}</details></>}/></div>

      </div>
    </main>

    {showSecurity&&<div className="platform-modal"><section className="platform-security-dialog"><button type="button" className="modal-close" onClick={()=>setShowSecurity(false)}><X/></button><h2>Ασφάλεια Platform Admin</h2><p>Έλεγχος δύο βημάτων, συνδεδεμένες συσκευές και ιστορικό εισόδων.</p><PlatformSecurityPanel request={request} onCurrentRevoked={()=>clearSession()}/></section></div>}
    {showPosDesigner&&<PosDesignerPanel request={request} onClose={()=>setShowPosDesigner(false)}/>}
    {showCustomerDemos&&<CustomerDemoCenter request={request} onClose={()=>setShowCustomerDemos(false)}/>}
    {cashReport&&<div className="platform-modal"><section className="platform-security-dialog cash-report-dialog">
      <button type="button" className="modal-close" onClick={closeCashReport}><X/></button>
      <h2>Αυτόματος Έλεγχος Ταμείων</h2><p>Κάθε κατάστημα ξεχωριστά · ανά ημέρα, POS και βάρδια</p>
      <form className="cash-report-search" onSubmit={event=>{event.preventDefault();refreshCashReport()}}>
        {scopeFor("cash")?<p>Κατάστημα: {twinContext?.store.name||"Μη διαθέσιμο κατάστημα"}</p>:<details>
          <summary>{cashStoreIds.length?`Καταστήματα (${cashStoreIds.length})`:"Όλα τα καταστήματα"}</summary>
          <div className="cash-report-stores">
            <button type="button" className="secondary" onClick={()=>{setCashStoreIds([]);setCashSessionId("")}}>Όλα τα καταστήματα</button>
            {(data?.companies||[]).flatMap(company=>company.stores.map(store=><label key={store.id}>
              <input type="checkbox" checked={cashStoreIds.includes(store.id)} onChange={event=>{
                const checked=event.target.checked;
                setCashStoreIds(ids=>checked?[...ids,store.id]:ids.filter(id=>id!==store.id));
                setCashSessionId("");
              }}/>{store.name}
            </label>))}
          </div>
        </details>}
        <div className="cash-report-filters">
          <label>Ημερομηνία από<input type="date" required value={cashRangeFrom} onChange={event=>{setCashRangeFrom(event.target.value);setCashSessionId("")}}/></label>
          <label>Ημερομηνία έως<input type="date" required value={cashRangeTo} onChange={event=>{setCashRangeTo(event.target.value);setCashSessionId("")}}/></label>
          <label>Ώρα από<input type="time" required value={cashFromTime} onChange={event=>setCashFromTime(event.target.value)}/></label>
          <label>Ώρα έως<input type="time" required value={cashToTime} onChange={event=>setCashToTime(event.target.value)}/></label>
          <button type="submit" disabled={busy==="cash-report"}><RefreshCw/>Αναζήτηση</button>
        </div>
        <details><summary>Περισσότερα φίλτρα</summary><div className="cash-report-filters"><label>Βάρδια<select value={cashSessionId} onChange={event=>setCashSessionId(event.target.value)}><option value="">Όλες οι βάρδιες περιόδου</option>{cashReport.rows.map(row=><option key={row.sessionId} value={row.sessionId}>{row.openedByName} · {cashReportRowDay(row.openedAt)} · {row.terminalPos}</option>)}</select></label><label>Χειριστής<input value={cashOperator} onChange={event=>setCashOperator(event.target.value)} placeholder="Όλοι οι χειριστές"/></label></div></details>
      </form>
      <div className="cash-report-filters"><button type="button" className="secondary" disabled={!cashReportMatchesSelection()} onClick={()=>window.print()}><Printer/>Εκτύπωση αναφοράς</button><button type="button" className="secondary" aria-label="Αρχικά ελλείμματα περιόδου (CSV)" title="Αρχικές διαφορές πριν από τους επανυπολογισμούς (CSV)" onClick={()=>downloadShortages()} disabled={busy==="cash-export:all"}><Download/>{busy==="cash-export:all"?"Δημιουργία…":scopeFor("cash")?"Excel ελλειμμάτων καταστήματος":"Excel ελλειμμάτων όλων"}</button></div>
      <p role="status">{!cashReportMatchesSelection()&&"Τα φίλτρα άλλαξαν — πάτησε Αναζήτηση. "}Εμφανιζόμενη περίοδος: {cashReport.from||cashReport.date} έως {cashReport.to||cashReport.date} · {cashReport.fromTime}–{cashReport.toTime}. Βάσει έναρξης βάρδιας.</p><div className="cash-report-totals"><span>Βάρδιες <b>{cashReport.totals.shifts}</b></span>{cashReport.totals.awaitingCount>0&&<span>Εκκρεμείς καταμετρήσεις <b>{cashReport.totals.awaitingCount}</b></span>}<span>Συνολικό έλλειμμα <b>{cashMoney(cashReport.totals.shortage)}</b></span><span>Πλεόνασμα <b>{cashMoney(cashReport.totals.surplus)}</b></span><span>Καθαρή διαφορά <b className={cashReport.totals.variance===null?"":Math.abs(cashReport.totals.variance)>.009?"bad":"ok"}>{cashMoney(cashReport.totals.variance)}</b></span><span>POS–EFTPOS <b>{cashMoney(cashReport.totals.cardVariance)}</b></span><span>Χωρίς παραστατικό <b>{cashReport.totals.expensesWithoutDocument}</b></span></div>
      {(scopeFor("cash")?scopeFor("cash").storeId:cashStoreId)&&<CashPaperReadingPanel api={requestFor("cash")} storeId={scopeFor("cash")?scopeFor("cash").storeId:cashStoreId}/>}
      {(scopeFor("cash")?scopeFor("cash").storeId:cashStoreId)&&<CashReconciliationPanel api={requestFor("cash")} storeId={scopeFor("cash")?scopeFor("cash").storeId:cashStoreId} from={cashReport.from||cashReport.date} to={cashReport.to||cashReport.date}/>}
      <div className="cash-store-summaries">{(cashReport.stores||[]).map(store=><article key={store.storeId}><small>{store.companyName}</small><h3>{store.storeName}</h3><span>Βάρδιες <b>{store.shifts}</b></span><span>Έλλειμμα <b className="bad">{cashMoney(store.shortage)}</b></span><span>Πλεόνασμα <b className="ok">{cashMoney(store.surplus)}</b></span><span>POS–EFTPOS <b>{cashMoney(store.cardVariance)}</b></span><span>Χωρίς παραστατικό <b>{store.expensesWithoutDocument}</b></span><button type="button" className="secondary" onClick={()=>sendCashPreviewToMe(store)} disabled={busy===`cash-preview:${store.storeId}`}><Send/>{busy===`cash-preview:${store.storeId}`?"Αποστολή…":"Δοκιμή στο email μου"}</button><button type="button" onClick={()=>previewAndSendCashReport(store)} disabled={busy===`cash-email:${store.storeId}`}><Send/>{busy===`cash-email:${store.storeId}`?"Φόρτωση προεπισκόπησης…":"Προεπισκόπηση & email ιδιοκτητών"}</button><button type="button" className="secondary" aria-label="Αρχικά ελλείμματα καταστήματος (CSV)" title="Αρχικές διαφορές πριν από τους επανυπολογισμούς (CSV)" onClick={()=>downloadShortages(store)} disabled={busy===`cash-export:${store.storeId}`}><Download/>{busy===`cash-export:${store.storeId}`?"Δημιουργία…":"Excel ελλειμμάτων"}</button></article>)}</div>
      {cashReport.rows.length>0&&<section className="site-style-cash-reports">{(cashReport.stores||[]).map(store=>{const rows=cashReport.rows.filter(row=>row.storeId===store.storeId);const suspicious=rows.flatMap(row=>(row.investigation?.findings||[]).map(finding=>({row,finding})));const finalText=store.awaitingCount>0?"Εκκρεμεί φυσική καταμέτρηση":store.variance<-.009?`Έλλειμμα ${cashMoney(Math.abs(store.variance))}`:store.variance>.009?`Πλεόνασμα ${cashMoney(store.variance)}`:"Χωρίς διαφορά";return <article className="site-style-store-report" key={`site-report:${store.storeId}`}>
        <div className="site-result-head"><div><span className="result-ok">✓</span><div><h3>{rows.every(row=>row.investigation?.completed===true)?"Ο έλεγχος των βαρδιών ολοκληρώθηκε":"Προσωρινό αποτέλεσμα — εκκρεμούν έλεγχοι"}</h3><p>{store.storeName} · αναλύθηκαν {rows.length} βάρδιες</p></div></div><span className="badge positive">Πραγματική ανάλυση</span></div>
        <div className="site-shift-table"><table><thead><tr><th>Ημερομηνία</th><th>Όνομα</th><th>Ώρες</th><th>Διαφορά</th><th>POS / EFTPOS</th><th>Αποτέλεσμα</th></tr></thead><tbody>{rows.map(row=>{const report=cashWrittenReport(row);return <tr className={report.alert?"sos-table-row":""} key={`site-row:${row.sessionId}`}><td>{cashReportDateLabel(cashReportRowDay(row.openedAt))}</td><td><strong>{row.openedByName||"Χωρίς όνομα"}</strong></td><td>{athensTime(row.openedAt)}–{athensTime(row.closedAt)}<small>{row.shiftLabel||"Βάρδια"} · {row.terminalPos||"MAIN"}</small></td><td className={row.variance<-.009?"negative":row.variance>.009?"positive":""}>{cashMoney(row.variance)}</td><td>{cashMoney(row.cardVariance)}</td><td>{report.alert&&<span className="sos-badge">SOS</span>}{cashShiftResult(row)}</td></tr>})}</tbody></table></div>
        <div className="site-written-report"><div className="site-written-head"><div><p>ΠΡΟΣΩΡΙΝΗ ΑΝΑΦΟΡΑ ΕΛΕΓΧΟΥ</p><h3>Συνολική αναφορά ελέγχου ταμείου</h3></div><button type="button" className="secondary" onClick={()=>navigator.clipboard.writeText([`${store.storeName} — ${cashReport.from||cashReport.date} έως ${cashReport.to||cashReport.date}`,`Βάρδιες: ${rows.length}`,`Συνολικό έλλειμμα: ${cashMoney(store.shortage)}`,`Πλεόνασμα: ${cashMoney(store.surplus)}`,`POS–EFTPOS: ${cashMoney(store.cardVariance)}`,...suspicious.map(({finding})=>cashFindingLabel(finding)),...rows.map(cashReviewBalanceLabel).filter(Boolean),...rows.flatMap(row=>cashChatEvidenceLines(row.investigation?.reviewEvidence)),`Προσωρινό καθαρό αποτέλεσμα — εκκρεμεί ολοκληρωμένος έλεγχος: ${finalText}`].join("\n"))}>Αντιγραφή συνολικής αναφοράς</button></div>
          <p className="site-overall-text">{store.storeName} — {cashReport.from||cashReport.date} έως {cashReport.to||cashReport.date}. Φορτώθηκαν {rows.length} βάρδιες και τα διαθέσιμα στοιχεία ελέγχου. Οι αρχικές διαφορές παραμένουν αμετάβλητες. Εκκρεμούν έλεγχος όλων των γραμμών πώλησης, συνέχεια εκτός περιόδου και ταυτοποίηση παραλήπτη ιδιοκτήτη. Συνολικό έλλειμμα {cashMoney(store.shortage)}, πλεόνασμα {cashMoney(store.surplus)} και καθαρή διαφορά {cashMoney(store.variance)}.</p>
          <CashShiftAnalysis reportIdentity={cashReport}>
          <h4>Ανάλυση ανά βάρδια</h4>{rows.map(row=>{const report=cashWrittenReport(row);return <article className={report.alert?"site-shift-note sos-note":"site-shift-note"} key={`note:${row.sessionId}`}><div><span>{cashReportDateLabel(cashReportRowDay(row.openedAt))}</span><strong>{row.openedByName||"Χωρίς όνομα"}</strong><small>{row.shiftLabel||"Βάρδια"} · {athensTime(row.openedAt)}–{athensTime(row.closedAt)}</small></div><div>{row.investigation?.reviewBalance&&<p>{cashReviewBalanceLabel(row)}</p>}{(row.investigation?.confirmedExplanations||[]).map(review=><p key={`explanation:${review.id}`}>Επιβεβαιωμένη εξήγηση · {cashEventTime(review.createdAt)} · {review.actorName||"—"} · {cashMoney(review.amount)} · {review.note}</p>)}{(row.investigation?.unassignedAuditEvents||[]).length>0&&<details><summary>Συμβάντα χωρίς ασφαλή σύνδεση με τη βάρδια ({row.investigation.unassignedAuditEvents.length})</summary>{row.investigation.unassignedAuditEvents.map((event,index)=><p key={`unassigned:${index}`}>{cashEventTime(event.createdAt)} · {event.actionType||event.eventType||"Συμβάν"} · απόδειξη {event.saleId||event.details?.saleId||"άγνωστη"} · αρχική {event.relatedSaleId||event.details?.originalSaleId||"άγνωστη"} · {event.actorName||"χωρίς όνομα"}. Δεν χρησιμοποιείται ως εξήγηση διαφοράς.</p>)}</details>}{row.investigation?.reviewEvidence&&<><p>Κάλυψη πωλήσεων: {{LINKED_POS_SCOPE:"Έλεγχος συνδεδεμένων πωλήσεων POS",LIMITED:"Ελλιπή στοιχεία ή υπέρβαση ορίου",UNAVAILABLE:"Μη διαθέσιμη πηγή"}[row.investigation.reviewEvidence.salesStatus]||"Άγνωστη"} · συνδεδεμένες αποδείξεις: {row.investigation.reviewEvidence.checkedSales??"άγνωστο"} · παράθυρο νέου ελέγχου διαδοχικών πωλήσεων {row.investigation.reviewEvidence.duplicateWindowSeconds??"άγνωστο"}″. Συνέχεια βαρδιών: {{CONTEXT_AVAILABLE:"Διαθέσιμο πλαίσιο",AWAITING_NEXT_SHIFTS:"Αναμονή επόμενων βαρδιών",UNAVAILABLE:"Μη διαθέσιμη πηγή"}[row.investigation.reviewEvidence.chainStatus]||"Άγνωστη"}. Ο πλήρης έλεγχος παραμένει προσωρινός.</p>{row.investigation.reviewEvidence.context.filter(c=>c.contextOnly).map(c=><p key={c.sessionId}>Πλαίσιο ίδιας αλυσίδας · {cashEventTime(c.openedAt)}–{cashEventTime(c.closedAt)} · {c.operator||"—"} · {c.terminalPos} · {c.sessionId} · αρχική διαφορά {c.variance==null?"άγνωστη":cashMoney(c.variance)}{!c.closedAt?" · ανοικτή βάρδια":""}</p>)}</>}{cashChatEvidenceLines(row.investigation?.reviewEvidence).map((line,index)=><p key={`chat-evidence:${row.sessionId}:${index}`}>{line}</p>)}{report.paragraphs.map((line,index)=><p key={`line:${row.sessionId}:${index}`}>{report.alert&&index===0&&<strong>SOS — </strong>}{line}</p>)}</div></article>})}
          </CashShiftAnalysis>
          <div className="site-report-total"><span>Τελικό αποτέλεσμα καταστήματος — προσωρινό έως ολοκλήρωση ελέγχων</span><strong>{finalText}</strong></div>
        </div><p className="site-explanation">Ελλείμματα: {cashMoney(store.shortage)} · Πλεονάσματα: {cashMoney(store.surplus)}. Οι κανονικές κινήσεις δεν εμφανίζονται· εμφανίζονται μόνο τα περίεργα συμβάντα με την ακριβή ώρα.</p>
      </article>})}</section>}
    </section></div>}
    {cashEmailDraft&&cashReport&&<CashEmailPreviewDialog key={cashEmailDraft.sequence} draft={cashEmailDraft} selfEmail={cashEmailDraft.personalRecipient} stale={!cashEmailDraft.current()||cashEmailDraft.report!==cashReport||!cashReportMatchesSelection()} busy={cashEmailSending} onCancel={cancelCashEmailPreview} onSend={confirmCashEmail}/>}

    {newOwnerCompany&&<div className="platform-modal"><form onSubmit={createOwnerCompany}><button type="button" className="modal-close" onClick={()=>setNewOwnerCompany(null)}><X/></button><h2>Νέα εταιρεία για {newOwnerCompany.fullName}</h2><p>Ξεχωριστό ΑΦΜ, κατάστημα και δεδομένα με την υπάρχουσα σύνδεση ιδιοκτήτη.</p><div className="platform-form-grid"><label>Επωνυμία εταιρείας<input name="companyName" required/></label><label>ΑΦΜ<input name="taxId" minLength="9" required/></label><label>Πόλη<input name="city"/></label><label>Τηλέφωνο<input name="phone"/></label><label>Email εταιρείας<input name="companyEmail" type="email"/></label><label>Πακέτο<select name="plan" defaultValue="TRIAL">{plans.map(plan=><option value={plan} key={plan}>{planLabels[plan]}</option>)}</select></label><label>Ημέρες δοκιμής<input name="trialDays" type="number" min="1" max="365" defaultValue="14"/></label><label>Πρώτο κατάστημα<input name="storeName" required/></label><label>Πόλη καταστήματος<input name="storeCity"/></label></div><div className="platform-form-actions"><button type="button" className="secondary" onClick={()=>setNewOwnerCompany(null)}>Ακύρωση</button><button disabled={busy==="owner-company-create"}>{busy==="owner-company-create"?"Δημιουργία…":"Δημιουργία εταιρείας"}</button></div></form></div>}
    {companyIdentityEdit&&<CompanyIdentityEditor key={companyIdentityEdit.id} company={companyIdentityEdit} request={request} onClose={()=>setCompanyIdentityEdit(null)} onSaved={()=>{setCompanyIdentityEdit(null);setMessage("Τα στοιχεία της υπάρχουσας εταιρείας αποθηκεύτηκαν.");load()}}/>}
    {showNew&&<div className="platform-modal"><form onSubmit={createCompany}><button type="button" className="modal-close" onClick={()=>setShowNew(false)}><X/></button><h2>Νέος εμπορικός πελάτης</h2><p>Δημιουργούνται εταιρεία, ιδιοκτήτης και πρώτο κατάστημα.</p><div className="platform-form-grid"><label>Επωνυμία εταιρείας<input name="companyName" required/></label><label>ΑΦΜ<input name="taxId"/></label><label>Πόλη<input name="city"/></label><label>Τηλέφωνο<input name="phone"/></label><label>Email εταιρείας<input name="companyEmail" type="email"/></label><label>Πακέτο<select name="plan" defaultValue="TRIAL">{plans.map(plan=><option value={plan} key={plan}>{planLabels[plan]}</option>)}</select></label><label>Ημέρες δοκιμής<input name="trialDays" type="number" min="1" max="365" defaultValue="14"/></label><div></div><label>Ονοματεπώνυμο ιδιοκτήτη<input name="ownerFullName" required/></label><label>Email ιδιοκτήτη<input name="ownerEmail" type="email" required/></label><label>Προσωρινός κωδικός<input name="temporaryPassword" type="password" minLength="8" required/></label><div></div><label>Πρώτο κατάστημα<input name="storeName" required/></label><label>Πόλη καταστήματος<input name="storeCity"/></label></div><div className="platform-form-actions"><button type="button" className="secondary" onClick={()=>setShowNew(false)}>Ακύρωση</button><button disabled={busy==="create"}>{busy==="create"?"Δημιουργία…":"Δημιουργία πελάτη"}</button></div></form></div>}
    {deleteCompany&&<div className="platform-modal"><form onSubmit={permanentlyDeleteCompany}><button type="button" className="modal-close" onClick={()=>setDeleteCompany(null)}><X/></button><h2>Οριστική διαγραφή KAT TEST</h2><p><AlertTriangle/> Θα διαγραφούν οριστικά η εταιρεία, τα καταστήματα, οι χρήστες, οι εργαζόμενοι και όλα τα δοκιμαστικά δεδομένα της. Η ενέργεια δεν αναιρείται.</p><div className="platform-form-grid"><label>Γράψε KAT TEST<input name="confirmationName" autoComplete="off" required/></label><label>Γράψε DELETE KAT TEST<input name="confirmationPhrase" autoComplete="off" required/></label></div><div className="platform-form-actions"><button type="button" className="secondary" onClick={()=>setDeleteCompany(null)}>Ακύρωση</button><button className="danger" disabled={busy==="delete-company"}>{busy==="delete-company"?"Οριστική διαγραφή…":"Διαγραφή όλων των δεδομένων"}</button></div></form></div>}

    {ownerCompany&&<div className="platform-modal"><form className="small" onSubmit={saveOwner}><button type="button" className="modal-close" onClick={()=>setOwnerCompany(null)}><X/></button><h2>{ownerCompany.owner?"Στοιχεία ιδιοκτήτη πελάτη":"Ορισμός ιδιοκτήτη πελάτη"}</h2><p>{ownerCompany.name}</p><label>Ονοματεπώνυμο<input name="fullName" defaultValue={ownerCompany.owner?.fullName||""} required autoFocus/></label><label>Email<input name="email" type="email" defaultValue={ownerCompany.owner?.email||""} required/></label><label>{ownerCompany.owner?"Νέος προσωρινός κωδικός — προαιρετικό":"Προσωρινός κωδικός"}<input name="temporaryPassword" type="password" minLength="8" required={!ownerCompany.owner}/></label><div className="platform-form-actions"><button type="button" className="secondary" onClick={()=>setOwnerCompany(null)}>Ακύρωση</button><button disabled={busy==="owner"}>{busy==="owner"?"Αποθήκευση…":"Αποθήκευση ιδιοκτήτη"}</button></div></form></div>}

    {resetCompany&&<div className="platform-modal"><form className="small" onSubmit={resetPassword}><button type="button" className="modal-close" onClick={()=>setResetCompany(null)}><X/></button><h2>Νέος προσωρινός κωδικός</h2><p>{resetCompany.owner?.fullName} · {resetCompany.owner?.email}</p><label>Προσωρινός κωδικός<input name="temporaryPassword" type="password" minLength="8" required autoFocus/></label><div className="platform-form-actions"><button type="button" className="secondary" onClick={()=>setResetCompany(null)}>Ακύρωση</button><button disabled={busy==="reset"}>{busy==="reset"?"Αποθήκευση…":"Αλλαγή κωδικού"}</button></div></form></div>}

    {storeLifecycle&&<StoreLifecyclePanel key={storeLifecycle.company.id+":"+storeLifecycle.store.id} company={storeLifecycle.company} store={storeLifecycle.store} request={request} onClose={()=>setStoreLifecycle(null)}/>}
    {storeCompany&&!storeEdit&&!terminalManager&&!storeLifecycle&&<div className="platform-modal"><section className="platform-security-dialog" style={{paddingBottom:storeListLauncherPadding(storeCompany)}}><button type="button" className="modal-close" onClick={()=>{cancelStorePanelLoad();setStoreCompany(null)}}><X/></button><h2>Καταστήματα πελάτη</h2><p>{storeCompany.name}</p><div className="security-list">{storeCompany.stores.map(store=><article key={store.id}><Store/><div><b>{store.name}</b><span>{store.city||"Χωρίς πόλη"}</span><small>{store.responsibleEmail||"Δεν έχει οριστεί email υπευθύνου"} · Email κλεισίματος: {store.cashCloseEmailEnabled!==false?"ΝΑΙ":"ΟΧΙ"}</small></div><div className="platform-store-actions"><button onClick={()=>openTerminals(storeCompany,store)} disabled={busy===`terminals:${store.id}`}><Monitor/>{busy===`terminals:${store.id}`?"Φόρτωση…":"Εγκαταστάσεις / Τερματικά"}</button><a href={storeModeUrl(store)} target="_blank" rel="noreferrer"><ExternalLink/>Store Mode</a><button className="secondary" onClick={()=>downloadStoreShortcut(store)}><Download/>Απλή συντόμευση</button><button className="secondary" onClick={()=>openLabelSettings(storeCompany,store)} disabled={busy===`labels:${store.id}`}><Printer/>Ρυθμίσεις ετικέτας</button><button className="secondary" onClick={()=>setProductionPrinterTarget({company:storeCompany,store})}><Printer/>Εκτυπωτής παραγωγής</button><StoreEmail api={request} storeId={store.id} storeName={store.name} className="secondary"/><button onClick={()=>openCustomer(storeCompany,store,"BACKOFFICE")}><LayoutDashboard/>Πλήρες Backoffice</button><button className="secondary" onClick={()=>openOnlineStore(storeCompany,store)} disabled={busy===`online-store:${store.id}`}><ShoppingBag/>{busy===`online-store:${store.id}`?"Φόρτωση…":"Online Store"}</button>{storeCompany.modules?.some(module=>module.key==="TABLE_SERVICE"&&module.active)&&<button className="secondary" onClick={()=>toggleTableService(storeCompany,store)} disabled={busy===`tables:${store.id}`}><UsersRound/>{busy===`tables:${store.id}`?"Έλεγχος…":"TABLE_SERVICE ενεργό/ανενεργό"}</button>}<button className="secondary" onClick={()=>openCustomer(storeCompany,store,"SHIFTS")}><CalendarDays/>Βάρδιες</button><button className="secondary" onClick={()=>openCustomer(storeCompany,store,"CASH_CONTROL")}><WalletCards/>Έλεγχος Ταμείων</button><button className="secondary" onClick={()=>checkReadiness(storeCompany,store)} disabled={busy===`readiness:${store.id}`}><ShieldCheck/>{busy===`readiness:${store.id}`?"Έλεγχος…":"Ετοιμότητα"}</button><button className="secondary" onClick={()=>checkAccessMatrix(storeCompany,store)} disabled={busy===`access-matrix:${store.id}`}><ShieldCheck/>{busy===`access-matrix:${store.id}`?"Έλεγχος…":"Έλεγχος δικαιωμάτων"}</button><button type="button" onClick={()=>setPaidModulesTarget({company:storeCompany,store})}><ShieldCheck/>Χρεώσιμα modules</button><button className="secondary" onClick={()=>setStoreEdit(store)}>Επεξεργασία</button><button className="secondary" onClick={()=>setReportSettingsStore({company:storeCompany,store})}>Αναφορές ταμείων</button><button className="danger" onClick={()=>setStoreLifecycle({company:storeCompany,store})}>Νέα έναρξη καταστήματος</button><button className="danger" onClick={()=>archiveStore(storeCompany,store)} disabled={busy===`archive:${store.id}`}><Trash2/>Αφαίρεση κενού καταστήματος</button></div></article>)}</div><form className="terminal-create-form" onSubmit={createStore}><label>Νέο κατάστημα<input name="name" minLength="2" maxLength="160" required placeholder="Όνομα καταστήματος"/></label><label>Πόλη<input name="city" maxLength="100"/></label><button disabled={busy==="store-create"}><Plus/>{busy==="store-create"?"Δημιουργία…":"Δημιουργία καταστήματος"}</button></form></section></div>}

    {accessMatrix&&<div className="platform-modal"><section className="platform-security-dialog access-matrix-dialog"><button type="button" className="modal-close" onClick={()=>setAccessMatrix(null)}><X/></button><h2>Έλεγχος δικαιωμάτων modules</h2><p>{accessMatrix.company.name} · {accessMatrix.store.name}</p><div className={`access-license-state ${accessMatrix.licenseAllowed?"ok":"blocked"}`}><ShieldCheck/><div><b>{accessMatrix.licenseAllowed?"ΕΝΕΡΓΗ ΑΔΕΙΑ ΠΕΛΑΤΗ":"ΑΝΕΝΕΡΓΗ Ή ΛΗΓΜΕΝΗ ΑΔΕΙΑ"}</b><span>Μόνιμη πρόσβαση Super Admin · {accessMatrix.summary.ownerAllowed} modules ιδιοκτήτη · {accessMatrix.summary.employeeRestricted} περιορισμένα για εργαζόμενο</span></div></div><div className="access-matrix-table"><div className="head"><span>Module</span><span>Πηγή</span><span>Super Admin</span><span>Ιδιοκτήτης</span><span>Εργαζόμενος</span><span>Με ειδικό δικαίωμα</span></div>{accessMatrix.rows.map(row=><div className={`row ${row.effectiveActive?"active":"inactive"}`} key={row.key}><span><b>{row.name}</b><small>{row.key}</small></span><span>{row.source==="STORE_OVERRIDE"?"Ρύθμιση καταστήματος":"Άδεια εταιρείας"}</span><strong className="allowed">ΠΑΝΤΑ</strong><strong className={row.owner.allowed?"allowed":"denied"}>{row.owner.allowed?"ΝΑΙ":"ΟΧΙ"}</strong><strong className={row.employee.allowed?"allowed":"denied"}>{row.employee.allowed?"ΝΑΙ":"ΟΧΙ"}</strong><strong className={row.employeeWithPermission.allowed?"allowed":"denied"}>{row.employeeWithPermission.allowed?"ΝΑΙ":"ΟΧΙ"}</strong></div>)}</div><p className="readiness-note">Ο έλεγχος είναι μόνο ανάγνωσης. Δεν ενεργοποιεί module, δεν αλλάζει άδεια και δεν μεταβάλλει δικαιώματα χρηστών.</p></section></div>}

    {terminalManager&&<div className="platform-modal"><section className="platform-security-dialog terminal-manager-dialog"><button type="button" className="modal-close" onClick={()=>setTerminalManager(null)}><X/></button><h2>Εγκαταστάσεις / Τερματικά</h2><p>{terminalManager.company.name} · {terminalManager.store.name}</p><div className="terminal-explainer"><ShieldCheck/><span>Κάθε PC παίρνει δικό του Terminal ID. Όλα τα τερματικά του καταστήματος χρησιμοποιούν την ίδια αποθήκη, ενώ κρατούν χωριστές βάρδιες και ταμεία.</span></div><form className="terminal-create-form" onSubmit={createTerminal}><label>Terminal ID<input name="terminalPos" placeholder="KAT-POS-01" pattern="[A-Za-z0-9_-]+" required/></label><label>Όνομα PC / ταμείου<input name="displayName" placeholder="Ταμείο 1 — Είσοδος" required/></label><button disabled={busy==="terminal-create"}><Plus/>{busy==="terminal-create"?"Δημιουργία…":"Δημιουργία τερματικού"}</button></form>{terminalManager.activationUrl&&<div className="terminal-activation-box"><b>Link εγκατάστασης για {terminalManager.activationTerminal}</b><input value={terminalManager.activationUrl} readOnly/><button type="button" onClick={copyActivation}><Copy/>Αντιγραφή link</button><button type="button" onClick={()=>openActivationOnThisPc(terminalManager.activationUrl)}><ExternalLink/>Άνοιγμα σε αυτό το PC</button><small>Άνοιξέ το μόνο στο PC που θα γίνει αυτό το ταμείο. Ισχύει 24 ώρες και μόνο μία φορά.</small></div>}<div className="security-list terminal-list">{terminalManager.terminals.length===0?<p>Δεν υπάρχουν τερματικά. Δημιούργησε ένα για κάθε PC.</p>:terminalManager.terminals.map(terminal=><article key={terminal.id}><Monitor/><div><b>{terminal.displayName}</b><span>{terminal.terminalPos} · {terminal.active?"Ενεργό":"Ανενεργό"}</span><small>{terminal.activatedAt?`Ενεργοποιήθηκε ${new Date(terminal.activatedAt).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false})}`:terminal.activationPending?"Αναμένει εγκατάσταση":"Δεν έχει ενεργοποιηθεί"}{terminal.lastSeenAt?` · Τελευταία χρήση ${new Date(terminal.lastSeenAt).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false})}`:""}</small></div><div className="platform-store-actions"><button className="secondary" onClick={()=>rotateTerminalActivation(terminal)} disabled={!terminal.active||busy===`terminal-link:${terminal.id}`}><Copy/>{busy===`terminal-link:${terminal.id}`?"Έκδοση…":"Νέο link"}</button><button className="secondary" onClick={()=>toggleTerminal(terminal)} disabled={busy===`terminal-toggle:${terminal.id}`}>{terminal.active?"Απενεργοποίηση":"Ενεργοποίηση"}</button><TerminalDeleteButton companyId={terminalManager.company.id} storeId={terminalManager.store.id} terminal={terminal} request={request} disabled={Boolean(busy)} onDeleted={removed=>{const companyId=terminalManager.company.id,storeId=terminalManager.store.id;setTerminalManager(value=>value?.company.id===companyId&&value?.store.id===storeId?{...value,terminals:value.terminals.filter(row=>row.id!==removed.id),...(value.activationTerminal===removed.terminalPos?{activationUrl:"",activationTerminal:""}:{})}:value);setMessage(`Το ${removed.terminalPos} αφαιρέθηκε από τις εγκαταστάσεις. Το ιστορικό διατηρήθηκε.`)}}/></div></article>)}</div></section></div>}

    {readiness&&<div className="platform-modal"><section className="platform-security-dialog readiness-dialog"><button type="button" className="modal-close" onClick={()=>setReadiness(null)}><X/></button><h2>Έλεγχος ετοιμότητας καταστήματος</h2><p>{readiness.company.name} · {readiness.store.name}</p><form className="pilot-profile-form" onSubmit={savePilotProfile}><h3>Κλείδωμα πιλοτικής εγκατάστασης</h3><div><label>Όνομα PC<input name="pcName" defaultValue={readiness.profile?.pcName||"Windows PC ΚΑΤ"} required/></label><label>Ωράριο λειτουργίας<input name="operatingHours" defaultValue={readiness.profile?.operatingHours||"24ωρη λειτουργία"} required/></label><label>Υπεύθυνος εγκατάστασης<input name="responsibleName" defaultValue={readiness.profile?.responsibleName||"Χρήστος Μάνης"} required/></label><label>Σημειώσεις<input name="notes" defaultValue={readiness.profile?.notes||""}/></label></div><div className="pilot-freeze-checks"><label><input type="checkbox" checked={Boolean(readiness.profile?.backupConfirmedAt)} readOnly disabled/> Ασφαλές backup {readiness.profile?.backupConfirmedAt?"ολοκληρώθηκε":"εκκρεμεί"}</label><button type="button" className="secondary" onClick={downloadPilotBackup} disabled={busy==="pilot-backup"}><Download/>{busy==="pilot-backup"?"Δημιουργία…":"Λήψη ασφαλούς backup"}</button><label className="secondary" style={{cursor:"pointer"}}><ShieldCheck/>{busy==="pilot-backup-verify"?"Έλεγχος…":"Έλεγχος αρχείου backup"}<input type="file" accept="application/json,.json" onChange={verifyPilotBackup} disabled={busy==="pilot-backup-verify"} style={{display:"none"}}/></label><label><input type="checkbox" name="designFrozen" defaultChecked={Boolean(readiness.profile?.designFrozenAt)}/> Κλείδωμα υπάρχοντος design</label><label><input type="checkbox" name="databaseFrozen" defaultChecked={Boolean(readiness.profile?.databaseFrozenAt)}/> Κλείδωμα δομής βάσης</label></div>{recoveryWorkflow&&<div className="readiness-summary ready" data-recovery-workflow-center="true"><ShieldCheck/><div><b>RECOVERY WORKFLOW · DRY-RUN PASSED</b><span>Run {recoveryWorkflow.recoveryReport?.workflowRunId} · SHA-256 {String(recoveryWorkflow.checksum||"").slice(0,16)} · πραγματικό restore ΚΛΕΙΔΩΜΕΝΟ</span><small>Δεν άλλαξε η βάση, δεν επανήλθαν secrets και δεν έγινε κλήση σε RBS/EFTPOS/fiscal provider.</small></div></div>}<h3 className="pilot-smoke-title">Πραγματικές δοκιμές καταστήματος</h3><div className="pilot-freeze-checks pilot-smoke-checks"><label><input type="checkbox" name="loginTested" defaultChecked={Boolean(readiness.profile?.loginTestedAt)}/> Είσοδος με PIN/κάρτα</label><label><input type="checkbox" name="shiftOpenTested" defaultChecked={Boolean(readiness.profile?.shiftOpenTestedAt)}/> Άνοιγμα βάρδιας</label><label><input type="checkbox" name="shiftCloseTested" defaultChecked={Boolean(readiness.profile?.shiftCloseTestedAt)}/> Κλείσιμο βάρδιας</label><label><input type="checkbox" name="kioskUnaffected" defaultChecked={Boolean(readiness.profile?.kioskUnaffectedAt)}/> Ταμειακό σύστημα ανεπηρέαστο</label></div><p className="pilot-smoke-note">Τσεκάρεται μόνο μετά από πραγματική δοκιμή. Το MyWorkStation δεν στέλνει εντολές σε RBS ή ταμειακή.</p><button disabled={busy==="pilot-profile"}>{busy==="pilot-profile"?"Αποθήκευση…":"Αποθήκευση και επανέλεγχος"}</button></form><div className={`readiness-summary ${readiness.ready?"ready":"blocked"}`}>{readiness.ready?<CheckCircle2/>:<AlertTriangle/>}<div><b>{readiness.ready?"ΕΤΟΙΜΟ ΓΙΑ ΠΑΡΑΛΛΗΛΗ ΠΙΛΟΤΙΚΗ ΛΕΙΤΟΥΡΓΙΑ":`${readiness.blockers} ΥΠΟΧΡΕΩΤΙΚΕΣ ΕΚΚΡΕΜΟΤΗΤΕΣ`}</b><span>Έλεγχος: {new Date(readiness.checkedAt).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false})}</span></div></div><div className="readiness-list">{readiness.checks.map(check=><article className={check.ok?"ok":"missing"} key={check.key}>{check.ok?<CheckCircle2/>:<AlertTriangle/>}<div><b>{check.label}</b><span>{check.detail}</span></div><em>{check.ok?"OK":check.blocking?"ΥΠΟΧΡΕΩΤΙΚΟ":"ΠΡΟΑΙΡΕΤΙΚΟ"}</em></article>)}</div><p className="readiness-note">Ο έλεγχος είναι μόνο ανάγνωσης. Δεν ανοίγει βάρδια, δεν δημιουργεί συναλλαγές και δεν επικοινωνεί με RBS/ταμειακή.</p></section></div>}

    {productionPrinterTarget&&<PlatformProductionPrinterManager key={`${productionPrinterTarget.company.id}:${productionPrinterTarget.store.id}`} {...productionPrinterTarget} request={request} onClose={()=>setProductionPrinterTarget(null)}/>}
    {paidModulesTarget&&<StorePaidModulesManager key={`${paidModulesTarget.company.id}:${paidModulesTarget.store.id}`} {...paidModulesTarget} request={request} onClose={()=>setPaidModulesTarget(null)}/>}
    {labelSettingsTarget&&<StoreLabelSettingsManager {...labelSettingsTarget} otherStores={(data?.companies||[]).flatMap(company=>(company.stores||[]).filter(store=>store.id!==labelSettingsTarget.store.id).map(store=>({companyId:company.id,storeId:store.id,name:store.name})))} request={request} onClose={()=>setLabelSettingsTarget(null)} onSaved={(_,copied=[])=>setMessage(`Αποθηκεύτηκε η ετικέτα για ${[labelSettingsTarget.store.name,...copied].join(", ")}.`)}/>}
    {reportSettingsStore&&<AutomaticReportSettingsManager key={`${reportSettingsStore.company.id}:${reportSettingsStore.store.id}`} company={reportSettingsStore.company} store={reportSettingsStore.store} request={request} onClose={()=>setReportSettingsStore(null)}/>}
    {storeCompany&&storeEdit&&<div className="platform-modal"><form className="small" onSubmit={saveStore}><button type="button" className="modal-close" onClick={()=>setStoreEdit(null)}><X/></button><h2>Επεξεργασία καταστήματος</h2><p>{storeCompany.name}</p><label>Όνομα καταστήματος<input name="name" defaultValue={storeEdit.name} required autoFocus/></label><label>Πόλη<input name="city" defaultValue={storeEdit.city||""}/></label><label>Διεύθυνση<input name="address" maxLength="220" defaultValue={storeEdit.address||""}/></label><ReportRecipientFields key={`${storeCompany.id}:${storeEdit.id}`} defaultValue={storeEdit.responsibleEmail||""} disabled={busy==="store"}/><p>Οι αναφορές στέλνονται μόνο όταν ο Super Admin πατήσει την αποστολή μετά τον ολοκληρωμένο έλεγχο.</p><div className="platform-form-actions"><button type="button" className="secondary" onClick={()=>setStoreEdit(null)}>Πίσω</button><button disabled={busy==="store"}>{busy==="store"?"Αποθήκευση…":"Αποθήκευση καταστήματος"}</button></div></form></div>}
    {readiness&&<form className="readiness-manager-floating" onSubmit={assignStoreModeManager}><select name="employeeId" defaultValue={readiness.operators?.find(row=>row.role==="MANAGER")?.employeeId||""} required><option value="" disabled>Υπεύθυνος Store Mode</option>{(readiness.operators||[]).filter(row=>row.hasCredential).map(row=><option key={row.employeeId} value={row.employeeId}>{row.displayName}{row.role==="MANAGER"?" — τρέχων":""}</option>)}</select><button disabled={busy==="store-mode-manager"}>{busy==="store-mode-manager"?"Αποθήκευση…":"Ορισμός υπευθύνου"}</button><small>Απομακρυσμένα · δεν αλλάζει PIN και δεν ανοίγει βάρδια</small></form>}
    {readiness&&<button type="button" className="readiness-print-floating" onClick={()=>window.print()}><Printer/>Εκτύπωση ελέγχου</button>}
    {terminalManager&&terminalManager.terminals.length>0&&<div className="readiness-manager-floating terminal-routing-floating"><b>Έλεγχος Super Admin</b><select id="super-admin-inspection-terminal">{terminalManager.terminals.filter(row=>row.active).map(row=><option key={row.id} value={row.id}>{row.terminalPos} · {row.displayName}</option>)}</select><button type="button" onClick={()=>{const id=document.getElementById("super-admin-inspection-terminal")?.value,terminal=terminalManager.terminals.find(row=>row.id===id);if(terminal)inspectTerminal(terminal)}}>Άνοιγμα μόνο για έλεγχο</button><small>Δεν ανοίγει βάρδια και δεν επιτρέπει πωλήσεις.</small></div>}
    {terminalManager&&terminalManager.terminals.length>0&&<form key={routingFormKey} className="readiness-manager-floating terminal-routing-floating" onSubmit={saveTerminalDeviceRouting}>
      <b>POS → Ταμειακή → EFTPOS</b><small>Ένα EFTPOS: συμπλήρωσε μόνο το μηχάνημα καταστήματος. Δεύτερο μόνο αν υπάρχει. Όρισε δικό σου όνομα και τρόπο συναλλαγής για κάθε EFTPOS.</small>
      <select name="terminalPos" required value={routingTerminalPos} onChange={event=>setRoutingTerminalPos(event.target.value)}>
        <option value="" disabled>Επίλεξε terminal</option>
        {terminalManager.terminals.filter(row=>row.active).map(row=><option key={row.id} value={row.terminalPos}>{row.terminalPos} · {row.displayName}</option>)}
      </select>
      <label>Κατάσταση ταμειακής<select name="fiscalActive" defaultValue={String(routingFormValues.fiscalActive)} disabled={!routingTerminalPos}><option value="true">Ενεργή</option><option value="false">Ανενεργή</option></select></label>
      <input name="fiscalDeviceCode" defaultValue={routingFormValues.fiscalDeviceCode} placeholder="π.χ. KAT-FISCAL-02" pattern="[A-Za-z0-9_-]+" required disabled={!routingTerminalPos}/>
      <input name="fiscalDisplayName" defaultValue={routingFormValues.fiscalDisplayName} placeholder="π.χ. Ταμειακή 2" required disabled={!routingTerminalPos}/>
      <input name="storeEftposCode" defaultValue={routingFormValues.storeEftposCode} placeholder="π.χ. KAT-EFTPOS-02A" pattern="[A-Za-z0-9_-]+" required disabled={!routingTerminalPos}/>
      <input name="storeEftposName" defaultValue={routingFormValues.storeEftposName} placeholder="EFTPOS καταστήματος" required disabled={!routingTerminalPos}/>
      <input name="deliveryEftposCode" defaultValue={routingFormValues.deliveryEftposCode} placeholder="Προαιρετικό: κωδικός δεύτερου EFTPOS" pattern="[A-Za-z0-9_-]+" disabled={!routingTerminalPos}/>
      <input name="deliveryEftposName" defaultValue={routingFormValues.deliveryEftposName} placeholder="Προαιρετικό: όνομα δεύτερου EFTPOS" disabled={!routingTerminalPos}/>
      <label>Κατάσταση πρώτου EFTPOS<select name="storeEftposActive" defaultValue={String(routingFormValues.storeEftposActive)} disabled={!routingTerminalPos}><option value="true">Ενεργό</option><option value="false">Ανενεργό</option></select></label>
      <label>Κατάσταση δεύτερου EFTPOS<select name="deliveryEftposActive" defaultValue={String(routingFormValues.deliveryEftposActive)} disabled={!routingTerminalPos}><option value="true">Ενεργό</option><option value="false">Ανενεργό</option></select></label>
      <label>Συναλλαγή πρώτου EFTPOS<select name="storeTransactionMode" defaultValue={routingFormValues.storeTransactionMode} disabled={!routingTerminalPos}><option value="IMMEDIATE">Άμεση</option><option value="DEFERRED">Ετεροχρονισμένη</option></select></label>
      <label>Συναλλαγή δεύτερου EFTPOS<select name="deliveryTransactionMode" defaultValue={routingFormValues.deliveryTransactionMode} disabled={!routingTerminalPos}><option value="IMMEDIATE">Άμεση</option><option value="DEFERRED">Ετεροχρονισμένη</option></select></label>
      <small>Η επιλογή περιγράφει τη ρυθμισμένη λειτουργία της RBS. Επιβεβαίωσε τον αντίστοιχο κωδικό πληρωμής στον οδηγό εγκατάστασης.</small>
      <button disabled={!routingTerminalPos||busy==="device-routing"}>{busy==="device-routing"?"Αποθήκευση…":"Αποθήκευση mapping"}</button>
      <small>{!routingTerminalPos?"Επίλεξε πρώτα terminal.":routingFormValues.complete?`Φορτώθηκε το αποθηκευμένο mapping του ${routingTerminalPos}.`:`Δεν υπάρχει αποθηκευμένο mapping για ${routingTerminalPos}.`}</small>
      <small>Η απενεργοποίηση διατηρεί τους κωδικούς και την αντιστοίχιση για επαναφορά. Δεν απενεργοποιεί αυτόματα άλλες συσκευές ή διασυνδέσεις του καταστήματος.</small>
      <small>Fail-closed: δεν γίνεται αυτόματη επιλογή άλλου EFTPOS.</small>
    </form>}
    {onlineStoreManager&&<OnlineStoreManager key={`${onlineStoreManager.company.id}:${onlineStoreManager.store.id}`} manager={onlineStoreManager} setManager={setOnlineStoreManager} request={request} onClose={()=>setOnlineStoreManager(null)} setBusy={setBusy} busy={busy} setError={setError} setMessage={setMessage}/>}
    {showChatChooser&&<div className="platform-modal"><section className="platform-security-dialog platform-chat-chooser"><button type="button" className="modal-close" onClick={()=>setShowChatChooser(false)}><X/></button><h2>Chat καταστημάτων</h2><p>Επίλεξε το κατάστημα που θέλεις να ανοίξεις.</p><label>Κατάστημα<select defaultValue="" onChange={event=>{const storeId=event.target.value,target=(data?.companies||[]).flatMap(company=>company.stores||[]).find(store=>store.id===storeId);if(target){setChatStore(target);setShowChatChooser(false)}}}><option value="" disabled>Επίλεξε κατάστημα…</option>{(data?.companies||[]).flatMap(company=>(company.stores||[]).map(store=><option key={store.id} value={store.id}>{company.name} · {store.name}</option>))}</select></label></section></div>}
    {chatStore&&<StoreChatPanel api={request} store={chatStore} onClose={()=>setChatStore(null)}/>}
    {showInternetSearch&&<InternetProductSearchPanel api={request} basePath="/api/platform/internet-product-search" companies={(data?.companies||[]).filter(company=>company.active)} onClose={()=>setShowInternetSearch(false)}/>}
    <AssistantChatPage open={showAssistantPage} api={request} companies={data?.companies||[]} initialSelection={aiTwinSelection} initialAllScope={assistantAllScope} onSelectionChange={rememberTwinSelection} onAllScopeChange={setAssistantAllScope} onClose={()=>setShowAssistantPage(false)}/>
    {showAiModelTest&&<AiModelTest api={request} onClose={()=>setShowAiModelTest(false)}/>}
    {showAiOwnerWallet&&<AiOwnerWalletAdmin api={request} companies={data?.companies||[]} onClose={()=>setShowAiOwnerWallet(false)}/>}
    {showAiCommandCenter&&<AiCommandCenter
      onOpenAssistant={(selection,all)=>{rememberTwinSelection(selection);setAssistantAllScope(all);setShowAiCommandCenter(false);setShowAssistantPage(true)}}
      request={request} companies={data?.companies||[]} loading={loading}
      initialTwinSelection={aiTwinSelection} onTwinSelectionChange={rememberTwinSelection}
      onOpenTwinDestination={openTwinDestination} navigationBusy={Boolean(aiTwinOrigin)} navigationError={aiTwinNavigationError}
      onClose={closeAiCommandCenter} onRefresh={load}
      onOpenChecks={()=>{setShowAiCommandCenter(false);setAnalyticsResult({page:true})}}
      onOpenCash={()=>{setShowAiCommandCenter(false);loadCashReport()}}
      onOpenPayments={()=>{setShowAiCommandCenter(false);setShowSupplierSettlementReview(true)}}
      onOpenBank={()=>{setShowAiCommandCenter(false);setShowBankLedgerReview(true)}}
      onOpenEvents={()=>{setShowAiCommandCenter(false);setShowEventsCenter(true)}}
      onOpenInvoices={()=>window.location.assign("/platform-admin/invoice-learning-lab")}
      onOpenStock={(companyId,storeId)=>{const company=(data?.companies||[]).find(item=>item.id===companyId),store=company?.stores?.find(item=>item.id===storeId);if(company&&store){setShowAiCommandCenter(false);openCustomer(company,store,"BACKOFFICE")}}}
      onOpenWorkforce={(companyId,storeId)=>{const company=(data?.companies||[]).find(item=>item.id===companyId),store=company?.stores?.find(item=>item.id===storeId);if(company&&store){setShowAiCommandCenter(false);setWorkforceTarget({company,store})}}}
      onOpenVideo={(companyId,storeId)=>{const company=(data?.companies||[]).find(item=>item.id===companyId),store=company?.stores?.find(item=>item.id===storeId);if(company&&store){setShowAiCommandCenter(false);openVideoConnection(company,store)}}}
    />}
    {storeCompany&&!storeLifecycle&&!paidModulesTarget&&!videoConnectionManager&&storeCompany.modules?.some(module=>module.key==="VIDEO_EVENTS"&&module.active)&&<div className="platform-video-events-launcher" style={{position:"fixed",left:32,bottom:32,zIndex:1002,display:"grid",gap:8,"--launcher-rows":storeCompany.stores.length}}>{storeCompany.stores.map(store=><button key={store.id} onClick={()=>openVideoConnection(storeCompany,store)} disabled={busy===`video:${store.id}`}><Camera/>{busy===`video:${store.id}`?"Φόρτωση…":`Video Events · ${store.name}`}</button>)}</div>}
    {storeCompany&&!storeLifecycle&&!paidModulesTarget&&!fiscalIntegrations&&!storeEdit&&!terminalManager&&<div className="platform-store-integrations-launcher">{storeCompany.stores.map(store=><button key={store.id} type="button" onClick={()=>openFiscalIntegrations(storeCompany,store)} disabled={busy===`integrations:${store.id}`}><KeyRound/>{busy===`integrations:${store.id}`?"Φόρτωση…":`Διασυνδέσεις · ${store.name}`}</button>)}</div>}
    {videoConnectionManager&&<VideoConnectionManager manager={videoConnectionManager} request={requestFor("video")} onClose={()=>{setVideoConnectionManager(null);returnFromTwin("video")}} setError={setError} setMessage={setMessage}/>}
    {fiscalIntegrations&&<StoreFiscalIntegrations manager={fiscalIntegrations} request={request} onClose={()=>setFiscalIntegrations(null)} onChanged={refreshFiscalIntegrations}/>}
    {scopeFor("checks")?analyticsResult?.page&&<SuperAdminChecksAnalytics key={twinScopeKey(aiTwinOrigin)} entryScope={scopeFor("checks")} embedded companies={twinCompanies} request={requestFor("checks")} onClose={()=>{setAnalyticsResult(null);returnFromTwin("checks")}} setMessage={setMessage}/>:analyticsResult?.page&&<SuperAdminChecksAnalytics embedded companies={data?.companies||[]} request={request} onClose={()=>setAnalyticsResult(null)} setMessage={setMessage}/>}
    {showSupplierSettlementReview&&<SupplierSettlementReviewCenter key={scopeFor("payments")?twinScopeKey(aiTwinOrigin):"central"} entryScope={scopeFor("payments")} request={requestFor("payments")} onClose={()=>{setShowSupplierSettlementReview(false);returnFromTwin("payments")}} setMessage={setMessage}/>}
    {showOtherExpenseReview&&<OtherExpenseReviewCenter request={request} onClose={()=>setShowOtherExpenseReview(false)} setMessage={setMessage}/>}
    {showBankLedgerReview&&<BankLedgerReviewCenter key={scopeFor("bank")?twinScopeKey(aiTwinOrigin):"central"} entryScope={scopeFor("bank")} request={requestFor("bank")} onClose={()=>{setShowBankLedgerReview(false);returnFromTwin("bank")}} setMessage={setMessage} companies={data?.companies||[]} stores={(data?.companies||[]).flatMap(company=>(company.stores||[]).map(store=>({...store,companyId:company.id,companyName:company.name})))} />}
    {showEventsCenter&&<SuperAdminEventsCenter request={request} companies={data?.companies||[]} onClose={()=>setShowEventsCenter(false)}/>}
    {showFiscalDryRun&&<FiscalBridgeDryRunCenter companies={data?.companies||[]} onClose={()=>setShowFiscalDryRun(false)}/>}
    {showInstallationCenter&&<SuperAdminInstallationCenter companies={data?.companies||[]} request={request} onOpenTerminals={openTerminals} onClose={()=>{cancelStorePanelLoad();setShowInstallationCenter(false)}}/>}
    {showInvoicePass&&<InvoicePassCenter companies={data?.companies||[]} request={request} onClose={()=>setShowInvoicePass(false)}/>}
    {showOnlineRadioCenter&&<SuperAdminOnlineRadioCenter companies={data?.companies||[]} request={request} onClose={()=>setShowOnlineRadioCenter(false)}/>}
    {workforceTarget&&!scopeFor("workforce")&&<SuperAdminStaffScheduler {...workforceTarget} companies={data?.companies||[]} request={request} onClose={()=>setWorkforceTarget(null)}/>}
    {workforceTarget&&scopeFor("workforce")&&<SuperAdminStaffScheduler {...workforceTarget} companies={twinCompanies} request={requestFor("workforce")} onClose={()=>{setWorkforceTarget(null);returnFromTwin("workforce")}}/>}
    {(deviceOperationsManager||terminalManager)&&<DeviceOperationsCenter manager={deviceOperationsManager||terminalManager} request={request} initialOpen={Boolean(deviceOperationsManager)||openDeviceCenter} onLaunch={()=>{if(terminalManager){setDeviceOperationsManager(terminalManager);setTerminalManager(null)}}}/>}
  </div>;
}
