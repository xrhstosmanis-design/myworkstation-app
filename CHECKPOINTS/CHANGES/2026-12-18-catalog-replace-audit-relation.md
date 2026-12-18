## 18/12/2026 — Αποτυχία εγκατάστασης από νέο πίνακα audit · διόρθωση · AWAITING CI

Render deploy `dep-dcimh5om7kps73ctopj0` (commit `f6d6ab6`, PR #4775) έληξε `update_failed` στις 17:10 UTC με `Error: Unreviewed database relation: PlatformStoreCatalogReplaceAudit` κατά τον έλεγχο σχέσεων του `store-lifecycle-executor.js`. Η εφαρμογή συνέχισε να τρέχει με το live revision `354c169`, οπότε δεν υπήρξε διακοπή. Τα νέα deploys, ανάμεσά τους και το `278af91` (#4776), μπλοκάρονται μέχρι τη διόρθωση.

Αιτία: ο πίνακας `PlatformStoreCatalogReplaceAudit` δημιουργήθηκε από την πρώτη προεπισκόπηση της «Αντικατάστασης καταλόγου» (#4774). Δεν είχε προστεθεί στις εσωτερικές σχέσεις audit, όπως ο αντίστοιχος `PlatformStoreCatalogTransferAudit`.

Πρώτη προσπάθεια (προσθήκη στο `INTERNAL` set του `store-lifecycle-executor.js`): CI FAIL, 11 tests. Το αρχείο είναι hash-bound στα reviewed company backup profiles (`Source hash changed`). Η προσπάθεια αναιρέθηκε και το αρχείο έμεινε byte-για-byte ίδιο με το main.

Διόρθωση χωρίς αλλαγή σε reviewed/hash-bound αρχεία:
- Νέο βήμα εκκίνησης `server/scripts/drop-empty-catalog-replace-audit.js`, πριν από το `ensure-pos-cash-paper-schema.js`. Κάνει DROP τον `PlatformStoreCatalogReplaceAudit` **μόνο αν είναι κενός**. Read-only SQL 18/12: 0 γραμμές, αφού δεν έχει γίνει κανένα commit αντικατάστασης. Αν ο πίνακας δεν είναι κενός, δεν τον αγγίζει.
- Η αντικατάσταση καταλόγου γράφει πλέον το audit, με το πλήρες snapshot των ειδών που διαγράφονται, στον ήδη εσωτερικό πίνακα `PlatformStoreCatalogTransferAudit` (`productIdsJson.kind="CATALOG_REPLACE"`). Δεν δημιουργείται καμία νέα σχέση.
- Τοπική PostgreSQL 16: 3/3 PASS.
