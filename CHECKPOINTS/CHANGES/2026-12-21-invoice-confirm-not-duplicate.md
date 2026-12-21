## 21/12/2026 — Λίστα ιδιοκτήτη §7β: «δεν είναι διπλό» με αιτιολογία, για συγκεκριμένο ζεύγος · CODE / AWAITING CI · NOT TESTED

Owner: σελίδα Claude. Απόφαση ιδιοκτήτη (21/12 05:58, «ξεκίνα») στην πρόταση: μόνο Ιδιοκτήτης/Super Admin, υποχρεωτική καταγεγραμμένη αιτιολογία, μόνο για το παραστατικό που αναφέρει το μήνυμα. Branch `feat/invoice-confirm-not-duplicate-20261221`. Περιλαμβάνει και το §7α (#4860).

### Σχεδιασμός

Δεν περνά νέα παράμετρος στις διαδρομές οριστικοποίησης. Η επιβεβαίωση αποθηκεύεται ως `StoreOperatorAudit` με `eventType='INVOICE_NOT_DUPLICATE_CONFIRMED'` και `details {orderId, sourceDocumentId, otherKey ("DOC:<PurchaseDocument>" | "MYDATA:<MyDataInboundDocument>"), reason, support, stockChanged:false}`. Οι δύο έλεγχοι διπλοεγγραφής παραλείπουν **μόνο** αυτό το ζεύγος. Για δύο πρόχειρα το ζεύγος ισχύει και αντίστροφα. Δεν προστέθηκε καμία νέα σχέση στη βάση και δεν άλλαξε κανένα hash-bound αρχείο (π.χ. `purchase-orders.js`).

- `lib/invoice-not-duplicate.js`: `acknowledgedDuplicates()`.
- `lib/invoice-line-evidence.js` (POS/myDATA): παραλείπει `MYDATA:<id>` που έχει επιβεβαιωθεί. Από το §7α το μήνυμα και το `duplicate` λένε ποιο παραστατικό είναι.
- `lib/invoice-common-draft.js` (`assertInvoiceStockAvailable`, έλεγχος αριθμού/ποσού): παραλείπει `DOC:<id>` που έχει επιβεβαιωθεί. Το μήνυμα λέει πλέον ποιο πρόχειρο (αριθμός, ημερομηνία, ποσό). Το error φέρει `duplicate {documentId, orderId…}`. Το όριο >20 υποψηφίων εξακολουθεί να μπλοκάρει.
- Νέες διαδρομές (`routes/invoice-not-duplicate.js`, mount στο `index.js` με `auth`, `posPurchaseOrderAccess`, `INVENTORY`):
  - `GET /api/purchase-orders/:orderId/duplicate-check?storeId`: τρέχει τον ίδιο έλεγχο σε συναλλαγή που κάνει πάντα rollback και επιστρέφει το πρώτο διπλό.
  - `POST /api/purchase-orders/:orderId/not-duplicate {storeId, otherDocumentId|mydataDocumentId, reason ≥10}`: μόνο `role=OWNER`, όχι Προσωπικό ή POS. Ελέγχει ότι το άλλο παραστατικό ανήκει στο ίδιο κατάστημα. Είναι idempotent.
- Claude:
  - `mws_invoice_duplicate_check`
  - `mws_prepare_confirm_not_duplicate`: δέχεται μόνο το παραστατικό που μπλοκάρει **τώρα**.
  - `mws_confirm` (NOT_DUPLICATE).

### Tests

- `claude-workstation-duplicates.test.js` (2, τοπικά 2/2).
- `invoice-not-duplicate.test.js` (2, μόνο στο CI γιατί χρειάζεται zod): ρόλοι, αιτιολογία, scope, idempotency, ζεύγος και στις δύο κατευθύνσεις.

### Αποδοχή (NOT TESTED)

LAB: δύο πρόχειρα με ίδιο ΑΦΜ, κοντινό ποσό και ημερομηνία.
1. Η οριστικοποίηση σταματά και το μήνυμα λέει ποιο πρόχειρο είναι το «διπλό».
2. Ο Ιδιοκτήτης επιβεβαιώνει «δεν είναι διπλό» με αιτιολογία μέσω Claude.
3. Η οριστικοποίηση προχωρά μόνο για αυτό το ζεύγος.
