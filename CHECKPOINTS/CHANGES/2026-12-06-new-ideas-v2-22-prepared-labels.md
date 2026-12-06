# Νέες ιδέες ν2 — Μέρος 22 — barcode αποθηκεύτηκε / νέα είδη ετικετών

Νεότερη συνέχεια: [Μέρος24](2026-12-06-new-ideas-v2-24-label-installation.md).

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

## Δημοσίευση ανάληψης και περιορισμένη υλοποίηση

Το PR4538/head08f05d5fad78c342d3c53b308d33e02fa14e0b43 είχε docs CI12005/run47649865536 με3SUCCESS/2documentationSKIP και συγχωνεύτηκε στο8481152bd6b0a234e8bc2b9bd7f2a90053715f0a πριν source edits. Η υλοποίηση συνεχίζεται στο fix/prepared-new-invoice-labels-20261206 με βάση αυτό το main. Ο κοινός helper διαβάζει και το παλιό audit και το πραγματικό nested result του prepared NEW, με ίδιο company/store/order και μη κενό string productId. Ο guard επανακαταχώρισης και η υπόλοιπη λογική παραλαβής/τιμών μένουν ίδια.

Η native δοκιμή καλεί πραγματικό preview/confirm NEW και supplier learning σε απομονωμένο fixture, ελέγχει ήδη υπάρχον StoreProductstock0 και έπειτα παραγωγικό classification/capture/read. Χωριστή μήτρα13audit ελέγχει legacy και prepared, EXISTING, ξένη εταιρεία/κατάστημα/παραγγελία, malformed IDs και reopen generation. Η χειροκίνητη επανεξέταση του συντονιστή επιβεβαίωσε την κλήση από τον πραγματικό posting guard και το selected o.* που παρέχει το companyId. Αποτελέσματα τοπικών ελέγχων και fullCI συμπληρώνονται πριν από merge. Κατάσταση AWAITING TESTS/DEPLOY/LAB, όχι διόρθωση επιβεβαιωμένη στον χρήστη.

Μετά το barcode confirm, επιπλέον ανεξάρτητο BOrefresh14:32–14:33 επιβεβαίωσε MAINcash/total6,90€/count3/κινήσεις3/τελευταία05Dec23:03 και όλα τα άλλα ποσά0. Έγινε read-only ακριβής αναζήτηση του πιθανού δεύτερου fixture LAB-V2-BC-20261206-02 και βρέθηκαν0 εγγραφές. Δεύτερο upload ή αντιστοίχιση δεν εκτελέστηκε.

## Τοπική πραγματική επαλήθευση — πριν source PR

Node20.20.2 και απομονωμένη embedded PostgreSQL17.12 μέσω TCP127.0.0.1: **31 PASS / 0 FAIL / 0 SKIP**, περίπου3,4s. Suites: server/test/invoice-shelf-labels.test.js, server/test/invoice-product-preparation.test.js, server/test/purchase-order-reopen.test.js. Προστέθηκε και πραγματικό production posting-handler test: FINAL χωρίς capture, INVOICED με NEW capture έναντι EXISTING χωρίς πρόταση όταν η λιανική μένει2€. Δεν προσομοιώνεται η κλήση του νέου helper με source regex.

Οι πρώτες προσπάθειες προσωρινής υποδομής/fixture δεν μετριούνται ως PASS: περιορισμός Unix socket αντιμετωπίστηκε με τοπικό TCP, και συμπληρώθηκε το router.delete του test harness. Το τελικό ενιαίο run εκτελέστηκε ξανά πραγματικά και πέρασε. Προσωρινό log /tmp/mws-labels-native.log,11699bytes,SHA2565750b6c4031e8801c3503f21ea11266a2861201fee9f1e83f5f57c1ff953c6f8. Η απομονωμένη βάση σταμάτησε μετά τους ελέγχους. Δεν χρησιμοποιήθηκε παραγωγική βάση ή migration. git diff --check PASS.

Ανεξάρτητο root review: μικρή αλλαγή ταξινόμησης μόνο, caller selected order έχει companyId, ίδιες συναλλαγές/stock posting/τιμές/permissions και παλιό audit διατηρούνται. Απαιτούνται ακόμη full PR/main CI, guarded εγκατάσταση και hosted LAB.
