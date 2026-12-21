# Claude: τιμολόγηση χωρίς κίνηση αποθήκης — 21/12/2026

Αίτημα ιδιοκτήτη 14:16. Κατάσταση: **AWAITING LAB** (τοπικές δοκιμές connector· CI εκκρεμεί).

## Τι
- `mws_prepare_invoice_purchase_orders` και `mws_prepare_finalize_purchase_drafts`: νέα πεδία `postStock: false` + υποχρεωτικό `stockReason` (5–300).
  Μόνο Ιδιοκτήτης/Super Admin.
- Τιμολόγηση (Οριστικό → Τιμολογημένο): μόνο όσα είναι σε αναμονή τιμολόγησης· native PATCH status INVOICED με `excludeStockLineIds` = όλες οι
  γραμμές με είδος — η ίδια επιλογή «γραμμές αποθήκης» της τιμολόγησης στο POS/BackOffice (εγγραφή στην καρτέλα προμηθευτή, InvoiceStockExclusionEmail,
  audit INVOICE_STOCK_LINES_EXCLUDED). Όσα έχουν ήδη απόθεμα από την οριστικοποίηση εξαιρούνται.
- Οριστικοποίηση προχείρων: τιμολόγιο με πρόχειρο παραστατικό → PATCH FINAL με `requireAwaitingInvoice:true` και αμέσως INVOICED όπως παραπάνω.
  Πιστωτικό με πρόχειρο παραστατικό → εγκεκριμένο πιστωτικό χωρίς είδη (`/api/purchase-orders/value-only-credit`, κατηγορία OTHER,
  αιτιολογία «Χωρίς κίνηση αποθήκης: …»). Χωρίς πρόχειρο παραστατικό → εξαιρείται (η οριστικοποίηση θα κινούσε απόθεμα).
- posting guard: `requireAwaitingInvoice` (409 αν η οριστικοποίηση θα καταχωρούσε απόθεμα) και `stockExclusionReason` στο audit/email.
  Χωρίς τα πεδία, καμία αλλαγή συμπεριφοράς.

## Όρια
- Γραμμές με αξία χωρίς αντιστοίχιση είδους απορρίπτονται όπως σήμερα στην τιμολόγηση.
- LAB: ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ (LAB-REOPEN-2P-20261110 / -B σε αναμονή τιμολόγησης). NOT TESTED.
