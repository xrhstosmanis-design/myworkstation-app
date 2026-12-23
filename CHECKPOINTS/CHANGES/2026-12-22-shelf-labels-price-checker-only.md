# 2026-12-22 — Ετικέτες ραφιού μόνο με Price Checker + αυτόματη έναρξη

Ρητή οδηγία ιδιοκτήτη (22/12/2026): «θα ενεργοποιείται μόνο με price checker».

## Αλλαγές
- `server/src/services/shelf-label-tracker.js`: `priceCheckerActive(db, scope)` — ένα φθηνό ερώτημα (StorePaidModule του καταστήματος, αλλιώς CompanyModule, ενεργή άδεια), ίδιος κανόνας με την ημερήσια αναφορά Price Checker.
- `server/src/routes/shelf-label-tracker.js`:
  - `GET pending`: χωρίς Price Checker → `{tracking:false, priceCheckerRequired:true}` (το σήμα του POS κρύβεται). Με Price Checker και χωρίς σημείο αναφοράς → αυτόματη έναρξη (advisory lock, μία φορά).
  - `POST start`: 403 `PRICE_CHECKER_REQUIRED` χωρίς Price Checker.
  - `db` / `priceCheckerEnabled` / `labelSettings` εγχεόμενα για δοκιμές.
- Claude: `mws_shelf_labels_pending` / `mws_prepare_shelf_labels` εξηγούν τον κανόνα.
- Δοκιμές: `server/test/shelf-label-tracker.test.js` (+2).
- PDF: `docs/manual/shelf-labels/MyWorkStation_Odigies_Etiketes_Rafiou_Price_Checker_2026-12-22.pdf`.

## Παραγωγή (22/12, ανάγνωση)
- Σημείο αναφοράς υπήρχε μόνο στο ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ (έχει Price Checker).
- Price Checker ενεργό: ΔΡΑΚΟΥ, Περίπτερο Διαδόχου Παύλου, εργαστήρια. Εκεί η παρακολούθηση θα ξεκινήσει στο πρώτο άνοιγμα POS μετά το deploy.

## Επαναφορά
Revert του PR· δεν υπάρχουν αλλαγές σχήματος ή δεδομένων.
