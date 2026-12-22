# 22/12/2026 — Η εκκίνηση δεν ανταγωνίζεται τα ταμεία για κλειδώματα · AWAITING CI

## Παρατήρηση (παραγωγή, logs)
- Deploy `35599dfe7` (#4911), 14:12:58: `ensure-pos-cash-paper-schema.js` → `could not obtain lock on relation "public.StoreLifecycleFence"` (55P03) και μετά τις 3 προσπάθειες. Render `update_failed`, live έμεινε το `5a32aec37`.
- 14:12:23–14:12:36: το `ensure-workforce-v2-schema.js` κράτησε 12,7 s (συνολικά 6,5 s όλα τα ίδια βήματα στην επανεκκίνηση). Στο ίδιο διάστημα η live έκδοση έδωσε P2028, statement timeout και `pos_checkout` έως 9,8 s. Η σύνδεση των δύο είναι ισχυρή ένδειξη από τον χρόνο, όχι απόδειξη από `pg_stat_activity`.

## Αιτία και αλλαγή
1. Ο έλεγχος ήδη εγκατεστημένου καταλόγου ζητούσε `EXCLUSIVE … NOWAIT` στο `StoreLifecycleFence`, που συγκρούεται με το `FOR SHARE` κάθε εγγραφής POS. Τώρα ο έλεγχος παίρνει `SHARE`: επιτρέπει πωλήσεις, εμποδίζει αλλαγή fence. Η πρώτη εγκατάσταση κρατά `EXCLUSIVE`.
2. Τα `ALTER TABLE … ADD COLUMN IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` κλειδώνουν τον πίνακα πριν δουν ότι υπάρχει ήδη. Το Workforce βήμα διαβάζει πρώτα τον κατάλογο και εκτελεί μόνο όσα λείπουν, με το υπάρχον όριο αναμονής 5 s.

## Διατηρείται
Ίδιοι έλεγχοι guards/plan hash/maintenance, ίδια advisory lock και επαναλήψεις 5 s/15 s, fail closed. Καμία αλλαγή σχήματος, δεδομένων, fiscal ή δικαιωμάτων.

## Δέσμευση πηγής
Το `store-lifecycle-executor.js` είναι δεσμευμένο στο `backoffice-company-compatibility.proposed.json`. Ενημερώθηκε μόνο το δικό του SHA-256.

## Έλεγχοι
`workforce-schema-startup-locks.test.js`, `store-lifecycle-executor.test.js` (native: έλεγχος δίπλα σε ενεργό `FOR SHARE`, άρνηση δίπλα σε αλλαγή fence). Αποδοχή: επόμενο deploy σε ώρα πωλήσεων χωρίς 55P03, με «0 applied».

## Εκκρεμεί
Άλλα βήματα που ξαναφτιάχνουν triggers σε κάθε εκκίνηση (βλ. [2026-12-20](2026-12-20-startup-ddl-lock-guard.md)).
