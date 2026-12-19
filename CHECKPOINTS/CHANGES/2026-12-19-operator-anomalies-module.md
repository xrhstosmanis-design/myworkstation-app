# Checkpoint — Ασυνήθιστες Κινήσεις Χειριστών (module OPERATOR_ANOMALIES) — 19/12/2026

Owner: Claude · Branch `feat/operator-anomalies-module-20261219` · Tracker `OPERATOR-ANOMALIES-01`

## Αίτημα ιδιοκτήτη

19/12/2026: ειδοποίηση για ασυνήθιστες κινήσεις ανά χειριστή (ακυρώσεις, επιστροφές, μειώσεις τιμής) σε BackOffice και daily email, ως **ξεχωριστό χρεώσιμο module ανά κατάστημα**. Η ανάληψη δημοσιεύεται στο ίδιο PR με τον κώδικα επειδή ο ιδιοκτήτης ζήτησε άμεση συνέχεια. Μετά ακολουθεί «Κάρτες έναντι τράπεζας».

## Τι αλλάζει (βήμα 1 από 2: BackOffice)

- Νέο module καταλόγου `OPERATOR_ANOMALIES` (CONTROL, ownerOnly, commercialReady). Ενεργοποιείται ανά κατάστημα από το υπάρχον Super Admin `StorePaidModule` με μηνιαία τιμή/έναρξη/λήξη· ο κώδικας δεν ορίζει τιμή.
- `GET /api/commerce/operator-anomalies?storeId&from&to`, ξεχωριστό mount στο `server/src/index.js` πριν από το commerce-v1 (τα tests κάνουν eval το commerce-v1) (`requireStoreModule`, tenant/store isolation, απορρίπτει staff/STORE_OPERATOR tokens, έως 92 ημέρες, προεπιλογή 7 ημέρες Αθήνας). **Μόνο ανάγνωση** από `PosSaleActionAudit`.
- Υπολογισμός `server/src/lib/operator-anomalies.js`: ανά χειριστή, ανά 100 είδη (`CART_ITEM_ADD`): αφαιρέσεις+ακυρώσεις καλαθιού (μαζί, γιατί η ακύρωση όλου του καλαθιού αντί για αφαίρεση είδους είναι συνήθεια), μειώσεις τιμής POS, επιστροφές (`RETURN_ITEMS`/`RETURN`/`SCANNED_CASH_RETURN`). Ένδειξη όταν ≥5 κινήσεις, ≥30 είδη και ποσοστό ≥2× από τους υπόλοιπους χειριστές του ίδιου καταστήματος. Κείμενο: ένδειξη για έλεγχο, όχι απόδειξη.
- Νέα καρτέλα BackOffice «Ασυνήθιστες κινήσεις χειριστών» στο Commerce Hub. Χωρίς ενεργό module εμφανίζει μήνυμα ενεργοποίησης.

## Τεκμήρια

- Το SQL εκτελέστηκε read-only στην παραγωγή (Αχαρνών 309, 12–18/12/2026): 4 χειριστές, σωστά αθροίσματα. Η συνδυασμένη κατηγορία αφαιρέσεων/ακυρώσεων δεν σημαίνει χειριστές που απλώς ακυρώνουν καλάθι αντί να αφαιρούν είδος· σημειώθηκε μία ένδειξη μειώσεων τιμής.
- Τοπικά: `node --test server/test/operator-anomalies.test.js server/test/module-catalog.test.js` PASS (14/14)· `npm run build` PASS. Το πλήρες server suite απαιτεί `prisma generate` και τρέχει στο CI.

## Κατάσταση

CODE / AWAITING CI · LAB NOT TESTED · daily email NOT STARTED (βήμα 2, ξεχωριστό PR).

## Όρια ασφαλείας

Καμία εγγραφή, migration, fiscal/EFTPOS/Netlink, πληρωμή ή αλλαγή υπάρχουσας ροής POS. Καμία αυτόματη ενεργοποίηση module.

## Αποδοχή LAB

Super Admin ενεργοποιεί το module στο MYWORKSTATION LAB → ιδιοκτήτης και υπεύθυνος ανοίγουν την καρτέλα, βλέπουν μόνο το LAB, οι αριθμοί συμφωνούν με το Audit της περιόδου· κατάστημα χωρίς module δείχνει μήνυμα ενεργοποίησης· εργαζόμενος απορρίπτεται. Μετά: manual + απλό PDF.

## Απλό PDF

Προσχέδιο `docs/manual/operator-anomalies/MyWorkStation_Odigies_Asynithistes_Kiniseis_Xeiriston_2026-12-19.pdf` (διαθέσιμο μόνο όπου ενεργοποιηθεί το module).
