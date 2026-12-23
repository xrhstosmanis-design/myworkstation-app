# 2026-12-23 — efood LAB: ο δέκτης δεν φτιάχνει πίνακες την ώρα που τρέχει

## Συμβάν
Deploy #4938 (20:03Z) και #4939 (20:25Z): `update_failed`. Στην εκκίνηση το `ensure-pos-cash-paper-schema.js` (store lifecycle) σταμάτησε με
`Unreviewed database relation: EfoodLabOrder`. Ο δέκτης efood LAB του #4936 δημιουργούσε `EfoodLabOrder` και `EfoodWebhookAttempt`
με `CREATE TABLE IF NOT EXISTS` την ώρα που έτρεχε, χωρίς δήλωση στο lifecycle. Live έμεινε το #4937· κάθε επανεκκίνηση θα σταματούσε.
Οι δύο πίνακες ήταν άδειοι (0 γραμμές) και αφορούν μόνο το ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ.

## Αλλαγή
- `server/src/integrations/efood/lab-receiver-postgres.js`: `ensureEfoodLabReceiverSchema` μόνο ελέγχει ότι υπάρχουν οι πίνακες (503 `EFOOD_LAB_RECEIVER_PENDING_REVIEW` αλλιώς). Η DDL μένει στο `createEfoodLabReceiverSchema`, που δεν το καλεί κανένα route.
- Δοκιμές: `server/test/efood-lab-receiver-no-runtime-ddl.test.js` (νέο), `efood-lab-receiver-postgres.test.js` φτιάχνει τους πίνακες ρητά.
- `server/scripts/drop-empty-efood-lab-receiver.js` (νέο, στο `npm start` πριν από τον έλεγχο lifecycle): σβήνει τους δύο πίνακες μόνο όσο είναι άδειοι (ίδιο μοτίβο με `drop-empty-catalog-replace-audit.js`). Έγκριση ιδιοκτήτη 23/12 22:36. Στις 22:40 ήταν 0 γραμμές και οι δύο.

## Εκκρεμεί (συνεδρία efood)
Δήλωση των δύο πινάκων στο lifecycle (όπως `EfoodLabOrderRun`) και ελεγμένη εγκατάσταση· μέχρι τότε ο δέκτης LAB απαντά 503.

## Επαναφορά
Revert του PR· οι πίνακες ξαναγίνονται με `createEfoodLabReceiverSchema` μόνο μετά τη δήλωσή τους στο lifecycle.
