# Checkpoint — Super Admin: χρεώσιμα modules ανά κατάστημα (οθόνη) — 19/12/2026

Owner: Claude · Branch `feat/store-paid-modules-ui-20261219` · Σχετικό: `OPERATOR-ANOMALIES-01` (πώληση ανά κατάστημα)

## Αιτία

Ο ιδιοκτήτης ζήτησε τα νέα modules να χρεώνονται ανά κατάστημα. Το backend `PUT /api/platform/store-modules/companies/:companyId/stores/:storeId` (StorePaidModule: active, monthlyPrice, startsAt, endsAt, notes, Super Admin only) υπήρχε ήδη, αλλά δεν υπήρχε γενική οθόνη — μόνο ειδικές (Εγκαταστάσεις, Ράδιο, Πρόγραμμα AI).

## Αλλαγή (μόνο client, additive)

- Νέο `StorePaidModulesManager.jsx` + css: λίστα εμπορικά διαθέσιμων modules (`commercialReady`, όχι CORE/τεχνική ενεργοποίηση) με πηγή κατάστασης (ρύθμιση καταστήματος / από εταιρεία / ανενεργό), ενεργοποίηση, μηνιαία τιμή, έναρξη, λήξη, σημειώσεις, Αποθήκευση ανά module.
- Κουμπί «Χρεώσιμα modules» δίπλα στο «Έλεγχος δικαιωμάτων» στη λίστα καταστημάτων εταιρείας (Super Admin).
- Καμία αλλαγή server/schema/δεδομένων. Η ρύθμιση καταστήματος υπερισχύει της εταιρείας (υπάρχουσα λογική `effectiveModuleEnabled`).

## Τεκμήρια

`node --test server/test/store-paid-modules-ui.test.js` PASS · `npm run build` PASS.

## Κατάσταση

AWAITING CI · LIVE NOT TESTED. Αποδοχή: Super Admin ανοίγει ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ → «Χρεώσιμα modules» → αποθηκεύει τιμή για ένα module → η βάση `StorePaidModule` δείχνει την ίδια τιμή· καμία αλλαγή σε άλλο κατάστημα.
