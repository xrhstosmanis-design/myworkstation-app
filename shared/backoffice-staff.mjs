import {ownerAreaActions} from './backoffice-owner-areas.mjs';
import {ownerToolActions,ownerToolCapabilities} from './backoffice-owner-tools.mjs';
import {ownerProductActions,ownerProductCapabilities,ownerProductRequest} from './backoffice-owner-products.mjs';
import {storeWriteCapabilities,storeWritePermissionSections,storeWriteRequest} from './backoffice-staff-store-actions.mjs';
import {partnerCapabilities} from './backoffice-partner.mjs';
import {slowStockCapabilities,slowStockRequestCapability,slowStockLabel} from './slow-stock-report.mjs';
import {negativeMarginCapability} from './negative-margin-report.mjs';
import {operationalFinancialCapabilities,operationalFinancialReports,operationalFinancialRequestCapability} from './financial-consumption.mjs';
import {finalPassiveStoreActions,finalPassiveStoreRequest} from './backoffice-staff-final-passive.mjs';
import {storeReportCapabilities,storeReportNames,storeReportLabels,storeReportRequestCapability} from './backoffice-staff-reports.mjs';
import {expectedReceiptAction} from './supplier-expected-receipts.mjs';
// Profiles are starting suggestions, never authorization ceilings or an
// implicit grant. Only the explicit persisted store capabilities authorize.
export const staffProfiles=Object.freeze({
  MANAGER:{label:'Υπεύθυνος',capabilities:['inventory.read','inventory.count','cash.read']},
  STOCKTAKER:{label:'Υπάλληλος / Απογραφέας',capabilities:['inventory.read','inventory.count']},
  AUDITOR:{label:'Ελεγκτής',capabilities:['cash.read']},
  PARTNER:{label:'Συνέταιρος · δικαιώματα ανά κατάστημα',capabilities:partnerCapabilities}
});
export const staffDelegatableReadKeys=Object.freeze([
  'products.read','inventory.read','invoices.read','sales.read','shifts.read',
  'stock.read','inventory.duplicates.read','order-suggestions.read','low-value-products.read','supplier-price-comparison.read',
  'inventory.history.read','inventory.expected.read','unsold-products.read',
  'analytics.read','promotions.read','stock-transfers.read',
  'monthly-inventory.read','monthly-invoice-audit.read','pending.read',
  'handover.read','printers.read','baking.read','online-orders.read','table-service.read',
  'radio.read','video.read','wholesale.read','invoice-ai.read'
]);
export const staffReadDelegationCapability='staff-grants.manage-reads';

export const centralReportsCapability='central-reports.read';

export const claudeUseCapability='claude.use';
// Whole-company screens, each one an explicit choice for this one operator. They
// change data shared by every store, and the catalogue says so.
export const cashPhotosCapability='cash.photos';
export const staffCapabilities=Object.freeze([...ownerAreaActions.map(area=>area.key),'store-email.read',cashPhotosCapability,centralReportsCapability,claudeUseCapability,...storeWriteCapabilities,...slowStockCapabilities,negativeMarginCapability,...operationalFinancialCapabilities,staffReadDelegationCapability,'inventory.read','inventory.duplicates.read','inventory.history.read','inventory.expected.read','inventory.valuation','inventory.export','inventory.count','inventory.create','inventory.finalize','inventory.clear','inventory.bulk-zero','inventory.delete','cash.read','cash.review','products.read','products.print','products.price-edit','products.edit','products.create','products.opening-stock',...ownerProductCapabilities,...ownerToolCapabilities,'sales.read','invoices.read','invoices.upload-original','invoices.fetch-original','invoices.sync-mydata','invoices.email','invoices.create','invoices.value-only','invoices.correct-supplier','invoices.supplier-lookup','invoices.supplier-lookup-official','invoices.supplier-create','invoices.mydata-prefill','invoices.edit','invoices.approve','invoices.reopen','invoices.archive','invoices.delete-draft','invoices.cancel','payments.read','payments.tickets-manage','payments.import-kiosk','payments.supplier','payments.advance-allocate','payments.expense','payments.cash','payments.correct-method','payments.correct-method-closed','payments.cash-transfer','payments.owner-withdrawal','sales.cancel','shifts.read','shifts.export','shifts.print','shifts.close','shifts.force-close','shifts.closing-count','supplier-price-comparison.read','low-value-products.read','order-suggestions.read','analytics.read','handover.read','employees.read','employees.create','employees.cards.print','employees.edit','operator-profiles.manage-permissions','operator-profiles.manage-pos-access','operator-profiles.create-employee','operator-profiles.reset-pin','operator-profiles.copy-permissions','schedule.read','schedule.export','schedule.print','schedule.create','schedule.edit','schedule.preview','schedule.approve','schedule.publish','schedule.approve-exception','attendance.read','attendance.clock','attendance.export','attendance.print','attendance.correct','attendance.approve-review','attendance.approve-overtime','leaves.read','leaves.create','leaves.approve','leaves.reject','leaves.cancel','stock.read','payroll.read','payroll.manage','payroll.rates','payroll.pay','payroll.close','pending.read','promotions.read','promotions.publish','promotions.advanced.read','baking.read','monthly-invoice-audit.read','online-orders.read','table-service.read','stock-transfers.read','invoice-ai.read','invoice-ai.photo-preview','invoice-ai.original-preview','wholesale.read','video.read','printers.read','chat.read','radio.read','approvals.read','approvals.expense-confirm','approvals.supplier-recovery','monthly-inventory.read','workforce-roles.read','workforce-rules.read','workforce-rules.manage','shift-templates.read','shift-templates.manage','workforce-audit.read','unsold-products.read','sales-journal.read',...storeReportCapabilities,...finalPassiveStoreActions.map(action=>action.key)]);
export const staffPermissionSections=Object.freeze([...storeWritePermissionSections,
 {key:'central-reports',label:'Κεντρικές αναφορές',actions:[{key:centralReportsCapability,label:'Προβολή κεντρικών αναφορών',description:'Τζίρος, έξοδα και πωλήσεις ειδών μόνο για τα καταστήματα στα οποία ενεργοποιήθηκε το δικαίωμα.'}]},
 {key:'central-promotions',label:'Κεντρικές προσφορές',actions:[{key:'promotions.publish',label:'Δημοσίευση προσφορών',description:'Δημοσιεύει προσφορές στα καταστήματα όπου έχει εκχωρηθεί αυτό το δικαίωμα.'}]},
 {key:'owner-withdrawals',label:'Αναλήψεις ιδιοκτήτη',actions:[{key:'payments.owner-withdrawal',label:'Καταχώριση ανάληψης ιδιοκτήτη',description:'Καταχωρίζει παραλαβή μετρητών από ιδιοκτήτη σε ανοικτή ή κλεισμένη βάρδια του καταστήματος, με προεπισκόπηση και συμβάν.',requires:['payments.read','shifts.read']}]},
 {key:'final-passive',label:'Πρόσθετες παθητικές προβολές',actions:finalPassiveStoreActions.map(({modules,...action})=>action)},
 {key:'financial-slow-stock',label:slowStockLabel,actions:[{key:slowStockCapabilities[0],label:'Ανάγνωση υψηλού αποθέματος / χαμηλών πωλήσεων'},{key:slowStockCapabilities[1],label:'Αποστολή αναφοράς με email',description:'Απαιτεί και το αντίστοιχο δικαίωμα ανάγνωσης.'}]},
 {key:'financial-negative-margin',label:'Οικονομικές αναφορές · Αρνητικό margin',actions:[{key:negativeMarginCapability,label:'Είδη με αρνητικό margin',description:'Ανάγνωση κόστους και καθαρής λιανικής μόνο στο επιλεγμένο κατάστημα.'}]},
 {key:'financial-consumption',label:'Οικονομικές αναφορές · Καταστροφές / Ιδιοκατανάλωση',actions:Object.values(operationalFinancialReports).map(r=>({key:r.capability,label:r.label+' · αξίες αγοράς και πώλησης',description:'Προβολή μόνο του επιλεγμένου καταστήματος με ανεξάρτητη εκχώρηση, χωρίς καταχώριση ή αλλαγή αποθέματος.'}))},
 {key:'store-reports',label:'Αναφορές επιλεγμένου καταστήματος',actions:storeReportCapabilities.map((key,i)=>({key,label:storeReportLabels[i]+' καταστήματος',description:storeReportNames[i]==='payroll-expenses'?'Βλέπει ονόματα υπαλλήλων, ποσά και αιτιολογίες εξόδων μόνο για το επιλεγμένο κατάστημα. Η αναφορά αφορά καταγεγραμμένες κινήσεις και συνδεδεμένες πληρωμές.':'Βλέπει την αναφορά και τις διαθέσιμες οικονομικές αξίες μόνο του επιλεγμένου καταστήματος, χωρίς αλλαγές ή εξαγωγή.'}))},
 {key:'sales-extra',label:'Πρόσθετες προβολές πωλήσεων',actions:[
  {key:'unsold-products.read',label:'Προβολή απούλητων ειδών καταστήματος',description:'Βλέπει τα ενεργά απούλητα είδη του καταστήματος στο επιλεγμένο διάστημα, χωρίς κόστη ή αλλαγές.'},
  {key:'sales-journal.read',label:'Προβολή ημερολογίου πωλήσεων και οικονομικών στοιχείων',description:'Βλέπει έως 500 κινήσεις με ποσά, πελάτες, ιστορικό χειριστή, πληρωμές και γραμμές, χωρίς ακύρωση ή επιστροφές.'}
 ]},
  {key:'workforce-settings',label:'Προσωπικό καταστήματος',actions:[
    {key:'workforce-roles.read',label:'Προβολή σχετικών ρόλων καταστήματος',description:'Βλέπει μόνο ρόλους εργαζομένων και προτύπων του επιλεγμένου καταστήματος, με τοπικά πλήθη.'},
    {key:'workforce-rules.read',label:'Προβολή κανόνων προσωπικού καταστήματος',description:'Βλέπει κανόνες των ορατών εργαζομένων του καταστήματος, χωρίς αλλαγές.'},
    {key:'workforce-rules.manage',label:'Διαχείριση κανόνων προσωπικού',description:'Δημιουργεί, ενημερώνει και αλλάζει κατάσταση κανόνων εργαζομένων που ανήκουν αποκλειστικά στο επιλεγμένο κατάστημα.',requires:['workforce-rules.read']},
    {key:'shift-templates.read',label:'Προβολή προτύπων βαρδιών καταστήματος',description:'Βλέπει πρότυπα και πλήθη αναθέσεων μόνο του επιλεγμένου καταστήματος.'},
    {key:'shift-templates.manage',label:'Διαχείριση προτύπων βαρδιών',description:'Δημιουργεί, ενημερώνει και ενεργοποιεί ή απενεργοποιεί πρότυπα του επιλεγμένου καταστήματος.',requires:['shift-templates.read']},
    {key:'workforce-audit.read',label:'Προβολή ιστορικού προσωπικού καταστήματος',description:'Βλέπει έως 100 πρόσφατες περιγραφικές ενέργειες του καταστήματος, χωρίς εσωτερικά JSON ή στοιχεία πρόσβασης.'}
  ]},
  {key:'store-email',label:'Email καταστήματος',actions:[
    {key:'store-email.read',label:'Προβολή email καταστήματος',description:'Βλέπει τα εισερχόμενα και τα συνημμένα του email που έχει συνδέσει ο ιδιοκτήτης. Η αποστολή τιμολογίου στη θυρίδα θέλει και τη «Μεταφόρτωση πρωτοτύπου στη θυρίδα».',requires:['invoices.read']}
  ]},
  {key:'chat',label:'Chat καταστήματος',actions:[
    {key:'chat.read',label:'Προβολή μηνυμάτων Chat',description:'Βλέπει μηνύματα, θέματα, αναζήτηση και προεπισκόπηση συνημμένων του επιλεγμένου καταστήματος, χωρίς αποστολή, λήψη αρχείων ή αλλαγή κατάστασης.'},
    ...ownerToolActions('chat')
  ]},
  {key:'radio',label:'Online Ράδιο',actions:[
    {key:'radio.read',label:'Προβολή κατάστασης ραδιοφώνου',description:'Βλέπει την κατάσταση και τα ονόματα επιτρεπόμενων σταθμών του επιλεγμένου καταστήματος, χωρίς αναπαραγωγή ή ρυθμίσεις.'}
  ]},
  {key:'approvals',label:'Εκκρεμείς επιβεβαιώσεις',actions:[
    {key:'approvals.supplier-recovery',label:'Σύνδεση υπάρχοντος εξόδου ως έναντι προμηθευτή',requires:['approvals.read']},
    {key:'approvals.expense-confirm',label:'Επιβεβαίωση λοιπών εξόδων',requires:['approvals.read']},
    {key:'approvals.read',label:'Προβολή εκκρεμών επιβεβαιώσεων',description:'Βλέπει εκκρεμείς πληρωμές προμηθευτών, έξοδα και τραπεζικές κινήσεις μόνο του επιλεγμένου καταστήματος, χωρίς έγκριση ή αλλαγή.'},
    ...ownerToolActions('approvals')
  ]},
  {key:'wholesale',label:'Χονδρική',actions:[
    {key:'wholesale.read',label:'Προβολή παραγγελιών χονδρικής',description:'Βλέπει τις καταχωρισμένες παραγγελίες χονδρικής και την ανάλυσή τους στο επιλεγμένο κατάστημα.'}
  ]},
  {key:'video',label:'Κάμερες',actions:[
    {key:'video.read',label:'Προβολή κατάστασης καμερών',description:'Βλέπει την κατάσταση σύνδεσης και τα ονόματα/ζώνες καμερών του επιλεγμένου καταστήματος, χωρίς σύνδεση ή αναπαραγωγή βίντεο.'},
    ...ownerToolActions('video')
  ]},
  {key:'printers',label:'Εκτυπώσεις παραγωγής',actions:[
    {key:'printers.read',label:'Προβολή κατάστασης εκτυπώσεων',description:'Βλέπει τις πρόσφατες εργασίες εκτύπωσης του επιλεγμένου καταστήματος, χωρίς ρυθμίσεις σύνδεσης ή νέα εκτύπωση.'}
  ]},
  {key:'stock-transfers',label:'Μεταφορές αποθήκης',actions:[
    {key:'stock-transfers.read',label:'Προβολή μεταφορών και υπολοίπων',description:'Βλέπει τα υπόλοιπα μεταφορών, τις εκκρεμείς εισπράξεις και το ιστορικό εξωτερικών μεταφορών του επιλεγμένου καταστήματος.'}
  ]},
  {key:'invoice-ai',label:'Αναγνώσεις τιμολογίων',actions:[
    {key:'invoice-ai.original-preview',label:'Βοηθός αποθηκευμένου πρωτοτύπου',description:'Ανοίγει το συνδεδεμένο πρωτότυπο του επιλεγμένου πρόχειρου στο κατάστημα και επιτρέπει ανάλυση με το πορτοφόλι AI.',requires:['invoices.edit']},
    {key:'invoice-ai.photo-preview',label:'Ανάγνωση φωτογραφιών στο πρόχειρο τιμολογίου',description:'Χρησιμοποιεί τον χρεώσιμο Βοηθό σε ανοικτό χειροκίνητο πρόχειρο του καταστήματος.',requires:['invoices.edit']},
    {key:'invoice-ai.read',label:'Προβολή αποθηκευμένων αναγνώσεων',description:'Βλέπει τις αποθηκευμένες αναγνώσεις και τα εμφανιζόμενα διαγνωστικά του επιλεγμένου καταστήματος, χωρίς νέα ανάγνωση ή καταχώριση.'}
  ]},
  {key:'online-orders',label:'Online παραγγελίες',actions:[
    {key:'online-orders.read',label:'Προβολή Online παραγγελιών',description:'Βλέπει τις Online παραγγελίες και τις συνδεδεμένες πωλήσεις, πληρωμές και κινήσεις του επιλεγμένου καταστήματος.'}
  ]},
  {key:'table-service',label:'Τραπέζια',actions:[
    {key:'table-service.read',label:'Προβολή τραπεζιών και παρασκευής',description:'Βλέπει τραπέζια, παραγγελίες, ιστορικό και ουρές παρασκευής του επιλεγμένου καταστήματος.'},
    ...ownerToolActions('tables')
  ]},
  {key:'baking',label:'Ψησίματα',actions:[
    {key:'baking.read',label:'Προβολή ψησιμάτων',description:'Βλέπει διαθέσιμα ψημένα/άψητα είδη και το πρόσφατο ιστορικό ψησιμάτων του επιλεγμένου καταστήματος.'}
  ]},
  {key:'monthly-inventory',label:'Μηνιαία απογραφή',actions:[
    {key:'monthly-inventory.read',label:'Προβολή κατάστασης μηνιαίας απογραφής',description:'Βλέπει την καταχωρισμένη κατάσταση εξουσιοδότησης του επιλεγμένου καταστήματος, χωρίς προσωπική ενεργοποίηση ή λήψη απογραφής.'}
  ]},
  {key:'monthly-invoice-audit',label:'Μηνιαίος έλεγχος',actions:[
    {key:'monthly-invoice-audit.read',label:'Προβολή μηνιαίου ελέγχου τιμολογίων',description:'Βλέπει τον έλεγχο τιμολογίων μήνα και τα εκκρεμή πρωτότυπα του επιλεγμένου καταστήματος.'}
  ]},
  {key:'pending',label:'Εκκρεμότητες Chat',actions:[
    {key:'pending.read',label:'Προβολή εκκρεμοτήτων Chat',description:'Βλέπει τις εκκρεμότητες Chat και την κατάστασή τους στο επιλεγμένο κατάστημα.'}
  ]},
  {key:'promotions',label:'Προσφορές',actions:[
    {key:'promotions.advanced.read',label:'Προηγμένες αναλύσεις προσφορών',description:'Προβολή και εξαγωγή της αναφοράς μόνο για το επιλεγμένο κατάστημα.'},
    {key:'promotions.read',label:'Προβολή προσφορών και απόδοσης',description:'Βλέπει τις προσφορές και τις πωλήσεις προσφορών του επιλεγμένου καταστήματος.'}
  ]},
  {key:'staff-read-delegation',label:'Ανάθεση πρόσβασης προβολής',actions:[
    {key:staffReadDelegationCapability,label:'Ανάθεση δικαιωμάτων προβολής',description:'Εκχωρεί σε υφιστάμενους υπαλλήλους μόνο προβολές που έχει επιλέξει ο Ιδιοκτήτης για το κατάστημα.'}
  ]},
  {key:'operator-profiles',label:'Χειριστές POS',actions:[{key:'operator-profiles.manage-permissions',label:'Αλλαγή δικαιωμάτων χειριστών POS',description:'Αλλάζει τις επιλογές POS υπαλλήλων στο επιλεγμένο κατάστημα.'},{key:'operator-profiles.copy-permissions',label:'Αντιγραφή δικαιωμάτων POS μεταξύ χειριστών',description:'Αντιγράφει μόνο τα δικαιώματα POS μεταξύ δύο ενεργών χειριστών υπαλλήλων του επιλεγμένου καταστήματος.',requires:['operator-profiles.manage-permissions']},{key:'operator-profiles.reset-pin',label:'Αλλαγή PIN υπάρχοντος χειριστή',description:'Ορίζει νέο PIN για ενεργό χειριστή υπάλληλο στο επιλεγμένο κατάστημα.',requires:['operator-profiles.manage-permissions']},{key:'operator-profiles.create-employee',label:'Δημιουργία χειριστή POS με αρχικό PIN',requires:['operator-profiles.manage-permissions']},{key:'operator-profiles.manage-pos-access',label:'Ενεργοποίηση και απενεργοποίηση πρόσβασης POS',description:'Αλλάζει τη συνολική πρόσβαση στο POS υπαλλήλων του επιλεγμένου καταστήματος.',requires:['operator-profiles.manage-permissions']}]},
  {key:'employees',label:'Προσωπικό',actions:[
    {key:'payroll.read',label:'Προβολή μισθοδοσίας',description:'Βλέπει προεπισκόπηση μισθοδοσίας, περιόδους, ποσά πληρωμών και υπόλοιπα του επιλεγμένου καταστήματος.'},
    {key:'payroll.manage',label:'Δημιουργία μισθοδοσίας',description:'Δημιουργεί και επανυπολογίζει την περίοδο μισθοδοσίας και συνδέει έξοδα ταμείου με εργαζόμενο, στο επιλεγμένο κατάστημα.',requires:['payroll.read']},
    {key:'payroll.rates',label:'Ορισμός αμοιβής εργαζομένων',description:'Ορίζει ποσό ανά ώρα, ημερομίσθιο ή μηνιαίο ποσό για εργαζομένους του επιλεγμένου καταστήματος.',requires:['payroll.read']},
    {key:'payroll.pay',label:'Πληρωμή μισθοδοσίας',description:'Καταχωρίζει πληρωμές έως το υπόλοιπο κάθε εργαζομένου. Για μετρητά από βάρδια χρειάζεται και το δικαίωμα πληρωμών με μετρητά.',requires:['payroll.read']},
    {key:'payroll.close',label:'Οριστικό κλείδωμα μισθοδοσίας',description:'Κλειδώνει εξοφλημένη περίοδο. Μετά δεν γίνονται αλλαγές.',requires:['payroll.read']},
    {key:'schedule.create',label:'Δημιουργία πρόχειρου προγράμματος βαρδιών',requires:['schedule.read']},
    {key:'schedule.edit',label:'Επεξεργασία αναθέσεων βάρδιας',requires:['schedule.read']},
    {key:'schedule.preview',label:'Προεπισκόπηση προγράμματος',requires:['schedule.read']},
    {key:'schedule.approve',label:'Έγκριση προγράμματος',requires:['schedule.read']},
    {key:'schedule.approve-exception',label:'Έγκριση εξαίρεσης προγράμματος βαρδιών',requires:['schedule.read']},
    {key:'schedule.publish',label:'Δημοσίευση προγράμματος βαρδιών',requires:['schedule.read']},
    {key:'schedule.export',label:'Εξαγωγή εμφανιζόμενου προγράμματος βαρδιών',requires:['schedule.read']},
    {key:'schedule.print',label:'Εκτύπωση εμφανιζόμενου προγράμματος βαρδιών',requires:['schedule.read']},
    {key:'schedule.read',label:'Προβολή προγράμματος',description:'Βλέπει το πρόγραμμα και τις αναθέσεις του επιλεγμένου καταστήματος.'},
    {key:'attendance.clock',label:'Χειροκίνητη έναρξη και λήξη παρουσίας',requires:['attendance.read']},
    {key:'attendance.correct',label:'Διόρθωση ωρών παρουσίας',requires:['attendance.read']},
    {key:'attendance.approve-review',label:'Έγκριση ελέγχου παρουσίας',requires:['attendance.read']},
    {key:'attendance.approve-overtime',label:'Έγκριση παρουσίας άνω των 8 ωρών',requires:['attendance.read']},
    {key:'attendance.print',label:'Εκτύπωση εμφανιζόμενων παρουσιών',description:'Εκτυπώνει τις εμφανιζόμενες παρουσίες της επιλεγμένης ημέρας στο επιλεγμένο κατάστημα.',requires:['attendance.read']},
    {key:'attendance.export',label:'Εξαγωγή εμφανιζόμενων παρουσιών σε CSV',description:'Εξάγει τις εμφανιζόμενες παρουσίες της επιλεγμένης ημέρας στο επιλεγμένο κατάστημα.',requires:['attendance.read']},
    {key:'attendance.read',label:'Προβολή παρουσιών',description:'Βλέπει τις ώρες παρουσίας του επιλεγμένου καταστήματος.'},
    {key:'leaves.create',label:'Καταχώριση αίτησης άδειας ή ρεπό',requires:['leaves.read']},
    {key:'leaves.approve',label:'Έγκριση άδειας ή ρεπό',requires:['leaves.read']},
    {key:'leaves.reject',label:'Απόρριψη άδειας ή ρεπό',requires:['leaves.read']},
    {key:'leaves.cancel',label:'Ακύρωση εκκρεμούς αίτησης άδειας ή ρεπό',requires:['leaves.read']},
    {key:'leaves.read',label:'Προβολή αδειών και ρεπό',description:'Βλέπει τις αιτήσεις αδειών και ρεπό του επιλεγμένου καταστήματος.'},
    {key:'employees.create',label:'Δημιουργία εργαζομένου καταστήματος',description:'Δημιουργεί καρτέλα εργαζομένου χωρίς PIN ή δικαιώματα πρόσβασης.',requires:['employees.read']},
    {key:'employees.cards.print',label:'Επανεκτύπωση καρτών εργαζομένων',description:'Εκτυπώνει ενεργές, ήδη εκδομένες κάρτες στο κατάστημα βάσης.',requires:['employees.read']},
    {key:'employees.edit',label:'Αλλαγή επικοινωνίας και διαθεσιμότητας εργαζομένων',description:'Επεξεργάζεται τα στοιχεία επικοινωνίας και τη διαθεσιμότητα των εργαζομένων του επιλεγμένου καταστήματος.',requires:['employees.read']},
    {key:'employees.read',label:'Προβολή εργαζομένων',description:'Βλέπει τα στοιχεία επικοινωνίας, τους ρόλους και τη διαθεσιμότητα εργαζομένων του επιλεγμένου καταστήματος.'}
  ]},
  {key:'handover',label:'Παράδοση βάρδιας',actions:[
    {key:'handover.read',label:'Προβολή παραδόσεων βάρδιας',description:'Βλέπει τα μηνύματα παράδοσης και τα συνημμένα του επιλεγμένου καταστήματος.'}
  ]},
  {key:'invoices',label:'Τιμολόγια',actions:[
    {key:'invoices.read',label:'Προβολή και εξαγωγή παραστατικών',description:'Βλέπει τη θυρίδα, τα πρωτότυπα και τις αγορές του καταστήματος.'},
    {key:'invoices.value-only',label:'Καταχώριση πρόχειρου τιμολογίου μόνο με αξίες',description:'Καταχωρίζει αξία και ΦΠΑ προμηθευτή στο επιλεγμένο κατάστημα, χωρίς γραμμές, απόθεμα ή πληρωμή.',requires:['invoices.read']},
    {key:'invoices.email',label:'Αποστολή παραγγελίας στον προμηθευτή',requires:['invoices.read']},
    {key:'invoices.create',label:'Δημιουργία πρόχειρου τιμολογίου',requires:['invoices.read']},
    {key:'invoices.upload-original',label:'Μεταφόρτωση πρωτοτύπου στη θυρίδα',description:'Αρχειοθετεί φωτογραφία ή PDF στο επιλεγμένο κατάστημα, χωρίς καταχώριση αγοράς.',requires:['invoices.read']},
    {key:'invoices.fetch-original',label:'Λήψη πρωτότυπου PDF παρόχου myDATA',description:'Επισυνάπτει το επαληθευμένο πρωτότυπο σε υπάρχουσα εγγραφή θυρίδας του επιλεγμένου καταστήματος.',requires:['invoices.read']},
    {key:'invoices.sync-mydata',label:'Χειροκίνητη λήψη εισερχομένων myDATA',description:'Παραλαμβάνει εγγραφές στη θυρίδα εταιρείας με ένα κατάστημα. Η σύνδεση myDATA πρέπει να είναι ήδη ενεργή.',requires:['invoices.read']},
    {key:'invoices.correct-supplier',label:'Διόρθωση προμηθευτή τιμολογίου',requires:['invoices.read']},
    {key:'invoices.supplier-lookup',label:'Εύρεση προμηθευτή με ΑΦΜ',requires:['invoices.read']},
    {key:'invoices.supplier-lookup-official',label:'Επίσημος έλεγχος ΑΦΜ στην ΑΑΔΕ',description:'Εκτελεί έλεγχο μόνο με την ήδη ενεργή σύνδεση ΑΑΔΕ του επιλεγμένου καταστήματος.',requires:['invoices.supplier-lookup']},
    {key:'invoices.supplier-create',label:'Δημιουργία προμηθευτή από τιμολόγιο myDATA',requires:['invoices.supplier-lookup']},
    {key:'invoices.mydata-prefill',label:'Συμπλήρωση γραμμών από myDATA',requires:['invoices.edit']},
    {key:'invoices.edit',label:'Επεξεργασία πρόχειρου τιμολογίου',description:'Διορθώνει στοιχεία και γραμμές ανοικτού πρόχειρου, με υπάρχοντα είδη. Δεν αλλάζει καταχωρισμένη αγορά ή καρτέλα προϊόντος.',requires:['invoices.read']},
    {key:'invoices.approve',label:'Έγκριση και καταχώριση τιμολογίου',description:'Οριστικοποιεί ελεγμένη αγορά, ενημερώνει απόθεμα και εφαρμόζει τις λιανικές που επιλέγει ο χρήστης από το τιμολόγιο, με τους υπάρχοντες ελέγχους. Δεν παρακάμπτει διαφορά συνόλων.',requires:['invoices.read']},
    {key:'invoices.reopen',label:'Επαναφορά οριστικοποιημένου τιμολογίου',description:'Επαναφέρει το ίδιο τιμολόγιο για διόρθωση με αιτιολογία, προεπισκόπηση και αντιστροφή των σχετικών κινήσεων αποθήκης.',requires:['invoices.read']},
    {key:'invoices.archive',label:'Αρχειοθέτηση πρόχειρου τιμολογίου',description:'Αρχειοθετεί πρόχειρα myDATA χωρίς καταχώριση, ένα ή πολλά μαζί. Δεν αλλάζει απόθεμα ή πληρωμές.',requires:['invoices.read']},
    {key:'invoices.delete-draft',label:'Διαγραφή πρόχειρου και φωτογραφίας τιμολογίου',description:'Διαγράφει οριστικά πρόχειρο που δεν έχει καταχωριστεί ή αδέσμευτη φωτογραφία. Η πληρωμή διατηρείται.',requires:['invoices.read']},
    {key:'invoices.cancel',label:'Ακύρωση καταχωρισμένου τιμολογίου',description:'Ακυρώνει οριστικά το τιμολόγιο του επιλεγμένου καταστήματος, με αιτιολογία, προεπισκόπηση και αντιστροφή αποθέματος.',requires:['invoices.read']}
  ]},
  {key:'sales',label:'Πωλήσεις και βάρδιες',actions:[
    {key:'analytics.read',label:'Ανάλυση πωλήσεων και βαρδιών',description:'Βλέπει πωλήσεις, κέρδος, προϊόντα και χειριστές ανά βάρδια του επιλεγμένου καταστήματος.',requires:['shifts.read','sales.read']},
    {key:'sales.read',label:'Προβολή πωλήσεων και ταμείων',description:'Βλέπει πωλήσεις, κινήσεις και υπόλοιπα βαρδιών του καταστήματος.'},
    {key:'sales.cancel',label:'Ακύρωση πώλησης τρέχουσας βάρδιας',description:'Ακυρώνει μη φορολογική πώληση στην ίδια ανοικτή βάρδια, με αιτιολογία και αντίστροφη εγγραφή. Δεν επιτρέπει επιστροφή ή ακύρωση φορολογικής απόδειξης.',requires:['sales.read']},
    {key:'shifts.print',label:'Εκτύπωση εμφανιζόμενων βαρδιών',description:'Εκτυπώνει τη συγκεντρωτική προβολή πρόσφατων βαρδιών του επιλεγμένου καταστήματος.',requires:['shifts.read']},
    {key:'shifts.export',label:'Εξαγωγή εμφανιζόμενων βαρδιών σε CSV',description:'Εξάγει τις πρόσφατες βάρδιες του επιλεγμένου καταστήματος που εμφανίζονται στην αναφορά.',requires:['shifts.read']},
    {key:'shifts.read',label:'Συγκεντρωτική προβολή βαρδιών',description:'Βλέπει τις πρόσφατες βάρδιες όλων των ταμείων του καταστήματος, τα σύνολα και τις κινήσεις τους.'},
    {key:'shifts.force-close',label:'Διοικητικό κλείσιμο χωρίς καταμέτρηση',requires:['shifts.read']},
    {key:'shifts.closing-count',label:'Καταχώριση εκκρεμούς καταμέτρησης',description:'Καταχωρίζει τα πραγματικά ποσά μιας διοικητικά κλεισμένης βάρδιας του καταστήματος.',requires:['shifts.read']},
    {key:'shifts.close',label:'Κλείσιμο βάρδιας με καταμέτρηση',description:'Κλείνει βάρδια του επιλεγμένου ταμείου με πραγματική καταμέτρηση, EFTPOS και καταγραφή διαφορών. Δεν επιτρέπει διοικητικό κλείσιμο χωρίς καταμέτρηση.'}
  ]},
  {key:'payments',label:'Πληρωμές',actions:[
    {key:'payments.tickets-manage',label:'Διαχείριση εισιτηρίων',description:'Αρχική απογραφή, σύνδεση ήδη πληρωμένης φόρτισης, εκτυπώσεις και διορθώσεις εισιτηρίων. Δεν εκταμιεύει χρήματα.',requires:['payments.read']},
    {key:'payments.import-kiosk',label:'Εισαγωγή πληρωμών Kiosk',requires:['payments.read']},
    {key:'payments.read',label:'Προβολή στοιχείων πληρωμών',description:'Βλέπει ιστορικό τραπεζικών μεταφορών, προμηθευτές και διαθέσιμα παραστατικά του επιλεγμένου καταστήματος.'},
    {key:'payments.correct-method',label:'Διόρθωση τρόπου πληρωμής σε μετρητά',description:'Μεταφέρει στην ανοικτή βάρδια πληρωμή που δόθηκε μετρητά αλλά γράφτηκε ως τράπεζα ή κάρτα. Δεν γίνεται δεύτερη πληρωμή.',requires:['payments.read']},
    {key:'payments.correct-method-closed',label:'Διόρθωση τρόπου πληρωμής και σε κλειστή βάρδια',description:'Επιτρέπει την ίδια διόρθωση σε βάρδια που έχει κλείσει. Ξαναϋπολογίζονται τα αναμενόμενα μετρητά και η διαφορά της.',requires:['payments.read','payments.correct-method']},
    {key:'payments.cash-transfer',label:'Μεταφορά ποσού στο ταμείο',description:'Καταχωρίζει μετρητά από τον ιδιοκτήτη προς ανοικτή βάρδια του καταστήματος, με αιτιολογία.',requires:['payments.read']},
    ...ownerToolActions('payments'),
    {key:'payments.advance-allocate',label:'Κατανομή επιβεβαιωμένου έναντι σε τιμολόγια',requires:['payments.supplier']},
    {key:'payments.supplier',label:'Καταχώριση πληρωμής προμηθευτή',description:'Πληρωμή ανοικτών τιμολογίων ή έναντι με αποδεικτικό ή ρητή δήλωση. Παραμένει προς έλεγχο ιδιοκτήτη.',requires:['payments.read','sales.read']},
    {key:'payments.expense',label:'Καταχώριση εξόδου',description:'Καταχωρίζει θετικό έξοδο με αιτιολογία και παραστατικό ή δήλωση. Παραμένει προς έλεγχο ιδιοκτήτη.',requires:['payments.read','sales.read']},
    {key:'payments.cash',label:'Πληρωμή από μετρητά βάρδιας',description:'Επιτρέπει αφαίρεση της πληρωμής από την ανοικτή βάρδια του επιλεγμένου ταμείου.',requires:['payments.read','sales.read']}
  ]},
  {key:'orders',label:'Παραγγελίες',actions:[
    {key:'order-suggestions.read',label:'Προτάσεις παραγγελίας',description:'Βλέπει τις προτάσεις ειδών και την ομαδοποίησή τους ανά προμηθευτή στο επιλεγμένο κατάστημα.'}
  ]},
  {key:'performance',label:'Απόδοση προϊόντων',actions:[
    {key:'low-value-products.read',label:'Προϊόντα Χαμηλής Απόδοσης',description:'Βλέπει την αναφορά προϊόντων χαμηλής απόδοσης του επιλεγμένου καταστήματος.'}
  ]},
  {key:'suppliers',label:'Προμηθευτές',actions:[
    {key:'supplier-price-comparison.read',label:'Σύγκριση τιμών προμηθευτών',description:'Βλέπει τις τιμές και τις αγορές του ίδιου είδους από διαφορετικούς προμηθευτές στο επιλεγμένο κατάστημα.'}
  ]},
  {key:'store-tools',label:'Εργαλεία καταστήματος',actions:ownerToolActions('tools')},
  {key:'products',label:'Είδη και αποθήκη',actions:[
    {key:'stock.read',label:'Προβολή κινήσεων αποθήκης',description:'Βλέπει τις κινήσεις, τις ποσότητες και το απόθεμα είδους στο επιλεγμένο κατάστημα.',requires:['products.read']},
    {key:'inventory.duplicates.read',label:'Έλεγχος διπλοεγγραφών αποθήκης',description:'Βλέπει πιθανά διπλά ενεργά είδη και το απόθεμά τους στο επιλεγμένο κατάστημα.'},
    {key:'products.read',label:'Προβολή ειδών',description:'Βλέπει είδη, τιμές, κόστος και απόθεμα του καταστήματος.'},
    {key:'products.print',label:'Εκτύπωση ειδών και ετικετών',description:'Εκτυπώνει τα εμφανιζόμενα είδη και τις ετικέτες του επιλεγμένου καταστήματος.',requires:['products.read']},
    {key:'products.edit',label:'Επεξεργασία καρτέλας είδους',description:'Επεξεργάζεται την πλήρη καρτέλα είδους. Τα κοινά στοιχεία προϊόντος ισχύουν σε όλα τα καταστήματα που το διαθέτουν.',requires:['products.read']},
    {key:'products.price-edit',label:'Αλλαγή λιανικής στο κατάστημα',description:'Αλλάζει τη λιανική ενεργού είδους μόνο στο επιλεγμένο κατάστημα.',requires:['products.read']},
    {key:'products.create',label:'Νέο είδος',description:'Δημιουργεί πλήρη καρτέλα στο επιλεγμένο κατάστημα.',requires:['products.read']},
    {key:'products.opening-stock',label:'Αρχικό απόθεμα νέου είδους',description:'Καταχωρίζει αρχικό απόθεμα κατά τη δημιουργία είδους.',requires:['products.read','products.create']},
    ...ownerProductActions,
    ...ownerToolActions('products')
  ]},
  {key:'inventory',label:'Απογραφή',actions:[
    {key:'inventory.read',label:'Προβολή',description:'Βλέπει τις ανοιχτές απογραφές του καταστήματος.'},
    {key:'inventory.history.read',label:'Προβολή ολοκληρωμένων απογραφών',description:'Βλέπει τις ολοκληρωμένες απογραφές και τις καταμετρημένες ποσότητες του καταστήματος. Δεν επιτρέπει αλλαγές, κόστος ή εξαγωγές.',requires:['inventory.read']},
    {key:'inventory.expected.read',label:'Προβολή θεωρητικού αποθέματος και διαφοράς',description:'Βλέπει τη θεωρητική ποσότητα και τη διαφορά καταμέτρησης. Δεν επιτρέπει οριστικοποίηση ή προβολή κόστους.',requires:['inventory.read']},
    {key:'inventory.valuation',label:'Συγκεντρωτική αποτίμηση απογραφών και αποστολή',description:'Προβάλλει το καταγεγραμμένο κόστος, εξάγει και στέλνει την αποτίμηση του καταστήματος.',requires:['inventory.read']},
    {key:'inventory.export',label:'Εξαγωγή γραμμών σελίδας απογραφής',description:'Εξάγει την τρέχουσα σελίδα απογραφής του καταστήματος σε CSV. Χωρίς κόστος ή αποτίμηση.',requires:['inventory.read']},
    {key:'inventory.count',label:'Καταμέτρηση',description:'Καταχωρίζει ποσότητες σε ανοιχτή απογραφή.',requires:['inventory.read']},
    {key:'inventory.clear',label:'Διαγραφή μέτρησης',description:'Αφαιρεί καταμέτρηση γραμμής ανοικτής απογραφής, χωρίς αλλαγή αποθέματος.',requires:['inventory.read']},
    {key:'inventory.bulk-zero',label:'Μηδενισμός επιλεγμένων μετρήσεων',description:'Καταχωρίζει ποσότητα μηδέν μόνο στις επιλεγμένες γραμμές ανοικτής απογραφής.',requires:['inventory.read']},
    {key:'inventory.delete',label:'Διαγραφή πρόχειρης απογραφής',description:'Διαγράφει μη οριστικοποιημένη απογραφή μετά από επιβεβαίωση.',requires:['inventory.read']},
    {key:'inventory.create',label:'Νέα απογραφή',description:'Ανοίγει νέα απογραφή στο κατάστημα.',requires:['inventory.read']},
    {key:'inventory.finalize',label:'Οριστικοποίηση και ενημέρωση αποθέματος',description:'Ολοκληρώνει ελεγμένη απογραφή και ενημερώνει τα αποθέματα. Απαιτεί αιτιολογία και επιβεβαίωση.',requires:['inventory.read']},
    ...ownerToolActions('inventory')
  ]},
  {key:'cash',label:'Έλεγχος ταμείων',actions:[
    {key:'cash.read',label:'Προβολή αναφοράς',description:'Βλέπει την αναφορά ελέγχου του καταστήματος.'},
    {key:'cash.photos',label:'Φωτογραφίες χειρογράφων',description:'Βλέπει τις φωτογραφίες των χειρόγραφων φύλλων που στέλνουν τα ταμεία. Ο Υπεύθυνος τις βλέπει ήδη με την προβολή αναφοράς.',requires:['cash.read']},
    {key:'cash.review',label:'Απόφαση ελέγχου ταμείου',description:'Απαντά σε εκκρεμότητες, επιβεβαιώνει βάρδιες, συμψηφίζει λάθη καταμέτρησης και αναιρεί έλεγχο, με το όνομά του. Δεν αλλάζει τα ποσά των βαρδιών.',requires:['cash.read']}
  ]},
  {key:'company-areas',label:'Διαχείριση εταιρείας · ισχύει σε ΟΛΑ τα καταστήματα',actions:ownerAreaActions.map(({module,...action})=>action)},
  {key:'claude',label:'Σύνδεση με Claude',actions:[
    {key:'claude.use',label:'Χρήση του Claude σε αυτό το κατάστημα',description:'Ο χρήστης συνδέει το Claude με τον δικό του λογαριασμό· το Claude βλέπει και ετοιμάζει ενέργειες ΜΟΝΟ με τα υπόλοιπα δικαιώματά του εδώ, και κάθε αλλαγή θέλει δική του επιβεβαίωση. Απαιτεί ενεργό module «Σύνδεση με Claude» στο κατάστημα.'}
  ]}
]);
export function validStaffCapabilities(capabilities){
  return Array.isArray(capabilities)&&new Set(capabilities).size===capabilities.length&&
    capabilities.every(c=>staffCapabilities.includes(c))&&
    staffPermissionSections.every(section=>section.actions.every(action=>!capabilities.includes(action.key)||(action.requires||[]).every(c=>capabilities.includes(c))));
}
export function changeStaffCapability(capabilities,key,enabled){
  if(!staffCapabilities.includes(key))return [...capabilities];
  const next=new Set(capabilities);enabled?next.add(key):next.delete(key);
  const actions=staffPermissionSections.flatMap(section=>section.actions);
  let changed=true;
  while(changed){changed=false;for(const action of actions){
    if(!next.has(action.key))continue;
    for(const dependency of action.requires||[])if(!next.has(dependency)){
      enabled?next.add(dependency):next.delete(action.key);changed=true;
    }
  }}
  return [...next];
}
export function staffRequestCapability(method,path,body={},query={}){
 const storeWrite=storeWriteRequest(method,path,body,query);if(storeWrite)return storeWrite.capability;
 if(method==='GET'&&/^\/api\/backoffice-staff\/stores\/[^/]+\/delegated-reads$/.test(path))return staffReadDelegationCapability;
 if(method==='PATCH'&&/^\/api\/backoffice-staff\/stores\/[^/]+\/delegated-reads\/[^/]+$/.test(path))return staffReadDelegationCapability;
 const passive=finalPassiveStoreRequest(method,path);if(passive)return passive.capability;
 const report=storeReportRequestCapability(method,path);if(report)return report;
 if(method==='GET'&&path==='/api/commerce/sales/unsold-products')return 'unsold-products.read';
 // Εκκρεμείς ετικέτες ραφιού (21/12/2026): προβολή και σήμανση «τυπώθηκε» με το δικαίωμα εκτύπωσης ετικετών.
 if((method==='GET'&&/^\/api\/shelf-labels\/stores\/[^/]+\/(?:pending|promotions)$/.test(path))||(method==='POST'&&/^\/api\/shelf-labels\/stores\/[^/]+\/printed$/.test(path)))return 'products.print';
 if(method==='GET'&&path==='/api/store-pos/sales/journal')return 'sales-journal.read';
  if(method==='GET'&&/^\/api\/store-chat\/stores\/[^/]+\/messages(?:\/search|\/[^/]+\/attachment)?$/.test(path))return 'chat.read';
  if(method==='GET'&&/^\/api\/store-pos\/stores\/[^/]+\/online-radio$/.test(path))return 'radio.read';
  if(((method==='GET'&&path.endsWith('/correction-context'))||(method==='POST'&&path.endsWith('/correct-amount')))&&/^\/api\/transactions\/stores\/[^/]+\/payments\/[^/]+\/(?:correction-context|correct-amount)$/.test(path))return 'approvals.supplier-recovery';
  if(['GET','POST'].includes(method)&&/^\/api\/transactions\/other-expenses\/[^/]+\/supplier-advance$/.test(path))return 'approvals.supplier-recovery';
  if(method==='POST'&&body?.status==='CONFIRMED'&&/^\/api\/transactions\/other-expenses\/[^/]+\/review$/.test(path))return 'approvals.expense-confirm';
  if(method==='GET'&&['/api/transactions/supplier-settlements/review','/api/transactions/other-expenses/review','/api/transactions/bank-ledger/review'].includes(path))return 'approvals.read';
  if(method==='GET'&&/^\/api\/wholesale\/orders(?:\/[^/]+)?$/.test(path))return 'wholesale.read';
  if(method==='GET'&&/^\/api\/video-admin\/stores\/[^/]+$/.test(path))return 'video.read';
  if(method==='GET'&&/^\/api\/production-printers\/stores\/[^/]+$/.test(path))return 'printers.read';
  if(method==='GET'&&/^\/api\/store-pos\/stores\/[^/]+\/internal-transfers\/(?:credit|pending-cash-receipts|external-history)$/.test(path))return 'stock-transfers.read';
  if(method==='POST'&&path==='/api/commerce/mobile-invoice-upload-sessions'&&body?.invoiceDraft===true||
     method==='GET'&&/^\/api\/commerce\/mobile-invoice-upload-sessions\/[^/]+$/.test(path))return 'invoice-ai.photo-preview';
  if(method==='POST'&&Array.isArray(body?.manualPhotos)&&/^\/api\/commerce\/purchase-orders\/[^/]+\/invoice-assistant\/preview$/.test(path))return 'invoice-ai.photo-preview';
  if(method==='GET'&&/^\/api\/commerce\/purchase-orders\/[^/]+\/invoice-assistant\/source$/.test(path))return 'invoice-ai.original-preview';
  if(method==='POST'&&body?.manualPhotos===undefined&&/^\/api\/commerce\/purchase-orders\/[^/]+\/invoice-assistant\/preview$/.test(path))return 'invoice-ai.original-preview';
  if(method==='GET'&&path==='/api/commerce/ai-reader/jobs')return 'invoice-ai.read';
  if(method==='GET'&&/^\/api\/public\/kat\/backoffice-managed\/stores\/[^/]+\/orders$/.test(path))return 'online-orders.read';
  if(method==='GET'&&/^\/api\/store-pos\/stores\/[^/]+\/table-service(?:\/(?:history|preparation-queue))?$/.test(path))return 'table-service.read';
  if(method==='GET'&&/^\/api\/store-pos\/stores\/[^/]+\/baking$/.test(path))return 'baking.read';
  if(method==='GET'&&path==='/api/monthly-inventory-capture/status')return 'monthly-inventory.read';
  if(method==='GET'&&path==='/api/reports/invoice-month-audit')return 'monthly-invoice-audit.read';
  if(method==='GET'&&path==='/api/pending-center/chat-tasks')return 'pending.read';
  if(method==='GET'&&/^\/api\/promotion-analytics\/stores\/[^/]+$/.test(path))return 'promotions.advanced.read';
  if(method==='GET'&&['/api/price-catalog/promotions/scoped','/api/price-catalog/promotions/analysis'].includes(path))return 'promotions.read';
  if(method==='GET'&&/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/payroll\/(?:preview|warnings|periods(?:\/[^/]+)?)$/.test(path))return 'payroll.read';
  const payrollWrite=path.match(/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/payroll\/(?:(till-expenses)(?:\/[^/]+\/link)?|(open-cash-sessions)|(periods)|periods\/[^/]+\/(recalculate|payments|close)|employees\/[^/]+\/(rate|work-dates))$/);
  if(payrollWrite){
    if(payrollWrite[1])return method===(path.endsWith('/link')?'PUT':'GET')?'payroll.manage':null;
    const target=payrollWrite.slice(1).find(Boolean),verb={'open-cash-sessions':'GET',rate:'PATCH','work-dates':'PATCH'}[target]||'POST';
    if(method===verb)return {'open-cash-sessions':'payroll.pay',periods:'payroll.manage',recalculate:'payroll.manage',payments:'payroll.pay',close:'payroll.close',rate:'payroll.rates','work-dates':'payroll.rates'}[target];
  }
  if(method==='GET'&&/^\/api\/inventory-ledger\/[^/]+\/movements$/.test(path))return 'stock.read';
  if(method==='POST'&&/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/leaves\/[^/]+\/decision$/.test(path)){
    if(body?.status==='APPROVED')return 'leaves.approve';
    if(body?.status==='REJECTED')return 'leaves.reject';
    if(body?.status==='CANCELLED')return 'leaves.cancel';
  }
  if(method==='POST'&&/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/schedules$/.test(path))return 'schedule.create';
  const scheduleAction=path.match(/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/schedules\/(editor-options|[^/]+\/(?:assignments(?:\/[^/]+)?|transition|exceptions))$/);
  if(scheduleAction){
    const action=scheduleAction[1].split('/');
    if(method==='GET'&&action[0]==='editor-options')return 'schedule.edit';
    if(action[1]==='assignments'&&((method==='POST'&&action.length===2)||(['PUT','DELETE'].includes(method)&&action.length===3)))return 'schedule.edit';
    if(method==='POST'&&action[1]==='exceptions')return 'schedule.approve-exception';
    if(method==='POST'&&action[1]==='transition'){
      if(body?.status==='PREVIEWED')return 'schedule.preview';
      if(body?.status==='APPROVED')return 'schedule.approve';
      if(body?.status==='PUBLISHED')return 'schedule.publish';
    }
  }
  if(method==='PATCH'&&/^\/api\/operator-management\/stores\/[^/]+\/employee-permissions\/[^/]+\/pos-access$/.test(path))return 'operator-profiles.manage-pos-access';
  if(method==='POST'&&/^\/api\/operator-management\/stores\/[^/]+\/employee-provisioning$/.test(path))return 'operator-profiles.create-employee';
  if(method==='POST'&&['/api/owner-payments/preview-kiosk','/api/owner-payments/import-kiosk'].includes(path))return 'payments.import-kiosk';
  if(method==='POST'&&/^\/api\/operator-management\/stores\/[^/]+\/employee-permissions\/[^/]+\/pin$/.test(path))return 'operator-profiles.reset-pin';
  if(method==='POST'&&/^\/api\/operator-management\/stores\/[^/]+\/employee-permissions\/[^/]+\/copy-permissions$/.test(path))return 'operator-profiles.copy-permissions';
  const operatorPermissions=path.match(/^\/api\/operator-management\/stores\/[^/]+\/employee-permissions(?:\/([^/]+))?$/);
  if(operatorPermissions&&((method==='GET'&&!operatorPermissions[1])||(method==='PATCH'&&operatorPermissions[1])))return 'operator-profiles.manage-permissions';
  if(method==='POST'&&/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/attendance\/clock$/.test(path))return 'attendance.clock';
  const attendanceAction=method==='POST'&&path.match(/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/attendance\/[^/]+\/(correct-hours|reassign|approve-review|approve-over-8-hours)$/);
  if(attendanceAction)return {'correct-hours':'attendance.correct',reassign:'attendance.correct','approve-review':'attendance.approve-review','approve-over-8-hours':'attendance.approve-overtime'}[attendanceAction[1]];
  const leaveCollection=path.match(/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/leaves(\/eligible-employees)?$/);
  if(leaveCollection&&((method==='POST'&&!leaveCollection[1])||(method==='GET'&&leaveCollection[1])))return 'leaves.create';
  const workforceAction=path.match(/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/(shift-templates|rules)(?:\/([^/]+)(\/status)?)?$/);
  if(workforceAction&&((method==='POST'&&!workforceAction[2])||(method==='PUT'&&workforceAction[2]&&!workforceAction[3])||(method==='PATCH'&&workforceAction[3])))return workforceAction[1]==='rules'?'workforce-rules.manage':'shift-templates.manage';
  const workforceSettings=method==='GET'&&path.match(/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/(roles|rules|shift-templates|audit)$/);
  if(workforceSettings)return {roles:'workforce-roles.read',rules:'workforce-rules.read','shift-templates':'shift-templates.read',audit:'workforce-audit.read'}[workforceSettings[1]];
  const workforceRead=method==='GET'&&path.match(/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/(schedules|attendance|leaves)$/);
  if(workforceRead)return {schedules:'schedule.read',attendance:'attendance.read',leaves:'leaves.read'}[workforceRead[1]];
  if(method==='POST'&&/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/employees$/.test(path))return 'employees.create';
  if(method==='GET'&&/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/employees\/[^/]+\/work-card$/.test(path))return 'employees.cards.print';
  if(method==='PATCH'&&/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/employees\/[^/]+\/details$/.test(path))return 'employees.edit';
  if(method==='GET'&&/^\/api\/platform\/store-modules\/companies\/[^/]+\/stores\/[^/]+\/workforce-v2\/employees(?:\/[^/]+)?$/.test(path))return 'employees.read';
  if(method==='GET'&&(path==='/api/commerce/handover'||/^\/api\/commerce\/handover\/[^/]+\/attachment$/.test(path)))return 'handover.read';
  const slowStock=slowStockRequestCapability(method,path);if(slowStock)return slowStock;
  if(method==='GET'&&path==='/api/commerce/sales/financial-reports/negative-margin')return negativeMarginCapability;
  const operationalReport=operationalFinancialRequestCapability(method,path);if(operationalReport)return operationalReport;
  if(method==='GET'&&path==='/api/commerce/sales/financial-reports')return 'store-reports-sales-analysis.read';
  if(method==='GET'&&path==='/api/commerce/sales/advanced-report')return 'analytics.read';
  if(method==='GET'&&['/api/commerce/order-suggestions','/api/commerce/order-suggestions/by-supplier'].includes(path))return 'order-suggestions.read';
  if(method==='GET'&&['/api/commerce/low-value-products/access','/api/commerce/low-value-products'].includes(path))return 'low-value-products.read';
  if(method==='GET'&&path==='/api/commerce/supplier-price-comparison')return 'supplier-price-comparison.read';
  const receiptAction=expectedReceiptAction(method,path);
  if(receiptAction)return receiptAction==='read'?'invoices.read':'invoices.approve';
  if((method==='GET'&&/^\/api\/purchase-orders\/[^/]+\/cancel-preview$/.test(path))||
     (method==='POST'&&/^\/api\/purchase-orders\/[^/]+\/cancel$/.test(path)))return 'invoices.cancel';
  if(method==='POST'&&/^\/api\/purchase-orders\/[^/]+\/archive$/.test(path))return 'invoices.archive';
  if(method==='DELETE'&&/^\/api\/(?:purchase-orders|commerce\/documents\/inbox)\/[^/]+$/.test(path))return 'invoices.delete-draft';
  if ((method==='GET'&&/^\/api\/purchase-orders\/[^/]+\/reopen-preview$/.test(path))||
      (method==='POST'&&/^\/api\/purchase-orders\/[^/]+\/(?:reopen|restore-cancelled|correct-historical-cost)$/.test(path)))return 'invoices.reopen';
  if(method==='GET'&&/^\/api\/(?:cash|cash-control)\/stores\/[^/]+\/reporting-overview$/.test(path))return 'shifts.read';
  if(method==='GET'&&(/^(?:\/api\/backoffice-staff\/shifts\/stores\/[^/]+\/terminals|\/api\/cash\/stores\/[^/]+\/close-context)$/.test(path)))return 'shifts.close';
  if(method==='GET'&&/^\/api\/backoffice-staff\/sales\/stores\/[^/]+\/terminals$/.test(path))return 'sales.read';
  if(method==='GET'&&/^\/api\/ticket-ledger\/stores\/[^/]+(?:\/(?:products|payments))?$/.test(path))return 'payments.read';
  if(method==='POST'&&/^\/api\/ticket-ledger\/stores\/[^/]+\/events$/.test(path))return 'payments.tickets-manage';
  if(method==='GET'&&/^\/api\/backoffice-staff\/payments\/stores\/[^/]+$/.test(path))return 'payments.read';
  if(method==='GET'&&/^\/api\/backoffice-staff\/payments\/stores\/[^/]+\/expense-categories$/.test(path))return 'payments.expense';
  if(method==='GET'&&/^\/api\/backoffice-staff\/payments\/stores\/[^/]+\/payroll-employees$/.test(path))return 'payroll.read';
  if((method==='GET'&&/^\/api\/transactions\/stores\/[^/]+\/owner-withdrawals\/sessions$/.test(path))||(method==='POST'&&/^\/api\/transactions\/stores\/[^/]+\/owner-withdrawals\/(preview|confirm)$/.test(path)))return 'payments.owner-withdrawal';
  if(method==='GET'&&/^\/api\/transactions\/stores\/[^/]+\/supplier-open-invoices$/.test(path))return 'payments.supplier';
  if(method==='POST'&&/^\/api\/transactions\/stores\/[^/]+\/supplier-advances\/[^/]+\/allocate$/.test(path))return 'payments.advance-allocate';
  if(method==='POST'&&/^\/api\/transactions\/stores\/[^/]+\/supplier-settlements$/.test(path))return 'payments.supplier';
  if(method==='POST'&&/^\/api\/transactions\/stores\/[^/]+$/.test(path)&&body.type==='OTHER_EXPENSE'&&!body.deferredInvoice&&Number(body.amount)>0&&['DOCUMENT','NO_DOCUMENT'].includes(body.evidenceMode))return 'payments.expense';
  if(method==='POST'&&/^\/api\/store-pos\/stores\/[^/]+\/sales\/[^/]+\/reverse$/.test(path)&&body.kind==='CANCEL')return 'sales.cancel';
  if(method==='POST'&&/^\/api\/owner-shifts\/[^/]+\/force-close$/.test(path))return 'shifts.force-close';
  if(method==='GET'&&/^\/api\/owner-shifts\/[^/]+\/detail$/.test(path))return 'shifts.closing-count';
  if(method==='POST'&&/^\/api\/owner-shifts\/[^/]+\/closing-count$/.test(path))return 'shifts.closing-count';
  if(method==='POST'&&/^\/api\/cash\/sessions\/[^/]+\/close$/.test(path))return 'shifts.close';
  if((method==='GET'&&/^\/api\/cash-reconciliation\/stores\/[^/]+(?:\/automatic-check)?$/.test(path))||(method==='POST'&&/^\/api\/cash-reconciliation\/stores\/[^/]+\/reviews$/.test(path)))return 'cash.review';
  if((method==='GET'&&/^\/api\/transactions\/stores\/[^/]+\/payments\/(?:method-correction-candidates|[^/]+\/method-correction-context)$/.test(path))||(method==='POST'&&/^\/api\/transactions\/stores\/[^/]+\/payments\/[^/]+\/correct-method$/.test(path)))return 'payments.correct-method';
  if((method==='GET'&&/^\/api\/transactions\/stores\/[^/]+\/cash-transfer\/context$/.test(path))||(method==='POST'&&/^\/api\/transactions\/stores\/[^/]+\/cash-transfer$/.test(path)&&body?.direction==='IN'))return 'payments.cash-transfer';
  if(method==='POST'&&/^\/api\/supplier-control\/[^/]+\/value-only-invoice$/.test(path))return 'invoices.value-only';
  if(method==='POST'&&/^\/api\/purchase-orders\/[^/]+\/email$/.test(path))return 'invoices.email';
  if(method==='POST'&&path==='/api/purchase-orders')return 'invoices.create';
  if(method==='POST'&&/^\/api\/commerce\/purchase-orders\/[^/]+\/ocr-lines\/[^/]+\/create-product$/.test(path))return 'invoices.edit';
  if(method==='POST'&&path==='/api/commerce/documents/inbox')return 'invoices.upload-original';
  if(method==='GET'&&/^\/api\/store-email\/[^/]+\/(?:status|messages(?:\/[^/]+(?:\/attachments\/\d+)?)?)$/.test(path))return 'store-email.read';
  if(method==='POST'&&/^\/api\/store-email\/[^/]+\/messages\/[^/]+\/attachments\/\d+\/inbox$/.test(path))return 'invoices.upload-original';
  if(method==='POST'&&path==='/api/commerce/documents/mydata/sync')return 'invoices.sync-mydata';
  if(method==='POST'&&/^\/api\/commerce\/documents\/inbox\/[^/]+\/provider-original$/.test(path))return 'invoices.fetch-original';
  if(method==='POST'&&/^\/api\/commerce\/documents\/mydata\/orders\/[^/]+\/prefill$/.test(path))return 'invoices.mydata-prefill';
  if(method==='POST'&&/^\/api\/purchase-orders\/[^/]+\/(?:reconcile-ocr-total|saved-mappings)$/.test(path))return 'invoices.edit';
  if(method==='GET'&&/^\/api\/purchase-orders\/[^/]+\/supplier-correction-preview$/.test(path))return 'invoices.correct-supplier';
  if(method==='POST'&&/^\/api\/purchase-orders\/[^/]+\/supplier-correction$/.test(path))return 'invoices.correct-supplier';
  if(method==='GET'&&path==='/api/commerce/vat-lookup'){
    if(query.official==='1'&&query.localOnly===undefined)return 'invoices.supplier-lookup-official';
    if(query.localOnly==='1'&&query.official===undefined)return 'invoices.supplier-lookup';
    return null;
  }
  if(method==='POST'&&/^\/api\/commerce\/purchase-orders\/[^/]+\/issuer-supplier$/.test(path))return 'invoices.supplier-create';
  if(method==='GET'&&path==='/api/supplier-deposits')return 'invoices.read';
  if(method==='POST'&&/^\/api\/supplier-deposits(?:\/[^/]+\/(?:RETURN|CREDIT))?$/.test(path))return 'invoices.edit';
  if(method==='GET'&&(path==='/api/purchase-orders/report'||/^\/api\/purchase-orders\/[^/]+\/detail$/.test(path)))return 'invoices.read';
  if(method==='GET'&&/^\/api\/purchase-orders\/[^/]+\/lines\/[^/]+\/product-reference$/.test(path))return 'invoices.read';
  const invoiceProductCompanyPath=/^\/api\/purchase-orders\/[^/]+\/lines\/[^/]+\/product-company-(card|barcodes)$/.test(path);
  if(invoiceProductCompanyPath&&method==='GET')return 'invoices.read';
  if(invoiceProductCompanyPath&&method==='PATCH')return 'invoices.edit';

  if(method==='GET'&&/^\/api\/commerce\/purchase-orders\/[^/]+\/ocr-lines\/[^/]+\/catalog-matches$/.test(path))return 'invoices.edit';
  if(method==='GET'&&/^\/api\/commerce\/purchase-orders\/[^/]+\/ocr-lines\/[^/]+\/options$/.test(path))return 'invoices.edit';
  if(method==='PATCH'&&/^\/api\/purchase-orders\/[^/]+$/.test(path))return (['FINAL','INVOICED'].includes(body.status)||body.status==='NEW'&&body.returnForCorrection===true)?'invoices.approve':body.status===undefined?'invoices.edit':null;
  if(method==='POST'&&/^\/api\/purchase-orders\/[^/]+\/assistant-line-transfer$/.test(path))return 'invoices.edit';
  if(method==='POST'&&/^\/api\/purchase-orders\/[^/]+\/lines$/.test(path)&&typeof body.productId==='string'&&body.productId.trim())return 'invoices.edit';
  if(method==='GET'&&/^\/api\/commerce\/purchase-orders\/[^/]+\/catalog-matches$/.test(path))return 'invoices.edit';
  if(['PATCH','DELETE'].includes(method)&&/^\/api\/purchase-orders\/[^/]+\/lines\/[^/]+$/.test(path))return 'invoices.edit';
  if(method==='DELETE'&&/^\/api\/inventory-v2\/stocktakes\/[^/]+\/count\/[^/]+$/.test(path))return 'inventory.clear';
  if(method==='POST'&&/^\/api\/inventory-v2\/stocktakes\/[^/]+\/count\/bulk-zero$/.test(path))return 'inventory.bulk-zero';
  if(method==='DELETE'&&/^\/api\/inventory-v2\/stocktakes\/[^/]+$/.test(path))return 'inventory.delete';
  if(method==='POST'&&path==='/api/inventory-v2/stocktakes')return 'inventory.create';
  if(method==='POST'&&/^\/api\/inventory-v2\/stocktakes\/[^/]+\/finalize$/.test(path))return 'inventory.finalize';
  if(method==='GET'&&(path==='/api/commerce/documents/inbox/archive'||/^\/api\/commerce\/documents\/inbox\/[^/]+\/file$/.test(path)))return 'invoices.read';
  if(method==='GET'&&/^\/api\/(?:transactions|cash)\/stores\/[^/]+\/overview$/.test(path))return 'sales.read';
  if(method==='GET'&&/^\/api\/store-pos\/stores\/[^/]+\/sales\/recent$/.test(path))return 'sales.read';
  if(method==='GET'&&path==='/api/inventory-archive/duplicates')return 'inventory.duplicates.read';
  if((method==='GET'&&['/api/inventory-archive','/api/inventory-archive/shelf-labels'].includes(path))||(method==='POST'&&path==='/api/inventory-archive/export-xlsx'))return 'products.read';
  const ownerProduct=ownerProductRequest(method,path);
  if(ownerProduct)return ownerProduct.capability;
  if((method==='GET'&&path==='/api/owner-products/catalog')||
    (method==='GET'&&/^\/api\/owner-products\/[^/]+\/(?:details|composition)$/.test(path))||
    (method==='PATCH'&&/^\/api\/owner-products\/[^/]+\/card$/.test(path))||
    (method==='POST'&&/^\/api\/owner-products\/[^/]+\/(?:set-items|recipe-items|stock-adjustment)$/.test(path))||
    (method==='DELETE'&&/^\/api\/owner-products\/[^/]+\/(?:set-items|recipe-items)\/[^/]+$/.test(path)))return 'products.edit';
  if(method==='PATCH'&&/^\/api\/owner-products\/[^/]+\/store-price$/.test(path))return 'products.price-edit';
  if(method==='GET'&&/^\/api\/owner-products\/new-card\/stores\/[^/]+\/barcode\/[0-9]{6,18}$/.test(path))return 'products.create';
  if(method==='GET'&&path==='/api/owner-products/new-card/options')return 'products.create';
  if(method==='POST'&&path==='/api/owner-products/new-card')return 'products.create';
  if(method==='GET'&&['/api/backoffice-staff/me','/api/backoffice-staff/activity-notice','/api/owner-central-reports'].includes(path))return 'SESSION';
  if(method==='POST'&&['/api/backoffice-staff/activity-notice','/api/backoffice-staff/activity-presence','/api/auth/logout','/api/auth/renew','/api/auth/change-password'].includes(path))return 'SESSION';
  if(method==='GET'&&/^\/api\/lifecycle\/stores\/[^/]+$/.test(path))return 'LIFECYCLE';
  if(method==='GET'&&/^\/api\/backoffice-staff\/cash\/stores\/[^/]+(?:\/pos-submission)?$/.test(path))return 'cash.read';
  if(method==='GET'&&/^\/api\/backoffice-staff\/inventory\/stores\/[^/]+\/stocktakes(?:\/[^/]+)?$/.test(path))return 'inventory.read';
  if(method==='POST'&&/^\/api\/inventory-v2\/stocktakes\/valuation-report(?:\/(?:export|email|history))?$/.test(path))return 'inventory.valuation';
  if(method==='POST'&&/^\/api\/inventory-v2\/stocktakes\/[^/]+\/count$/.test(path))return 'inventory.count';
  if(method==='POST'&&/^\/api\/inventory-v2\/stocktakes\/[^/]+\/lines$/.test(path))return 'inventory.count';
  return null;
}
