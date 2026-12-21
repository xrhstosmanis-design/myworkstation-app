# 2026-12-21 — Εκκρεμείς ετικέτες ραφιού (νέα είδη / αλλαγές τιμών): παρακολούθηση, POS, Claude

## Αίτημα ιδιοκτήτη
Να ελέγχεται ποιες ετικέτες έχουν τυπωθεί για νέα προϊόντα και αλλαγές τιμών, με αναφορά και κουμπί στο POS για εκτύπωση.

## Τι αλλάζει
- `services/shelf-label-tracker.js` (χωρίς νέους πίνακες, μόνο `StoreOperatorAudit`):
  `SHELF_LABEL_BASELINE` (στιγμιότυπο τιμών στην έναρξη) και `SHELF_LABEL_PRINTED` (κλειδί barcode + λεπτά, πηγή, χειριστής).
  Εκκρεμεί: τρέχουσα τιμή ≠ τελευταία τυπωμένη (ή σημείο αναφοράς), ή νέο είδος/barcode. Πιάνει κάθε πηγή αλλαγής τιμής.
  Χωριστά: είδη χωρίς barcode, χωρίς τιμή. Σήμανση τυπωμένων ΜΟΝΟ με την τρέχουσα τιμή (αλλιώς μένει εκκρεμές).
- `routes/shelf-label-tracker.js` + `index.js`: `GET …/pending`, `POST …/start` (όχι POS), `POST …/printed`
  (`/api/shelf-labels/stores/:storeId`). Ιδιοκτήτης/Διαχειριστής/Υπεύθυνος ή POS του ίδιου καταστήματος· όχι Προσωπικό. Module INVENTORY.
- POS: `PosPendingLabelsBadge` στην κεφαλίδα («🏷 N ετικέτες για εκτύπωση») → παράθυρο «Ετικέτες προϊόντων» με «Πρόσθεσε τις εκκρεμείς»,
  και μετά την εκτύπωση «Ναι, σημείωσέ τες ως τυπωμένες».
- Claude: `mws_shelf_labels_pending`, `mws_prepare_shelf_labels` (start / markPrinted) → confirm `SHELF_LABELS`. Αναφορά στο κατάστημα με
  το υπάρχον `mws_prepare_report_email` (με ρητό ναι).

## Έλεγχος
`test/shelf-label-tracker.test.js` (τοπικά PASS). LAB: εκκρεμεί. CI PASS ≠ LAB PASS.

## Συμπλήρωμα: αυτόματη σήμανση και ημερήσια αναφορά
- Ημερήσιο email Price Checker: το στιγμιότυπο (`price-checker-daily-report.js` → `snapshot`) περιέχει `labels` (έως 50 εκκρεμείς + πλήθος χωρίς barcode)·
  `shared/price-checker-report.mjs` προσθέτει γραμμές «Ετικέτα · νέο είδος / νέα τιμή» και σύνοψη. Ο ορισμός του πίνακα `PriceCheckerDailyReport` δεν αλλάζει.
- Αυτόματη σήμανση «τυπώθηκε»: επιβεβαίωση τοποθέτησης καρτελακιού Price Checker (`price-checker-shelf.js` /placed, πηγή PRICE_CHECKER)
  και εκτύπωση ετικετών τιμολογίου στο BackOffice (`invoiceShelfLabels.js`, πηγή INVOICE_LABELS). Σφάλματα της σήμανσης δεν μπλοκάρουν την εκτύπωση.
- Χωρίς `StoreOperatorAudit` (βάσεις δοκιμών) η παρακολούθηση θεωρείται ανενεργή.

## Συμπλήρωμα 2
- POS: εκτύπωση μίας ετικέτας (καλάθι, κάρτα barcode) σημειώνει «τυπώθηκε» (όχι για χειροκίνητη τιμή καλαθιού).
- Προσωπικό με «Εκτύπωση ειδών και ετικετών» (`products.print`): `staffRequestCapability` αντιστοιχίζει GET …/pending και
  POST …/printed σε `products.print`· ο route δέχεται Προσωπικό μόνο με αυτό το δικαίωμα στο ίδιο κατάστημα και ξαναελέγχει με
  `requireStaffAction` πριν από τη σήμανση. Η έναρξη παρακολούθησης μένει μόνο Ιδιοκτήτης/Διαχειριστής/Υπεύθυνος.
