# 2026-12-21 — Claude: αλλαγή τιμής/ΦΠΑ/κατάστασης ειδών (λίστα ιδιοκτήτη §5, μέρος «ενημέρωση»)

## Τι αλλάζει
- Νέο `claude-workstation/product-update-tools.js`: `mws_prepare_product_update` (έως 50 είδη) → confirm `PRODUCT_UPDATE`.
- Ανάγνωση: `GET /api/owner-products/catalog?productId=`· εγγραφή: native `PATCH /api/owner-products/:id/prices`
  (ιστορικό τιμών `ProductPriceHistory` όπως στην οθόνη). Η PATCH αγγίζει μόνο τα καταστήματα που στέλνονται.
- `scope=STORE`: μόνο το κατάστημα· `scope=ALL_STORES`: βασική τιμή + όλα τα καταστήματα του είδους. ΦΠΑ πάντα εταιρικό.
- Πριν από κάθε εγγραφή ξαναδιαβάζεται η καρτέλα· αν άλλαξε από την προεπισκόπηση, σταματά για αυτό το είδος.
- Μόνο Ιδιοκτήτης/Super Admin. Native κώδικας δεν αλλάζει.

## Δεν περιλαμβάνεται
Αλλαγή ονομασίας/κατηγορίας/barcode (η `PATCH /card` είναι πλήρης αντικατάσταση· θέλει ξεχωριστή, προσεκτική δουλειά) και μαζική δημιουργία ειδών.

## Έλεγχος
`test/claude-workstation-product-update.test.js` (τοπικά PASS). LAB: εκκρεμεί. CI PASS ≠ LAB PASS.
