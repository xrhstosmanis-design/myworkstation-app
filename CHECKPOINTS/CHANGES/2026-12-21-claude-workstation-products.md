## 21/12/2026 — CLAUDE-MWS-01 · Νέα είδη και συγχωνεύσεις ειδών μέσω Claude · CODE / AWAITING CI · NOT TESTED

Owner: σελίδα Claude. Branch `feat/claude-workstation-products-20261221`.

### Αίτημα ιδιοκτήτη (21/12/2026 00:05)

«Να μπορείς μέσα από την εφαρμογή να ανοίγεις νέα είδη στα τιμολόγια, σε προϊόντα που δεν υπάρχουν στα καταστήματα, και να κάνεις συγχωνεύσεις ειδών.»

### Υλοποίηση (νέο `product-tools.js`, μόνο module claude-workstation)

Ο Claude δεν γράφει απευθείας στη βάση. Χρησιμοποιεί τις υπάρχουσες native διαδρομές της Αποθήκης, με τα δικαιώματα του χρήστη. Για το Προσωπικό, το `staffProductBridge` εφαρμόζει τα `products.create` και `merge`. Για τον Super Admin χρησιμοποιείται audited support token.

- **`mws_product_card_options`**: διαβάζει από το `GET /api/owner-products/new-card/options` τα τμήματα ΦΠΑ, τις κατηγορίες/υποκατηγορίες, τις εταιρείες προϊόντος και τους προμηθευτές.
- **`mws_prepare_new_product`** → **`mws_confirm` (NEW_PRODUCT)** → `POST /api/owner-products/new-card`.
  - Πριν από την επιβεβαίωση ελέγχονται: το τμήμα ΦΠΑ, η κατηγορία/υποκατηγορία, η εταιρεία προϊόντος, ο προμηθευτής και αν υπάρχει ήδη barcode.
  - Αρχικό απόθεμα 0: το απόθεμα μπαίνει από το τιμολόγιο.
  - Λιανική 0 → το είδος μένει ανενεργό.
  - Σταθερό `requestId` (UUID από το idempotency key της επιβεβαίωσης). Μαζί με το native replay (`PRODUCT_CREATED` audit), η επανάληψη δεν δημιουργεί δεύτερο είδος.
- **`mws_prepare_merge_products`** (2–4 είδη, `targetId` = αυτό που μένει) → native `merge/preview`.
  - Τα native εμπόδια επιστρέφονται αυτούσια (μονάδα/ΦΠΑ, άλλα καταστήματα, ανοιχτή απογραφή, barcode συσκευασίας, συνταγές, ανοιχτές παραγγελίες κ.λπ.).
  - Χωρίς εμπόδια → **`mws_confirm` (MERGE_PRODUCTS)** → `merge/confirm` με `previewHash`, `reason`, `confirm:true` και σταθερό `requestId`. Το native ελέγχει ξανά την προεπισκόπηση και απορρίπτει αν άλλαξαν τα στοιχεία.
- Η περιγραφή του `mws_prepare_purchase_invoice_draft` καθοδηγεί: γραμμή χωρίς είδος → νέα καρτέλα → productId στη γραμμή.

### Tests

`claude-workstation-products.test.js` (5 tests):
- λίστα εργαλείων,
- νέο είδος: κανένα write πριν από confirm, ένα POST σε replay, σωστό σώμα,
- αρνήσεις: άγνωστο ΦΠΑ, ξένη υποκατηγορία, υπάρχον barcode, ανενεργό με λιανική 0,
- συγχώνευση: native εμπόδια, λάθος target, σώμα confirm, σταθερό UUID.

Τοπικά, μαζί με writes/core/purchase-fix: 43 pass.

### Αποδοχή (NOT TESTED)

LAB στο ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ μετά το deploy, με ρητό ναι του ιδιοκτήτη ανά ενέργεια:
1. Νέο είδος για γραμμή τιμολογίου και χρήση του στο πρόχειρο.
2. Συγχώνευση δύο δοκιμαστικών ειδών.
