import {staffPermissionSections} from './backoffice-staff.mjs';
import {staffCompanyPermissionSections} from './backoffice-staff-company.mjs';
const rights=new Map([...staffPermissionSections,...staffCompanyPermissionSections].flatMap(section=>section.actions.map(action=>[action.key,action.label])));
const events={
  SUPPLIER_MANUALLY_CREATED:'Νέος προμηθευτής',SUPPLIER_TAX_ID_CORRECTED:'Διόρθωση ΑΦΜ προμηθευτή',SUPPLIER_CONTACT_UPDATED:'Στοιχεία επικοινωνίας προμηθευτή',SUPPLIER_FISCAL_UPDATED:'Φορολογικά στοιχεία προμηθευτή',
  SUPPLIER_DEACTIVATED:'Απενεργοποίηση προμηθευτή',SUPPLIER_REACTIVATED:'Ενεργοποίηση προμηθευτή',SUPPLIER_BALANCE_ADJUSTED:'Διόρθωση υπολοίπου προμηθευτή',SUPPLIER_RELATED_RECORD_CREATED:'Νέο στοιχείο προμηθευτή',SUPPLIER_RELATED_RECORD_REMOVED:'Αφαίρεση στοιχείου προμηθευτή',
  SUPPLIER_MERGED:'Συγχώνευση προμηθευτών',SUPPLIER_ADVANCE_ALLOCATED:'Αντιστοίχιση έναντι προμηθευτή',SUPPLIER_ITEM_MAPPING_SET:'Αντιστοίχιση είδους προμηθευτή',SUPPLIER_CREDIT_CASH_APPLIED:'Επιστροφή μετρητών από πιστωτικό',OTHER_EXPENSE_SUPPLIER_ADVANCE:'Σύνδεση εξόδου με προμηθευτή',
  PRODUCT_TAXONOMY_CREATED:'Νέα κατηγορία ειδών',PRODUCT_TAXONOMY_RENAMED:'Μετονομασία κατηγορίας ειδών',PRODUCT_TAXONOMY_REACTIVATED:'Ενεργοποίηση κατηγορίας ειδών',VAT_DEPARTMENT_DRAFT_ACTIVATED:'Ενεργοποίηση τμήματος ΦΠΑ',
  PROMOTION_DRAFT_CREATED:'Νέα πρόχειρη προσφορά',PROMOTION_DRAFT_ACTIVATED:'Ενεργοποίηση προσφοράς',WHOLESALE_PRICE_LIST_DRAFT_CREATED:'Νέος τιμοκατάλογος χονδρικής',WHOLESALE_PRICE_LIST_RENAMED:'Μετονομασία τιμοκαταλόγου χονδρικής',
  INVENTORY_BULK_CARD:'Ομαδική διόρθωση ειδών',INVENTORY_PRODUCT_MERGE:'Συγχώνευση ειδών',PRODUCT_CREATED:'Νέο είδος',PRODUCT_CARD_UPDATED:'Αλλαγή καρτέλας είδους',PRODUCT_COMPOSITION_UPDATED:'Αλλαγή σύνθεσης είδους',PRODUCT_BARCODE_TRANSFERRED:'Μεταφορά barcode',STOCK_PACKAGE_CONFIGURED:'Συσκευασία αποθέματος',
  SET_ITEM_SAVED:'Αλλαγή SET είδους',SET_ITEM_DELETED:'Αφαίρεση από SET',RECIPE_ITEM_SAVED:'Αλλαγή συνταγής',RECIPE_ITEM_DELETED:'Αφαίρεση υλικού συνταγής',
  PURCHASE_ORDER_DELETED:'Διαγραφή πρόχειρου τιμολογίου',PURCHASE_ORDER_CANCELLED:'Ακύρωση τιμολογίου',PURCHASE_ORDER_REOPENED:'Επαναφορά τιμολογίου',PURCHASE_ORDER_CANCEL_RESTORED:'Επιστροφή ακυρωμένου τιμολογίου στα πρόχειρα',PURCHASE_INVOICE_DRAFT_ARCHIVED:'Αρχειοθέτηση πρόχειρου τιμολογίου',PURCHASE_INVOICE_DRAFT_UNARCHIVED:'Επαναφορά από το αρχείο τιμολογίων',
  PURCHASE_HISTORICAL_COST_CORRECTED:'Διόρθωση ιστορικού κόστους',PURCHASE_SUPPLIER_CORRECTED:'Διόρθωση προμηθευτή τιμολογίου',PURCHASE_VALUE_CREDIT_POSTED:'Καταχώριση πιστωτικού αξίας',SUPPLIER_VALUE_INVOICE_DRAFT_CREATED:'Νέο τιμολόγιο αξίας',PURCHASE_DRAFT_PRINTED_TOTAL_CORRECTED:'Διόρθωση συνόλου πρόχειρου τιμολογίου',
  INVOICE_POSTED:'Οριστικοποίηση τιμολογίου',PURCHASE_ORDER_DRAFT_CREATED:'Νέο πρόχειρο τιμολόγιο',PURCHASE_ORDER_DRAFT_UPDATED:'Αλλαγή στοιχείων πρόχειρου τιμολογίου',PURCHASE_ORDER_LINE_ADDED:'Προσθήκη γραμμής τιμολογίου',PURCHASE_ORDER_LINE_DELETED:'Διαγραφή γραμμής τιμολογίου',
  INVOICE_ORIGINAL_UPLOADED:'Ανέβασμα πρωτότυπου τιμολογίου',INVOICE_LINE_CORRECTED:'Διόρθωση γραμμής τιμολογίου',INVOICE_LINE_PRODUCT_CREATED:'Νέο είδος από τιμολόγιο',INVOICE_ISSUER_SUPPLIER_CREATED:'Νέος προμηθευτής από τιμολόγιο',INVOICE_STOCK_LINES_EXCLUDED:'Εξαίρεση γραμμών από το απόθεμα',PURCHASE_MYDATA_PREFILLED:'Συμπλήρωση τιμολογίου από myDATA',
  EXPENSE_DOCUMENT_DRAFT_CREATED:'Νέο παραστατικό εξόδου',EXPENSE_DOCUMENT_APPROVED:'Έγκριση παραστατικού εξόδου',BACKOFFICE_STAFF_EXPENSE_RECORDED:'Καταχώριση εξόδου',PAYMENT_METHOD_CORRECTED:'Διόρθωση τρόπου πληρωμής',PAYMENT_AMOUNT_CORRECTED:'Διόρθωση ποσού πληρωμής',OWNER_CASH_WITHDRAWAL_RECORDED:'Ανάληψη ιδιοκτήτη',TICKET_LEDGER_RECORDED:'Κίνηση εισιτηρίων',
  CASH_RECONCILIATION_REVIEWED:'Απόφαση ελέγχου ταμείου',INVENTORY_REVIEWED:'Έλεγχος απογραφής',SHIFT_CLOSED_WITH_PERSONAL_PIN:'Κλείσιμο βάρδιας',SHIFT_CLOSED_WITH_PENDING_INVOICES:'Κλείσιμο βάρδιας με εκκρεμή τιμολόγια',SHIFT_CLOSING_COUNT_RECORDED:'Καταμέτρηση κλεισίματος βάρδιας',SHIFT_FORCE_CLOSED_BY_MANAGEMENT:'Αναγκαστικό κλείσιμο βάρδιας',
  POS_BARCODE_PRICE_APPROVED:'Έγκριση νέας τιμής barcode',POS_BARCODE_PRICE_REJECTED:'Απόρριψη νέας τιμής barcode',ONLINE_RADIO_CONFIG_UPDATED:'Ρυθμίσεις ραδιοφώνου',OPERATOR_PERMISSION_UPDATED:'Αλλαγή δικαιωμάτων χειριστή POS',OPERATOR_PERMISSIONS_COPIED:'Αντιγραφή δικαιωμάτων POS',OPERATOR_PIN_CHANGED:'Αλλαγή PIN χειριστή POS',OPERATOR_POS_ACCESS_UPDATED:'Αλλαγή πρόσβασης POS',OPERATOR_EMPLOYEE_PROVISIONED:'Νέος χειριστής POS',
  CUSTOMER_RECEIPT_CANCELLED:'Ακύρωση είσπραξης πελάτη',CUSTOMER_BALANCE_PAYMENT:'Είσπραξη από πελάτη',CUSTOMER_WORK_CARD_LINK_UPDATED:'Κάρτα πελάτη',STORE_TERMINAL_DELETED:'Διαγραφή τερματικού',
  WORKFORCE_EMPLOYEE_CREATED:'Νέος εργαζόμενος',WORKFORCE_EMPLOYEE_UPDATED:'Αλλαγή στοιχείων εργαζομένου',WORKFORCE_LEAVE_REQUESTED:'Αίτημα άδειας',WORKFORCE_SCHEDULE_CREATED:'Νέο πρόγραμμα εργασίας',
};
const transactions={SUPPLIER_PAYMENT:'Πληρωμή προμηθευτή',OTHER_EXPENSE:'Έξοδο',TRANSFER_AMOUNT:'Μεταφορά ποσού',BANK_DEPOSIT:'Κατάθεση τράπεζας',OWNER_WITHDRAWAL:'Ανάληψη ιδιοκτήτη',CUSTOMER_RECEIPT:'Είσπραξη πελάτη'};
// A request event proves only that the operator asked for the change.
export const operatorActivityRequests=Object.freeze(['OWNER_AREA_CHANGE_REQUESTED','OWNER_PRODUCT_CHANGE_REQUESTED','OWNER_TOOL_CHANGE_REQUESTED']);
// Written by the system as a side effect of an invoice, not chosen by anyone.
export const operatorActivityAutomatic=Object.freeze(['INVOICE_SHELF_LABEL_SUGGESTIONS','PURCHASE_COST_INCREASED','SUPPLIER_DISCOUNT_REDUCED','PURCHASE_SAVED_MAPPINGS_APPLIED']);
export function operatorActivityLabel(kind,event,capability){
  if(kind==='TRANSACTION')return transactions[event]||'Κίνηση χρημάτων';
  if(operatorActivityRequests.includes(event))return rights.get(capability)||'Αλλαγή στοιχείων';
  return events[event]||rights.get(event)||rights.get(capability)||'Άλλη ενέργεια';
}
