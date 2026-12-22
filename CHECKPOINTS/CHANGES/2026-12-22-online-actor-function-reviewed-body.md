# 2026-12-22 — Αποκατάσταση εκκίνησης: ένα reviewed σώμα για mws_preserve_online_transaction_actor

## Πρόβλημα
Από το ada5357 (#4895) και μετά τα production deploys αποτυγχάνουν (update_failed) στο
`ensure-pos-cash-paper-schema.js` → `validateDatabase` με
`Changed reviewed database guard: StoreTransaction.mws_preserve_online_transaction_actor_trg` (409).
Η συνάρτηση ορίζεται σε δύο αρχεία με σημασιολογικά ίδιο αλλά διαφορετικά στοιχισμένο σώμα:
- `kat-online-ordering-bootstrap.js` → sha 2306e1c6… (αυτό που έχει το reviewed manifest)
- `online-transaction-actor-fix.js` → sha dd0da5e1… (αυτό που έχει τώρα η βάση)

## Αλλαγή
- `server/src/online-actor-function.js`: το reviewed σώμα (sha 2306e1c6…) και `syncOnlineActorFunction(db)` που κάνει
  CREATE OR REPLACE μόνο όταν το σώμα στη βάση διαφέρει (δεν αγγίζει trigger ούτε τον πίνακα).
- `server/scripts/sync-online-actor-function.js`: τρέχει στο root `start` αμέσως πριν από το `ensure-pos-cash-paper-schema.js`.
  Σε σφάλμα γράφει warning και συνεχίζει (ο έλεγχος guard μένει ο ίδιος).
- `online-transaction-actor-fix.js`: ίδιο σώμα byte-προς-byte με το kat bootstrap.
- Test `server/test/online-actor-function-body.test.js`: τα δύο αρχεία = manifest sha· η σειρά στο start.

Χωρίς αλλαγή σχήματος, manifest ή συμπεριφοράς της συνάρτησης.
