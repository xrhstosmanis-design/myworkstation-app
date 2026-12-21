# 2026-12-21 — Πιστωτικά «μόνο αξίας» (λίστα ιδιοκτήτη §3, επιλογή Α)

## Τι αλλάζει
- Νέο native `POST /api/purchase-orders/value-only-credit` (`server/src/routes/purchase-value-credit.js`, mount στο `index.js`):
  έως 50 πρόχειρα ΠΙΣΤΩΤΙΚΑ αγοράς → εγκεκριμένο `PurchaseDocument` CREDIT_NOTE, `sourceType=VALUE_CREDIT`,
  χωρίς γραμμές, χωρίς `StockMovement`/`StoreProduct`. Το πρόχειρο αρχειοθετείται με τους ελέγχους της §1 (`archiveOne`, εξάγεται πλέον).
- Ρόλοι: SUPER_ADMIN/OWNER/ADMIN/MANAGER· όχι staff/POS. Κλείδωμα `lockInvoiceStore`. Audit `PURCHASE_VALUE_CREDIT_POSTED`.
- Ένα πρόχειρο → ένα πιστωτικό (ντετερμινιστικό id από `companyId`+draft document)· επανάληψη = idempotent.
- Αρνείται: όχι πιστωτικό, χωρίς προμηθευτή/αριθμό, ποσά που δεν συμφωνούν, ήδη εγκεκριμένο πιστωτικό ίδιου αριθμού στον ίδιο προμηθευτή.
- Claude: `mws_prepare_value_credit_notes` → `VALUE_CREDIT_NOTES` confirm (μόνο Ιδιοκτήτης/Super Admin).

## Γιατί όχι η υπάρχουσα «αξία μόνο»
Η `value-only-invoice` δημιουργεί MANUAL DRAFT χωρίς γραμμές που δεν εγκρίνεται ποτέ (παραγωγή: 1 τέτοιο, κολλημένο σε DRAFT)·
η καρτέλα προμηθευτή μετρά μόνο APPROVED. Το πρότυπο είναι το `POS_TURNOVER_CREDIT` (εγκεκριμένο πιστωτικό χωρίς γραμμές).

## Δεν αλλάζει
Οριστικοποίηση/τιμολόγηση, πληρωμές, myDATA, αρχεία με hash (purchase-orders.js, store-transactions.js).

## Έλεγχος
- `test/purchase-value-credit.test.js`, `test/claude-workstation-archive.test.js` (τοπικά 4/4 για το Claude· το native τρέχει μόνο στο CI).
- LAB: εκκρεμεί (ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ) μετά το deploy. CI PASS ≠ LAB PASS.
