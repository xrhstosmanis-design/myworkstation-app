# 2026-12-21 — Claude: ονομασία / κατηγορία / barcode ειδών (λίστα ιδιοκτήτη §5)

## Γιατί όχι η PATCH /:id/card
Ξαναγράφει όλη την καρτέλα και βάζει προεπιλογές σε πεδία που δεν στέλνονται (εκπτώσεις, τιμή προσωπικού κ.λπ.).

## Τι αλλάζει
- Νέο `routes/owner-product-basic.js`, πίσω από `requireOwnerProductAccess` (Ιδιοκτήτης/Super Admin) και `productAuditCapture` (ιστορικό):
  - `PATCH /api/owner-products/:id/basic {expectedName, name?, categoryId?, subcategoryId?}` — μόνο αυτά τα πεδία, έλεγχος ταυτόχρονης αλλαγής
    (expectedName), ενεργή κατηγορία/υποκατηγορία της εταιρείας· αλλαγή κατηγορίας μηδενίζει υποκατηγορία αν δεν δοθεί.
  - `POST /api/owner-products/:id/barcodes {barcode, unitMultiplier}` — αρνείται barcode άλλου είδους, έως 30 ανά είδος, advisory lock ανά barcode.
- Claude: `mws_prepare_product_card` (έως 50 είδη) → confirm `PRODUCT_CARD`. Νέο είδος χωρίς barcode: το αποτέλεσμα ζητά ειδοποίηση προς τον
  ιδιοκτήτη του καταστήματος (προτίμηση ιδιοκτήτη).

Έλεγχος: `claude-workstation-product-update.test.js` (τοπικά PASS). LAB: εκκρεμεί. CI PASS ≠ LAB PASS.

## Μαζική δημιουργία ειδών (§5)
- Claude `mws_prepare_new_products` (έως 50): κάθε είδος περνά από τους ίδιους ελέγχους του `mws_prepare_new_product`·
  διπλό barcode μέσα στη λίστα ή barcode που υπάρχει → απόρριψη. Confirm `NEW_PRODUCTS` → native `POST /api/owner-products/new-card`
  ένα-ένα με σταθερό `requestId` ανά είδος (επανάληψη χωρίς διπλά). Είδη χωρίς barcode επισημαίνονται για ειδοποίηση του καταστήματος.
