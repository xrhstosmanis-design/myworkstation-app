# 24/12/2026 — Δήλωση 8 πινάκων που δημιουργούνται αργότερα · AWAITING CI

Ρητή οδηγία ιδιοκτήτη 24/12/2026 00:25. Συνέχεια του `2026-12-23-efood-tables-startup-catalogue.md`.

Οκτώ πίνακες δημιουργούνται στην πρώτη χρήση μιας λειτουργίας και δεν ήταν δηλωμένοι στον έλεγχο εκκίνησης. Η πρώτη χρήση θα μπλόκαρε κάθε επόμενο deploy και επανεκκίνηση:
- `PlatformAiCreditEvent`: γράφεται όταν τελειώσει η πίστωση παρόχου AI.
- `PurchaseDocumentAdjustment`: προσαρμογές παραστατικών αγορών.
- `RetailRfidTag`, `RetailRfidExitRead`: έξοδος RFID.
- `InvoiceLearningDocument`, `InvoiceLearningLine`, `InvoiceLearningBarcodeCandidate`, `SupplierInvoiceLearningProfile`: Invoice Learning Lab.

Κανένας δεν υπήρχε στην παραγωγή στις 23/12 23:00. Οι ορισμοί βγήκαν από τα πραγματικά `CREATE` του κώδικα σε PostgreSQL 16. Δοκιμή στο CI δημιουργεί όλους τους πίνακες και τρέχει ολόκληρο τον έλεγχο εκκίνησης.

Οι `SupplierExpectedReceipt*` μένουν εκτός: κανένα route δεν τους δημιουργεί, έχουν χωριστή ελεγχόμενη εγκατάσταση.

Καμία αλλαγή σε δεδομένα ή σχήμα.
