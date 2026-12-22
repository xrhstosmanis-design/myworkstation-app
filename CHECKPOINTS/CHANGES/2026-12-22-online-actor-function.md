# 22/12/2026 — Deploy μπλοκαρισμένο από διαφορετικό σώμα της mws_preserve_online_transaction_actor() · AWAITING CI

## Παρατήρηση (παραγωγή)
- Το deploy του #4898 (7aa99a3) απέτυχε: `Changed reviewed database guard: StoreTransaction.mws_preserve_online_transaction_actor_trg`.
  Το Render κράτησε live την έκδοση #4893 (ba0a8f9), οπότε τα καταστήματα λειτουργούν.
- Αιτία: δύο σενάρια εκκίνησης εγκαθιστούσαν **διαφορετικό** σώμα της ίδιας συνάρτησης.
  - Το `online-transaction-actor-fix.js` (sha dd0da5e1…) τρέχει πρώτο.
  - Το `kat-online-ordering-bootstrap.js` (sha 2306e1c6…, το εγκεκριμένο του lifecycle manifest) τρέχει αργότερα, μέσα στο `index.js`.
  - Στο αποτυχημένο deploy του #4895 (jszip) η εκκίνηση σταμάτησε ανάμεσα στα δύο. Η βάση έμεινε με το dd0d, και κάθε νέα εκκίνηση αποτυγχάνει στον
    έλεγχο του `ensure-pos-cash-paper-schema.js`, που τρέχει πριν από τα δύο σενάρια.
  - **Κίνδυνος:** επανεκκίνηση της τωρινής live εκδοχής θα αποτύγχανε επίσης.

## Αλλαγή
- `server/src/online-actor-function.js`: ο ένας εγκεκριμένος ορισμός, byte-για-byte ο ίδιος με του kat bootstrap (sha 2306e1c6…).
- Το `online-transaction-actor-fix.js` και το `kat-online-ordering-bootstrap.js` χρησιμοποιούν πλέον αυτόν τον ορισμό.
- `server/scripts/restore-online-actor-function.js`: τρέχει στο root `start` **πριν** από το `ensure-pos-cash-paper-schema.js`.
  Αν το σώμα στη βάση διαφέρει, κάνει `CREATE OR REPLACE FUNCTION` με τον εγκεκριμένο ορισμό. Δεν παίρνει lock πίνακα.
- Test: το sha ταιριάζει με το manifest, κανένα αρχείο δεν ορίζει δικό του σώμα, και η σειρά εκκίνησης είναι σωστή.

## Κριτήριο
Το επόμενο deploy γίνεται live. Στα logs εμφανίζεται «online actor function restored» μία φορά, και ο έλεγχος lifecycle περνά.
