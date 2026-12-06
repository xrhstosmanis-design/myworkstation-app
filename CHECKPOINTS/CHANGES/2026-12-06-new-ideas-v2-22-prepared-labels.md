# Νέες ιδέες ν2 — Μέρος 22 — barcode αποθηκεύτηκε / νέα είδη ετικετών

Συνέχεια [Μέρους 21](2026-12-06-new-ideas-v2-21-barcode-save.md). Owner /root με labels_barcode, ίδια scopes 4/5 της αρχικής ανάθεσης. Branch docs/new-ideas-v2-22-prepared-label-claim-20261206. Καμία αλλαγή άλλων αναθέσεων.

## Πραγματικό περιορισμένο αποτέλεσμα barcode — 06/12/2026 περίπου 14:29–14:31 Europe/Athens

Το baseline πριν από το confirm δημοσιεύτηκε στο PR4536 / head97d806c6a77839bf10588f052eb764880510f60e. Docs CI12003 / run47649411204: τρία SUCCESS και δύο documentation SKIP. Merge84320ff58680680113015b21d025010cd5a16c54 πριν από την πράξη. Runtime health70ca0821085eb166210096e34751f96191017367 από τον προηγούμενο έλεγχο, χωρίς νέα εγκατάσταση από αυτή τη σελίδα.

Ίδιο LAB POS2 / tab57 / store cmtpopbgo000trhb5ng9ytiru / LAB-V2-BC-20261206-01. Ένα checkbox review και ένα confirm. Αρχικά εμφανίστηκε «Αποθήκευση καρτέλας και αντιστοίχισης…», δεν επαναλήφθηκε. Μετά ορατό «Αποθηκεύτηκε η αντιστοίχιση. Δεν άλλαξαν οι αξίες τιμολογίου ή το απόθεμα» και καμία αποθηκευμένη γραμμή χωρίς αντιστοίχιση.

Έκλεισε ο βοηθός και έγινε πραγματική νέα φόρτωση της ίδιας παραγγελίας. Η γραμμή εμφανίζεται αντιστοιχισμένη, εσωτερικός SKU100028984, barcode9906120600025, retail2€, stock0. Ίδια φυσική γραμμή και vendor code, qty1/factor1/unitcost1/net1/VAT13/gross1,13. Η παραγγελία παραμένει NEW. Ανεξάρτητο BO58 → Τιμές ανά κατάστημα → αναζήτηση του barcode: ένα προϊόν και καμία ένδειξη προβλήματος. Η κεντρική καρτέλα δείχνει ίδιο όνομα/SKU, ένα barcode με multiplier1, κόστος1€/λιανική2€/VAT13 επιβεβαιωμένο, παρακολούθηση αποθήκης και ενεργοποίηση μόνο του σωστού LAB. Δεν πατήθηκε αποθήκευση στην ανεξάρτητη καρτέλα.

Scoped LAB UI PASS: διόρθωση κενού barcode, ρητό NEW, μία αποθήκευση, επίμονη επανάγνωση της αντιστοίχισης και ένα αποτέλεσμα εταιρικού καταλόγου. Δεν αποτελεί raw DB duplicate count, νέο πλήρες stock/financial PASS, existing-match PASS, θετική ετικέτα ή φυσική εκτύπωση. Τα μετρημένα οικονομικά του CREDIT intake βρίσκονται στο Μέρος21. Καμία τελική παραλαβή/τιμολόγηση.

## Προέλεγχος πριν από την καταχώριση αποθέματος — πραγματικό εύρημα κώδικα

Ο helper εντόπισε αιτιώδες κενό πριν από τελική επιχειρησιακή πράξη: η προετοιμασία NEW γράφει INVOICE_PRODUCT_PREPARED με modeNEW/result.productId και δημιουργεί StoreProduct stock0. Το purchase-order-posting-guard.js:393–419 αναγνωρίζει για newAtStore μόνο INVOICE_LINE_PRODUCT_CREATED. Έτσι ένα νέο είδος δημιουργημένο από τον βοηθό, με αμετάβλητη λιανική, θα έμπαινε στο ALL αλλά όχι στο NEW. Πρόκειται για source finding, όχι εκτελεσμένο LAB FAIL ή PASS ετικετών. Δεν οριστικοποιούμε το δείγμα για να αναπαράγουμε περιττή κίνηση.

## Ανάθεση περιορισμένης διόρθωσης πριν τον κώδικα

Μετά πράσινο CI και merge αυτού του checkpoint: helper labels_barcode στα server/src/services/invoice-shelf-labels.js, server/src/routes/purchase-order-posting-guard.js και server/test/invoice-shelf-labels.test.js. Αναγνώριση και των δύο audit τύπων, με αυστηρό ίδιο company/store/order και μόνο modeNEW για το νέο audit. Τα EXISTING, malformed ή άλλα order/company/store δεν θεωρούνται νέα. Διατηρούνται παλιές καταγραφές και κανόνας reopen, ίδιο immutable capture, stock once, όλες οι αξίες και ο after-finalization περιορισμός ετικετών. Καμία migration, backfill, αλλαγή δικαιωμάτων ή provider/fiscal μεταβολή.

Νέος ουσιαστικός native έλεγχος: πραγματικό confirmInvoiceProduct NEW → stock0/audit → παραγωγικός helper → capture/read ALL1/NEW1/CHANGED0. Αρνητικές περιπτώσεις και επανατιμολόγηση. Πλήρες CI, guarded εγκατάσταση και ακριβής revision πριν από hosted acceptance. Πριν από την επόμενη LAB παραλαβή χρειάζεται φρέσκο πριν/μετά του SKU100028984 και του control. Η τελική καταχώριση, explicit existing, νέες/αλλαγές λιανικής και Zebra μένουν OPEN.
