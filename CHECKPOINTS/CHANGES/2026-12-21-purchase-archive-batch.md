## 21/12/2026 — Λίστα ιδιοκτήτη §1: αρχειοθέτηση πρόχειρων με αιτιολογία (έως 50), επαναφορά · CODE / AWAITING CI · NOT TESTED

Owner: σελίδα Claude. Branch `feat/purchase-archive-batch-20261221`.

### Αλλαγή

Νέο `routes/purchase-archive.js` (mount στο `index.js`). Το hash-bound `purchase-orders.js` δεν αλλάζει.

- **`POST /api/purchase-orders/archive-batch {storeId, orderIds ≤50, reason}`**
  - Κριτήρια του native `/:orderId/archive`: `NEW`, όχι αναμονή τιμολογίου, όχι επαναφερμένο, χωρίς `PurchaseOrderPosting`, χωρίς `InvoiceStockPosting`, παραστατικό `DRAFT` χωρίς πληρωμή ή κατανομή.
  - Δεν ισχύει ο περιορισμός «μόνο myDATA». Ένα πρόχειρο POS ή προμήθειας τράπεζας αρχειοθετείται επίσης.
  - Η θυρίδα myDATA (αν υπάρχει) γίνεται ARCHIVED. Η προηγούμενη κατάστασή της κρατιέται στο audit.
- **`POST /api/purchase-orders/unarchive-batch {storeId, orderIds ≤50, reason}`**: `ARCHIVED` → `NEW`, παραστατικό → `DRAFT`, θυρίδα στην προηγούμενη κατάσταση (αλλιώς `IN_REVIEW`).
- **Κοινά στοιχεία των δύο:**
  - Ρόλοι: SUPER_ADMIN, OWNER, ADMIN, MANAGER. Όχι Προσωπικό, όχι POS.
  - Μία συναλλαγή με `lockInvoiceStore`.
  - Αποτέλεσμα ανά τιμολόγιο (εκτελέστηκε ή γιατί όχι), idempotent.
  - Audit `PURCHASE_INVOICE_DRAFT_ARCHIVED` / `…_UNARCHIVED` με `reason`.
- **Claude:** `mws_prepare_archive_purchase_invoices` (`restore` για επαναφορά), με προεπισκόπηση αριθμού, προμηθευτή, ποσού και όσων δεν επιτρέπονται. Εκτέλεση με `mws_confirm`. Για «πριν από ημερομηνία Χ» η λίστα έρχεται από το `mws_purchase_invoices` (status NEW).

### Tests

- `claude-workstation-archive.test.js` (2, τοπικά 2/2).
- `purchase-archive.test.js` (2, μόνο CI): κριτήρια, ρόλοι, audit, επαναφορά θυρίδας.

### Αποδοχή (NOT TESTED)

LAB: αρχειοθέτηση 2 πρόχειρων με αιτιολογία, επαναφορά του ενός, έλεγχος audit και θυρίδας.
