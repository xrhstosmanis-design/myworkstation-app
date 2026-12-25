import {slowStockCapabilities,slowStockLabel} from './slow-stock-report.mjs';
import {negativeMarginCapability,negativeMarginLabel} from './negative-margin-report.mjs';
import {operationalFinancialReports} from './financial-consumption.mjs';
import {finalPassiveCompanyActions,finalPassiveStoreActions} from './backoffice-staff-final-passive.mjs';
import {companyProductCenterActions} from './backoffice-staff-company-product-center.mjs';
import {observerLogisticsActions} from './backoffice-staff-company-observer-logistics.mjs';
import {companyWholesaleActions} from './backoffice-staff-company-wholesale.mjs';
import {companyPartyControlActions} from './backoffice-staff-company-party-control.mjs';
import {companyOwnerReportActions} from './backoffice-staff-company-owner-reports.mjs';
import {companyConfigurationActions} from './backoffice-staff-company-configuration.mjs';
import {ownerAreaActions} from './backoffice-owner-areas.mjs';
import {storeReportNames,storeReportLabels} from './backoffice-staff-reports.mjs';
// Function families under review for the requested complete coverage, not an authorization allowlist.
// Native audit/adapter coverage must exist before an action becomes grantable.
// STORE rights cannot authorize COMPANY operations. Existing persisted rights
// stay unchanged; adding a catalogue entry never grants access automatically.
export const backofficeFunctionCatalogue=Object.freeze([
 {key:'central-reports',label:'Κεντρικές αναφορές',scope:'STORE',actions:['read']},
 {key:'owner-area',label:'Διαχείριση εταιρείας από δικαίωμα χειριστή καταστήματος',scope:'STORE',actions:ownerAreaActions.map(action=>action.key.slice('owner-area.'.length))},
 {key:'connector',label:'Σύνδεση ταμειακής (RBS)',scope:'STORE',actions:['manage']},
 {key:'eas',label:'Συναγερμοί εξόδου',scope:'STORE',actions:['manage']},
 {key:'price-checker',label:'Price Checker καταστήματος',scope:'STORE',actions:['manage']},
 {key:'barcode-radio',label:'Barcode και Online Ράδιο',scope:'STORE',actions:['manage']},
 {key:'claude',label:'Σύνδεση με Claude (ανά χρήστη και κατάστημα)',scope:'STORE',actions:['use']},
 {key:'supplier-returns',label:'Επιστροφές προμηθευτή / Δ.Α. και αντικατάσταση καταστήματος',scope:'STORE',actions:['manage']},
 {key:'financial-slow-stock',label:slowStockLabel,scope:'STORE',actions:['read','email']},
 {key:negativeMarginCapability.slice(0,-5),label:negativeMarginLabel+' · Οικονομικές αναφορές καταστήματος',scope:'STORE',actions:['read']},
 ...Object.values(operationalFinancialReports).map(r=>({key:r.capability.slice(0,-5),label:r.label+' · Οικονομικές αναφορές καταστήματος',scope:'STORE',actions:['read']})),
 ...finalPassiveCompanyActions.map(action=>({key:'company-passive-'+action.key.slice(0,-5),label:action.label,scope:'COMPANY',actions:['read']})),
 ...finalPassiveStoreActions.map(action=>({key:'store-passive-'+action.key.slice(0,-5),label:action.label,scope:'STORE',actions:['read']})),
 ...companyProductCenterActions.map(action=>({key:'company-product-center-'+action.key.slice(0,-5),label:action.label,scope:'COMPANY',actions:['read']})),
 ...observerLogisticsActions.map(action=>({key:'company-operations-'+action.key.slice(0,-5),label:action.label,scope:'COMPANY',actions:['read']})),
 ...companyWholesaleActions.map(action=>({key:'company-wholesale-'+action.key.slice(0,-5),label:action.label,scope:'COMPANY',actions:['read']})),
 ...companyPartyControlActions.map(action=>({key:'company-party-'+action.key.slice(0,-5),label:action.label,scope:'COMPANY',actions:['read']})),
 ...companyOwnerReportActions.map(action=>({key:'company-owner-'+action.key.slice(0,-5),label:action.label,scope:'COMPANY',actions:['read']})),
 ...companyConfigurationActions.map(action=>({key:'company-config-'+action.key.slice(0,-5),label:action.label,scope:'COMPANY',actions:['read']})),
 ...storeReportNames.map((name,i)=>({key:`store-reports-${name}`,label:storeReportLabels[i]+' καταστήματος',scope:'STORE',actions:['read']})),
 {key:"reports-price-changes",label:"Εταιρική αναφορά μεταβολών τιμών",scope:"COMPANY",actions:["read"]},
 {key:"reports-departments",label:"Εταιρική διοικητική αναφορά τμημάτων",scope:"COMPANY",actions:["read"]},
 {key:"reports-documents",label:"Εταιρική αναφορά παραστατικών",scope:"COMPANY",actions:["read"]},
 {key:"reports-deactivations",label:"Εταιρική αναφορά απενεργοποιήσεων προϊόντων",scope:"COMPANY",actions:["read"]},
 {key:"reports-logins",label:"Εταιρική αναφορά συνδέσεων χρηστών (email/IP)",scope:"COMPANY",actions:["read"]},
 {key:"reports-sale-deletions",label:"Εταιρική αναφορά διαγραφών καλαθιού",scope:"COMPANY",actions:["read"]},
 {key:"reports-pos-sale-actions",label:"Εταιρική αναφορά ενεργειών πωλήσεων POS",scope:"COMPANY",actions:["read"]},
 {key:"reports-destructions",label:"Εταιρική αναφορά καταστροφών POS και κόστους",scope:"COMPANY",actions:["read"]},
 {key:"reports-movements",label:"Εταιρική αναφορά κινήσεων αποθέματος και κόστους",scope:"COMPANY",actions:["read"]},
 {key:"reports-stocktakes",label:"Εταιρική αναφορά απογραφών και διαφορών",scope:"COMPANY",actions:["read"]},
 {key:"reports-stock-snapshot",label:"Εταιρική αναφορά στιγμιοτύπου αποθήκης και κόστους",scope:"COMPANY",actions:["read"]},
 {key:"reports-item-snapshot",label:"Εταιρική αναφορά στιγμιοτύπου είδους και κόστους",scope:"COMPANY",actions:["read"]},
 {key:"reports-stock-analysis",label:"Εταιρική αναφορά ανάλυσης αποθήκης και κόστους",scope:"COMPANY",actions:["read"]},
 {key:"reports-sales-analysis",label:"Εταιρική αναφορά ανάλυσης πωλήσεων και κέρδους",scope:"COMPANY",actions:["read"]},
 {key:"reports-payroll-expenses",label:"Εταιρική αναφορά καταγεγραμμένων πληρωμών προσωπικού",scope:"COMPANY",actions:["read"]},
 {key:"reports-supplier-invoices",label:"Εταιρική αναφορά παραστατικών προμηθευτών",scope:"COMPANY",actions:["read"]},
 {key:"reports-supplier-payments",label:"Εταιρική αναφορά πληρωμών προμηθευτών",scope:"COMPANY",actions:["read"]},
 {key:"reports-supplier-purchases",label:"Εταιρική αναφορά αγορών ανά προμηθευτή",scope:"COMPANY",actions:["read"]},
 {key:"reports-customer-turnover",label:"Εταιρική αναφορά τζίρου και επιστροφών πελατών",scope:"COMPANY",actions:["read"]},
 {key:"reports-delivery",label:"Εταιρική αναφορά delivery",scope:"COMPANY",actions:["read"]},
 {key:"unsold-products",label:"Απούλητα είδη καταστήματος",scope:"STORE",actions:["read"]},
 {key:"sales-journal",label:"Ημερολόγιο πωλήσεων καταστήματος",scope:"STORE",actions:["read"]},
  {key:"workforce-roles",label:"Ρόλοι σχετικοί με το κατάστημα",scope:"STORE",actions:["read"]},
  {key:"workforce-rules",label:"Κανόνες προσωπικού καταστήματος",scope:"STORE",actions:["read","manage"]},
  {key:"shift-templates",label:"Πρότυπα βαρδιών καταστήματος",scope:"STORE",actions:["read","manage"]},
  {key:"workforce-audit",label:"Ιστορικό προσωπικού καταστήματος",scope:"STORE",actions:["read"]},
  {key:"operator-profiles",label:"Δικαιώματα χειριστών POS",scope:"STORE",actions:["manage-permissions","manage-pos-access","create-employee","reset-pin","copy-permissions"]},
  {key:"staff-grants",label:"Ανάθεση πρόσβασης προβολής",scope:"STORE",actions:["manage-reads"]},
  {key:"payroll",label:"Μισθοδοσία",scope:"STORE",actions:["read","manage","rates","pay","close"]},
  {
    "key": "low-value-products",
    "label": "Προϊόντα Χαμηλής Απόδοσης",
    "scope": "STORE",
    "actions": ["read"]
  },
  {
    "key": "access",
    "label": "Χειριστές και δικαιώματα",
    "scope": "COMPANY",
    "actions": [
      "read",
      "create",
      "edit",
      "disable",
      "grant",
      "revoke"
    ]
  },
  {
    "key": "stores",
    "label": "Καταστήματα",
    "scope": "COMPANY",
    "actions": [
      "read",
      "create",
      "edit",
      "configure",
      "archive"
    ]
  },
  {
    "key": "employees",
    "label": "Εργαζόμενοι και κάρτες",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "edit",
      "disable",
      "issue-card",
      "cards.print",
      "export",
      "print"
    ]
  },
  {
    "key": "schedule",
    "label": "Πρόγραμμα βαρδιών",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "edit",
      "publish",
      "preview",
      "approve",
      "approve-exception",
      "delete",
      "export",
      "print"
    ]
  },
  {
    "key": "leaves",
    "label": "Άδειες και ρεπό",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "edit",
      "approve",
      "reject",
      "cancel",
      "delete"
    ]
  },
  {
    "key": "attendance",
    "label": "Παρουσίες και ώρες",
    "scope": "STORE",
    "actions": [
      "read",
      "clock",
      "correct",
      "approve",
      "approve-review",
      "approve-overtime",
      "export",
      "print"
    ]
  },
  {
    "key": "chat",
    "label": "Chat καταστήματος",
    "scope": "STORE",
    "actions": ["participate",
      "read",
      "send",
      "attach",
      "forward",
      "delete",
      "manage"
    ]
  },
  {
    "key": "products",
    "label": "Είδη καταστήματος",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "edit",
      "delete",
      "opening-stock",
      "price-edit",
      "import",
      "export",
      "print",
      "history",
      "bulk-edit",
      "delivery",
      "merge",
      "wholesale-price",
      "preparation",
      "stock-package",
      "destroy",
      "supplier-return",
      "stock-transfer",
      "stock-reset"
    ]
  },
  {
    "key": "product-master",
    "label": "Κεντρικές καρτέλες προϊόντων",
    "scope": "COMPANY",
    "actions": [
      "read",
      "create",
      "edit",
      "delete",
      "merge",
      "import",
      "export"
    ]
  },
  {
    "key": "product-taxonomy",
    "label": "Κατηγορίες, ΦΠΑ και ταξινομήσεις",
    "scope": "COMPANY",
    "actions": [
      "read",
      "create",
      "edit",
      "delete",
      "import",
      "export"
    ]
  },
  {
    "key": "prices",
    "label": "Τιμές και τιμοκατάλογοι",
    "scope": "STORE",
    "actions": [
      "read",
      "edit",
      "bulk-edit",
      "import",
      "export",
      "print"
    ]
  },
  {
    "key": "promotions",
    "label": "Προσφορές",
    "scope": "STORE",
    "actions": [
      "read",
      "advanced.read",
      "create",
      "edit",
      "activate",
      "publish",
      "delete"
    ]
  },
  {
    "key": "stock",
    "label": "Αποθήκη και κινήσεις",
    "scope": "STORE",
    "actions": [
      "read",
      "receive",
      "adjust",
      "waste",
      "reverse",
      "import",
      "export",
      "print"
    ]
  },
  {
    "key": "inventory",
    "label": "Απογραφή",
    "scope": "STORE",
    "actions": ["free",
      "read",
      "history.read",
      "duplicates.read",
      "expected.read",
      "count",
      "clear",
      "bulk-zero",
      "create",
      "finalize",
      "reopen",
      "delete",
      "import",
      "valuation",
      "export",
      "print"
    ]
  },
  {
    "key": "stock-transfers",
    "label": "Μεταφορές αποθήκης",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "approve",
      "dispatch",
      "receive",
      "cancel",
      "export",
      "print"
    ]
  },
  {
    "key": "recipes",
    "label": "Συνταγές",
    "scope": "COMPANY",
    "actions": [
      "read",
      "create",
      "edit",
      "delete",
      "produce",
      "export"
    ]
  },
  {
    "key": "baking",
    "label": "Ψησίματα και παραγωγή",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "finalize",
      "cancel",
      "configure",
      "export"
    ]
  },
  {
    "key": "suppliers",
    "label": "Προμηθευτές",
    "scope": "COMPANY",
    "actions": [
      "read",
      "create",
      "edit",
      "disable",
      "import",
      "export"
    ]
  },
  {
    "key": "store-suppliers",
    "label": "Προμηθευτές από κατάστημα",
    "scope": "STORE",
    "actions": ["create"]
  },
  {
    "key": "supplier-price-comparison",
    "label": "Σύγκριση προμηθευτών",
    "scope": "STORE",
    "actions": [
      "read",
      "compare",
      "export",
      "print"
    ]
  },
  {
    "key": "order-suggestions",
    "label": "Προτάσεις παραγγελίας",
    "scope": "STORE",
    "actions": [
      "read",
      "calculate",
      "edit",
      "approve",
      "send",
      "export",
      "print"
    ]
  },
  {
    "key": "purchase-orders",
    "label": "Παραγγελίες αγορών",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "edit",
      "approve",
      "send",
      "cancel",
      "export",
      "print"
    ]
  },
  {
    "key": "invoices",
    "label": "Αγορές και τιμολόγια",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "upload-original",
      "fetch-original",
      "email",
      "value-only",
      "correct-supplier",
      "supplier-lookup",
      "supplier-lookup-official",
      "supplier-create",
      "mydata-prefill",
      "sync-mydata",

      "edit",
      "approve",
      "reopen",
      "cancel",
      "archive",
      "delete-draft",
      "delete",
      "credit",
      "export",
      "print"
    ]
  },
  {
    "key": "invoice-inbox",
    "label": "Θυρίδα και πρωτότυπα",
    "scope": "STORE",
    "actions": [
      "read",
      "upload",
      "download",
      "sync",
      "review",
      "delete",
      "export",
      "print"
    ]
  },
  {
    "key": "invoice-ai",
    "label": "Ανάγνωση και βοηθός τιμολογίων",
    "scope": "STORE",
    "actions": [
      "read",
      "photo-preview",
      "original-preview",
      "submit",
      "recheck",
      "correct",
      "link",
      "approve"
    ]
  },
  {
    "key": "monthly-invoice-audit",
    "label": "Μηνιαίος έλεγχος τιμολογίων",
    "scope": "STORE",
    "actions": [
      "read",
      "calculate",
      "approve",
      "export",
      "print",
      "email"
    ]
  },
  {
    "key": "monthly-inventory",
    "label": "Μηνιαία απογραφή και εξουσιοδότηση",
    "scope": "STORE",
    "actions": [
      "read",
      "grant",
      "revoke",
      "trigger",
      "finalize",
      "export"
    ]
  },
  {
    "key": "sales",
    "label": "Πωλήσεις",
    "scope": "STORE",
    "actions": [
      "read",
      "cancel",
      "return",
      "reverse",
      "export",
      "print"
    ]
  },
  {
    "key": "shifts",
    "label": "Βάρδιες και ταμεία",
    "scope": "STORE",
    "actions": [
      "read",
      "open",
      "close",
      "force-close",
      "closing-count",
      "export",
      "print"
    ]
  },
  {
    "key": "payments",
    "label": "Πληρωμές",
    "scope": "STORE",
    "actions": [
      "advance-allocate",
      "read",
      "import-kiosk",
      "tickets-manage",
      "supplier",
      "expense",
      "cash",
      "correct-method",
      "correct-method-closed",
      "cash-transfer",
      "expense-document",
      "business-picture",
      "bank-file",
      "card-bank",
      "owner-withdrawal",
      "correct",
      "cancel",
      "export",
      "print"
    ]
  },
  {
    "key": "cash",
    "label": "Έλεγχος ταμείων",
    "scope": "STORE",
    "actions": [
      "photos",
      "read",
      "investigate",
      "review",
      "explain",
      "confirm-shortage",
      "reopen",
      "export",
      "print"
    ]
  },
  {
    "key": "cash-transfers",
    "label": "Μεταφορές μετρητών",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "confirm",
      "cancel",
      "export",
      "print"
    ]
  },
  {
    "key": "banking",
    "label": "Τράπεζες και συμφωνίες",
    "scope": "COMPANY",
    "actions": [
      "read",
      "create",
      "edit",
      "import",
      "match",
      "approve",
      "reverse",
      "export"
    ]
  },
  {
    "key": "approvals",
    "label": "Εκκρεμείς επιβεβαιώσεις",
    "scope": "STORE",
    "actions": ["decide",
      "read",
      "expense-confirm",
      "supplier-recovery",
      "approve",
      "reject",
      "request-proof",
      "reverse"
    ]
  },
  {
    "key": "customers",
    "label": "Πελάτες και οφειλές",
    "scope": "COMPANY",
    "actions": [
      "read",
      "create",
      "edit",
      "disable",
      "receive",
      "adjust",
      "import",
      "export",
      "print"
    ]
  },
  {
    "key": "audience",
    "label": "Κάρτες κοινού και επιβράβευση",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "edit",
      "issue",
      "disable",
      "configure",
      "export",
      "print"
    ]
  },
  {
    "key": "online-orders",
    "label": "Online παραγγελίες",
    "scope": "STORE",
    "actions": [
      "read",
      "accept",
      "edit",
      "reject",
      "dispatch",
      "complete",
      "configure",
      "export"
    ]
  },
  {
    "key": "table-service",
    "label": "Τραπέζια και σερβιτόροι",
    "scope": "STORE",
    "actions": ["manage",
      "read",
      "create",
      "edit",
      "transfer",
      "close",
      "configure",
      "export",
      "print"
    ]
  },
  {
    "key": "wholesale",
    "label": "Χονδρική B2B",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "edit",
      "approve",
      "send",
      "cancel",
      "configure",
      "export",
      "print"
    ]
  },
  {
    "key": "store-email",
    "label": "Email καταστήματος",
    "scope": "STORE",
    "actions": [
      "read"
    ]
  },
  {
    "key": "handover",
    "label": "Παράδοση βάρδιας",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "acknowledge",
      "edit",
      "delete",
      "export"
    ]
  },
  {
    "key": "pending",
    "label": "Κέντρο εκκρεμοτήτων",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "assign",
      "edit",
      "resolve",
      "delete",
      "export"
    ]
  },
  {
    "key": "analytics",
    "label": "Πωλήσεις, κέρδος και margin",
    "scope": "STORE",
    "actions": [
      "read",
      "calculate",
      "export",
      "print",
      "email"
    ]
  },
  {
    "key": "reports",
    "label": "Αναφορές",
    "scope": "STORE",
    "actions": [
      "read",
      "generate",
      "export",
      "print",
      "email"
    ]
  },
  {
    "key": "automatic-reports",
    "label": "Αυτόματες αναφορές",
    "scope": "STORE",
    "actions": [
      "read",
      "configure",
      "recipients",
      "send",
      "disable"
    ]
  },
  {
    "key": "video",
    "label": "Κάμερες και Video Audit",
    "scope": "STORE",
    "actions": ["manage",
      "read",
      "playback",
      "export",
      "annotate",
      "configure"
    ]
  },
  {
    "key": "devices",
    "label": "Συσκευές και διασυνδέσεις",
    "scope": "STORE",
    "actions": [
      "read",
      "pair",
      "configure",
      "disconnect",
      "diagnose"
    ]
  },
  {
    "key": "scanner",
    "label": "Σάρωση παραστατικών",
    "scope": "STORE",
    "actions": [
      "read",
      "scan",
      "install",
      "configure"
    ]
  },
  {
    "key": "printers",
    "label": "Εκτυπώσεις και ετικέτες",
    "scope": "STORE",
    "actions": [
      "read",
      "print",
      "install",
      "configure"
    ]
  },
  {
    "key": "parameters",
    "label": "Παράμετροι επιχείρησης",
    "scope": "COMPANY",
    "actions": [
      "read",
      "edit",
      "configure"
    ]
  },
  {
    "key": "backups",
    "label": "Αντίγραφα ασφαλείας",
    "scope": "COMPANY",
    "actions": [
      "read",
      "create",
      "download",
      "restore",
      "configure"
    ]
  },
  {
    "key": "assistant",
    "label": "Βοηθός ιδιοκτήτη",
    "scope": "STORE",
    "actions": [
      "read",
      "ask",
      "export"
    ]
  },
  {
    "key": "wallet",
    "label": "Πιστώσεις και χρεώσεις AI",
    "scope": "COMPANY",
    "actions": [
      "read",
      "fund",
      "settle",
      "configure",
      "export"
    ]
  },
  {
    "key": "support",
    "label": "Υποστήριξη και συντήρηση",
    "scope": "STORE",
    "actions": [
      "read",
      "create",
      "attach",
      "diagnose",
      "resolve"
    ]
  },
  {
    "key": "recording",
    "label": "Καταγραφή οθόνης",
    "scope": "STORE",
    "actions": [
      "read",
      "record",
      "export",
      "delete"
    ]
  },
  {
    "key": "radio",
    "label": "Online ραδιόφωνο",
    "scope": "STORE",
    "actions": [
      "read",
      "play",
      "control",
      "configure"
    ]
  },
  {
    "key": "lifecycle",
    "label": "Αρχειοθέτηση και κύκλος καταστήματος",
    "scope": "COMPANY",
    "actions": [
      "read",
      "preview",
      "archive",
      "restore",
      "reset",
      "delete"
    ]
  }
].map(entry=>Object.freeze({...entry,actions:Object.freeze(entry.actions)})));
export const backofficePermissionKey=(functionKey,action)=>`${functionKey}.${action}`;
export function functionDefinition(key){return backofficeFunctionCatalogue.find(entry=>entry.key===key)||null}
