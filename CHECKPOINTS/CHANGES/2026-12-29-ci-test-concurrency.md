# 29/12/2026 — CI: λιγότερα tests ταυτόχρονα, όριο 60 λεπτά

**Γιατί:** στο PR #5135 ο runner του GitHub (ubuntu-24.04) σταμάτησε 7 φορές ("The runner has received a shutdown signal") ή ξεπέρασε το όριο των 40 λεπτών, πάντα στο βήμα «Run security and licensing tests», την ώρα που έτρεχε το `backoffice-company-installation-postgres` (backup/restore). Το συμπέρασμα ότι ξέμεινε από πόρους είναι πιθανό, δεν έχει επιβεβαιωθεί.

**Αλλαγή (μόνο `.github/workflows/ci.yml`, job build-and-test):**
- `npm test -w server -- --test-concurrency=2`: τρέχουν 2 αρχεία tests μαζί αντί για τον προεπιλεγμένο αριθμό (CPU − 1).
- `timeout-minutes` από 40 σε 60, επειδή το βήμα θα πάρει περισσότερο χρόνο.

Δεν αλλάζει κώδικας εφαρμογής. LAB: δεν χρειάζεται. Για να θεωρηθεί πετυχημένο πρέπει να περάσει το CI αυτού του PR και μετά του #5135.
