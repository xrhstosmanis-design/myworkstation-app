# §4β Συγχώνευση διπλού προμηθευτή — 21/12/2026

Έγκριση σχεδιασμού από τον ιδιοκτήτη 18:06 («Ξεκινα»). Κατάσταση: **AWAITING LAB** (τοπικές δοκιμές· CI εκκρεμεί).

## Τι
- `services/supplier-merge.js`: `planSupplierMerge` / `applySupplierMerge` (μία συναλλαγή, advisory lock εταιρείας, FOR UPDATE στους δύο).
  Μεταφέρει "supplierId" source→target σε: PurchaseOrder, PurchaseDocument, PurchaseOrderPosting, DocumentInbox, DispatchNote, Expense,
  StoreTransaction, SupplierPaymentSettlement, SupplierDeposit, SupplierBalanceAdjustment, SupplierAddress, SupplierBusinessUnit,
  SupplierProductMapping, SupplierProductLink (πίνακες που δεν υπάρχουν παραλείπονται). Ίδιες αντιστοιχίσεις του source σβήνονται πρώτα.
  Ο source γίνεται `active=false` με σημείωση· δεν διαγράφεται. Audit `SUPPLIER_MERGED` σε κάθε επηρεαζόμενο κατάστημα.
- Αρνήσεις (τίποτα δεν αλλάζει): ίδιος προμηθευτής, όχι στην εταιρεία, ανενεργός target, διαφορετικό ΑΦΜ και στους δύο,
  ίδιος τύπος+αριθμός παραστατικού και στους δύο, ίδιος κωδικός σε διαφορετικό είδος.
- Native `POST /api/commerce/suppliers/merge/preview` και `POST /api/commerce/suppliers/merge` (μόνο OWNER/SUPER_ADMIN, όχι staff/POS).
- Claude `mws_prepare_merge_suppliers` → `MERGE_SUPPLIERS` (υποχρεωτική αιτιολογία).
- Χωρίς αλλαγή σχήματος. Χωρίς αυτόματη αναίρεση.

## LAB αποδοχής — NOT TESTED
ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ: δύο δοκιμαστικοί προμηθευτές (π.χ. LAB ΔΟΚΙΜΗ ΠΡΟΜΗΘΕΥΤΗ …), πριν/μετά πλήθη ανά πίνακα και καρτέλα.
