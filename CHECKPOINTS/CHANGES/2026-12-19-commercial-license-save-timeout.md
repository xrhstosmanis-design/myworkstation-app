# Checkpoint — Αποθήκευση συνδρομής: όριο χρόνου συναλλαγής — 19/12/2026

Owner: Claude · Branch `fix/subscription-save-tx-timeout-20261219` · Σχετικό: `OPERATOR-ANOMALIES-01`

## Παρατήρηση (LIVE FAIL)

19/12/2026 ~13:06 UTC, Super Admin → Συνδρομές & Modules → MYWORKSTATION LAB → ενεργοποίηση «Ασυνήθιστες Κινήσεις Χειριστών» → «Αποθήκευση συνδρομής»: «Παρουσιάστηκε εσωτερικό σφάλμα». Render log: `Transaction already closed ... timeout 5000 ms, however 5124 ms passed`. Η συναλλαγή ακυρώθηκε ολόκληρη: το `CompanyModule` της LAB δεν άλλαξε (επαληθεύτηκε read-only).

## Αιτία

`PUT /api/platform/companies/:companyId/license` κάνει μέσα σε μία συναλλαγή ένα `companyModule.upsert` και ένα `ModuleCommercialTerms` upsert για κάθε module του καταλόγου (~47 → ~94 διαδοχικά ερωτήματα). Η προσθήκη του `OPERATOR_ANOMALIES` στον κατάλογο (PR #4789) την έσπρωξε πάνω από το προεπιλεγμένο όριο 5 s του Prisma. Πιθανό να επηρεάζει την αποθήκευση συνδρομής **όλων** των εταιρειών.

## Αλλαγή

Μόνο `{maxWait:10000,timeout:30000}` στη συγκεκριμένη `$transaction`. Ίδια λογική, ίδια ατομικότητα, καμία αλλαγή σε δεδομένα/schema. Test: `server/test/commercial-license-save-transaction-timeout.test.js`.

## Κατάσταση

LIVE PASS 19/12/2026: deploy `6a67489` · η ίδια αποθήκευση LAB πέρασε με μία προσπάθεια, `CompanyModule` OPERATOR_ANOMALIES active=true 14:23:35 UTC, LAB 24→25 modules.
