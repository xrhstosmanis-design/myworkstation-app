# 2026-12-23 — Προσωπικός λογαριασμός BackOffice: καταχώριση τιμολογίου με επιλογή λιανικών

Αναφορά: Αχαρνών 309, λογαριασμός «theo», ΑΦΟΙ ΚΑΜΠΑΝΗ ΤΔΑ 3445: «Δεν υπάρχει δικαίωμα για αυτή την ενέργεια».

## Αιτία
Το #4919 (22/12) πρόσθεσε στο PATCH οριστικοποίησης/τιμολόγησης το πεδίο `retailPriceSelections`. Ο έλεγχος προσωπικού (`backoffice-staff-access.js`, `invoices.approve`) δέχεται μόνο `status`, `expectedReopenVersion`, `excludeStockLineIds`, `returnForCorrection`, οπότε κάθε καταχώριση με τσεκαρισμένη νέα λιανική απορριπτόταν.

## Αλλαγή
- `server/src/services/backoffice-staff-access.js`: για `FINAL`/`INVOICED` επιτρέπεται και `retailPriceSelections`· μη κενή λίστα θέλει επιπλέον `products.price-edit` (αλλιώς 403 `STAFF_INVOICE_RETAIL_DENIED` με σαφές μήνυμα).
- `client/src/components/commerce/installPurchaseOrdersSuite.js`: προσωπικό χωρίς `products.price-edit` δεν βλέπει τον διάλογο λιανικών· καταχωρίζει με τις υπάρχουσες τιμές.
- Δοκιμές: `server/test/backoffice-staff-actions.test.js` (+2).

## Επαναφορά
Revert του PR· χωρίς αλλαγές σχήματος ή δεδομένων.
