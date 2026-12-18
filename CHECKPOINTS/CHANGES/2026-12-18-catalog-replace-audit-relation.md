# 18/12/2026 — Εκκίνηση Render · πίνακας PlatformStoreCatalogReplaceAudit

Κλάδος `fix/catalog-replace-audit-relation-20261218`. Κατάσταση: **ΚΩΔΙΚΑΣ / ΑΝΑΜΟΝΗ CI**.

## Εύρημα

Η εγκατάσταση `dep-dcimh5om7kps73ctopj0` (f6d6ab65, PR #4775) έληξε `update_failed` στις 17:10 UTC. Το log εκκίνησης της νέας μονάδας έδειξε:

`Error: Unreviewed database relation: PlatformStoreCatalogReplaceAudit`

Ο πίνακας δημιουργείται κατά τη χρήση από την αντικατάσταση καταλόγου #4774 (`server/src/services/store-catalog-replace.js`). Ο έλεγχος σχέσεων του `store-lifecycle-executor.js` δεν τον γνωρίζει. Έτσι μπλοκάρεται κάθε νέα εκκίνηση της εφαρμογής: νέα εγκατάσταση ή επανεκκίνηση της τρέχουσας μονάδας. Η τρέχουσα μονάδα 354c169 ξεκίνησε πριν δημιουργηθεί ο πίνακας και συνεχίζει να λειτουργεί.

Είναι το ίδιο μοτίβο με το #4761 για το `PlatformStoreCatalogTransferAudit`.

## Διόρθωση

- Ο `PlatformStoreCatalogReplaceAudit` προστέθηκε στο σύνολο `INTERNAL` του `store-lifecycle-executor.js`.
- Ενημερώθηκε το SHA-256 του αρχείου στο `ops/backup/lifecycle/backoffice-company-compatibility.proposed.json`, όπως στο 522fcec.

Καμία αλλαγή σε δεδομένα, schema ή συμπεριφορά της αντικατάστασης καταλόγου.

## Έλεγχοι

Τοπικά, οι δοκιμές lifecycle/compatibility δίνουν τα ίδια αποτελέσματα με και χωρίς την αλλαγή (64 PASS / 6 FAIL λόγω τοπικής έλλειψης `@prisma/client`). Πλήρες CI εκκρεμεί. Μετά την εγκατάσταση θα επιβεβαιωθεί ότι το health αναφέρει τη νέα revision.
