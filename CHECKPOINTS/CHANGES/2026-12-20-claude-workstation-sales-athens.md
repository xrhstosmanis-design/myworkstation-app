## 20/12/2026 — CLAUDE-MWS-01 · mws_sales_report σε ώρα Ελλάδας + απόφαση τράπεζας · CODE / AWAITING CI

Owner: σελίδα Claude. Branch `fix/claude-workstation-sales-athens-20261220`.

### Δοκιμές στην παραγωγή 20/12/2026 (~10:05, connector Super Admin, live `5e4f18e`)

- `mws_sales_report` Αχαρνών 18/12 με `compareTo=same_weekday_last_week` → **FAIL** 400 από τη native διαδρομή: «Η σύγκριση απαιτεί συγκεκριμένο κατάστημα και Ώρα Ελλάδας». Αιτία: δεν στέλναμε `timeZone=Europe/Athens`. Χωρίς αυτό η native `sales-analysis` μετρά και τις μέρες σε UTC (`dayStart/dayEndExclusive`) ακόμη και χωρίς σύγκριση.
- `mws_expenses` Διαδόχου 18–19/12 → PASS όπως σχεδιάστηκε: 5 έξοδα της 19/12 = 547,15 € με `coverage.complete=false` και `coveredFrom=2026-12-19`, γιατί η native λίστα 500 κινήσεων είχε μόνο τη 19/12. Δεν δόθηκε λάθος σύνολο για τη 18/12.
- `mws_mydata_status` all → PASS: 12 καταστήματα, 10 ρυθμισμένα/ενεργά (9 PRODUCTION, 1 SANDBOX), 2 χωρίς ρύθμιση.

### Διόρθωση

Το `mws_sales_report` στέλνει πάντα `timeZone=Europe/Athens` (ελληνικές ημερολογιακές μέρες) και `includeHourly=1` (ωριαία κίνηση ανά κατάστημα). Με σύγκριση, απορρίπτει νωρίς και με καθαρό μήνυμα περιόδους που περιλαμβάνουν τη σημερινή μέρα, γιατί η native σύγκριση δέχεται μόνο ολοκληρωμένες μέρες.

### Απόφαση ιδιοκτήτη (20/12/2026 10:02)

Τράπεζα (εργαλείο 16 της προδιαγραφής): **«Να μείνει εκτός»**. Δεν θα δημιουργηθεί εργαλείο πάνω στη native `bank-ledger`, γιατί αυτή γράφει όταν ανοίγει (`syncVirtualBankInflows`).
