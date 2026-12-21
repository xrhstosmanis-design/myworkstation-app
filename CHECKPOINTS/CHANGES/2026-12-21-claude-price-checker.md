# 2026-12-21 — Claude: διαχείριση Price Checker

## Τι αλλάζει (μόνο `claude-workstation/`, χωρίς αλλαγή native)
- `price-checker-tools.js`:
  - `mws_price_checker_overview`: συσκευές (έως 4, κατάσταση), καρτελάκια ραφιού (σωστά / νέα ετικέτα / έλεγχος), αλλαγές καταλόγου, ημερήσια αναφορά.
  - `mws_price_checker_quote`: τι τιμή δείχνει το Price Checker για έως 20 barcode.
  - `mws_prepare_price_checker` → confirm `PRICE_CHECKER`: `addDevice` (σύνδεσμος ζεύξης 15′ μόνο μετά το ναι), `removeDevice`,
    `shelfPrices` (καταγραφή τιμής καρτελακιού, προεπισκόπηση σύγκρισης με ενεργή τιμή), `untrackBarcodes`.
- Native διαδρομές `/api/price-checker/stores/:storeId/...` με τους ίδιους κανόνες του BackOffice (Ιδιοκτήτης/Διαχειριστής/Υπεύθυνος,
  ενεργό module PRICE_CHECKER, όχι Προσωπικό/POS). Οι τιμές ειδών αλλάζουν με `mws_prepare_product_update`.
- `native-client.js`: PUT μόνο για `…/shelf-checks`· DELETE επιπλέον μόνο για συσκευή Price Checker και καρτελάκι.
- Εκτύπωση ετικετών μένει στο BackOffice (φυσικός εκτυπωτής).

## Έλεγχος
`test/claude-workstation-price-checker.test.js` (τοπικά PASS). LAB: εκκρεμεί. CI PASS ≠ LAB PASS.
