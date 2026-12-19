## 19/12/2026 — Ανάλυση πωλήσεων: ημέρες και ώρες σε ώρα Ελλάδας (όχι UTC) · CODE / AWAITING CI

Owner: σελίδα Claude (CLAUDE-MWS-01, αίτημα ιδιοκτήτη 19/12 17:29: «ομαδοποίηση ανά ημέρα σε ώρα Ελλάδας»). Αλλάζει το `server/src/routes/commerce-v1.js` μόνο στην ομαδοποίηση ημέρας/ώρας. Τα φίλτρα περιόδου ήταν ήδη σωστά (`greeceRangeDate`).

### Αιτία (επαληθευμένη στην παραγωγή, read-only)

`"Sale"."occurredAt"` είναι `timestamp without time zone` και κρατά UTC (information_schema, TimeZone=UTC). Η έκφραση `DATE("occurredAt" AT TIME ZONE 'Europe/Athens')` διαβάζει την τιμή ως ώρα Ελλάδας και τη μετακινεί προς τα **πίσω**, ενώ το `EXTRACT(HOUR FROM "occurredAt")` δίνει ώρα UTC. Μέτρηση για 18/12/2026 (Ελλάδας), σε όλα τα καταστήματα: **79 από 1.270** ολοκληρωμένες πωλήσεις έπεφταν σε λάθος ημέρα.

### Διόρθωση

`("occurredAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Athens'` στο daily και hourly του `/sales/advanced-report` και στο daily της παλαιότερης αναφοράς πωλήσεων (γραμμή ~378), σε SELECT και GROUP BY. Test `server/test/sales-athens-day-grouping.test.js`.

### Δεν αλλάζει / γνωστά υπόλοιπα

Σύνολα περιόδου, φίλτρα, δικαιώματα. Το ίδιο μοτίβο (`"occurredAt" AT TIME ZONE 'Europe/Athens'` πάνω σε naive στήλη) εμφανίζεται και σε `cash-control.js` (φίλτρο FiscalDocument→Sale), `customer-control*.js`, `owner-payments.js` και `platform-super-admin-analytics-details.js`. Χρειάζεται έλεγχος ανά πίνακα, γιατί π.χ. το `CashShiftSession` είναι timestamptz και εκεί η έκφραση είναι σωστή. **OPEN, εκτός αυτής της αλλαγής.**

### Αποδοχή

Ανάλυση πωλήσεων ενός καταστήματος για ημέρα με πωλήσεις 00:00–02:00: εμφανίζονται στη σωστή ημέρα, και η κατανομή ωρών ξεκινά στις 00 ώρα Ελλάδας. **NOT TESTED.**
