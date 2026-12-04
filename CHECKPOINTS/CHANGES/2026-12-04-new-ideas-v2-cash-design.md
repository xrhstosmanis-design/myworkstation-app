# Νέες ιδέες ν2 — μεταφορά μετρητών ενεργών βαρδιών

## Native complete-payments harness — CI 11884 follow-up

Το `my-payments-complete-native.test.js` εκτελεί το πλήρες πραγματικό `store-transactions` route source αφαιρώντας imports. Προστέθηκαν αποκλειστικά οι πραγματικές `readShiftCashTransfers` / `isShiftCashTransfer` στο evaluator dependency injection. Η production υπηρεσία και η πραγματική SQL εκτελούνται στην απομονωμένη βάση· δεν προστέθηκε no-op υποκατάστατο.

Διατηρούνται ακριβώς οι **129** ledger εγγραφές του fixture, το πλήρες σύνολο παλιών πληρωμών **480 €**, το παλιό `recent` όριο **80**, οι έλεγχοι άλλου actor/company/store/terminal/closed/external και before-query authorization. Προστέθηκε επιβεβαίωση ότι παλιές πωλήσεις/πληρωμές δεν εμφανίζονται ως paired transfers και ότι κλειστή βάρδια επιστρέφει κενή προβολή. Δεν άλλαξε production source.

Node20 + isolated PG wrapper `cashcifix`: **20 PASS / 0 FAIL / 0 SKIP**, στις 8 σουίτες my-payments-complete-native, backoffice-staff-sales, shift-cash-transfer, shift-cash-transfer-ui, operator-cash-transfer, operator-cash-transfer-ui, backoffice-api-transfer-auth, store-shift-transactions-session-isolation-v1. Το αναμενόμενο 403 του αρνητικού foreign-store test εμφανίζεται ως διαγνωστικό log και το test περνά.

## CI fixture adaptation — delegated sales overview

Το αρχικό CI 11883 κατέγραψε `readShiftCashTransfers is not defined` σε τρεις δοκιμές `backoffice-staff-sales.test.js`: ο evaluator απομονώνει το πραγματικό route body και αφαιρεί imports, άρα έλειπαν οι νέες dependency injections. Η παραγωγική διαδρομή εισάγει σωστά τις υπηρεσίες και δεν άλλαξε. Το fixture εισάγει πλέον τις πραγματικές `readShiftCashTransfers` / `isShiftCashTransfer`, ελέγχει τα ακριβή company/store/activeSession SQL bindings και επιστρέφει συγκεκριμένη παραλαβή άλλου actor. Προστέθηκαν assertions ότι η delegated ανάγνωση δείχνει τη σωστή παραλαβή. Όλοι οι προϋπάρχοντες έλεγχοι read-only, pickers, owner reconciliation και late revocation παραμένουν.

Node20 + isolated PG wrapper `cashcifix`, 9 suites (backoffice-staff-sales, shift-cash-transfer, shift-cash-transfer-ui, operator-cash-transfer, operator-cash-transfer-ui, backoffice-api-transfer-auth, store-shift-transactions-session-isolation-v1, operator-shift-mounted-revocation, operator-active-shift-payment-access): **21 PASS / 0 FAIL / 0 SKIP**. Αυτό είναι προσαρμογή test harness, όχι source workaround ή LAB PASS.

## Integration review — διαχωρισμός owner reports

Νεότερος έλεγχος βρήκε ότι οι 3 owner-transfer domains του `assistant-business-reports.js` διάβαζαν μόνο τους τύπους `TRANSFER_OUT`/`TRANSFER_AMOUNT` και επομένως θα απέδιδαν μεταφορά μεταξύ βαρδιών στον ιδιοκτήτη. Η SQL αποκλείει πλέον τα νέα `shift-cash-transfer-%` IDs **πριν το ORDER/LIMIT 501**, μόνο για `TRANSFERS_TO_OWNER`, `TRANSFERS_FROM_OWNER`, `TRANSFERS`. Τα PAYMENTS/SUPPLIER_PAYMENTS/EXPENSES και η υπόλοιπη AI συμπεριφορά διατηρούνται.

Native regression στο `server/test/assistant-business-postgres.test.js`: 520 νεότερα paired OUT και 520 IN, παλιές owner OUT/IN, owner reports επιστρέφουν τις παλιές πραγματικές owner κινήσεις με 20,10 € ανά κατεύθυνση, χωρίς source-limit false result· οι πραγματικές πληρωμές μένουν 40,20 €. Snapshot πριν/μετά επιβεβαιώνει read-only συμπεριφορά. Node20 + isolated PG wrapper `cash`: **23 PASS / 0 FAIL / 0 SKIP** στις assistant-business-postgres/reports/period, assistant-transfer-numeric-filters και shift-cash-transfer σουίτες.

Έλεγχος των υπόλοιπων type consumers: cash-control, store-transactions totals, old/new cash-transfer available balance, owner-cash-withdrawal available balance, owner-shifts force-close arithmetic και cash-automatic-audit είναι γενικοί υπολογισμοί βάρδιας και πρέπει να περιλαμβάνουν paired κινήσεις. Το cash-reconciliation `REFILL` είναι γενική ενίσχυση μετρητών χωρίς ισχυρισμό προέλευσης από ιδιοκτήτη. Οι owner-shifts report/UI έχουν γενικό τίτλο μεταφοράς, όχι owner-only report. Τα stock movement `TRANSFER_OUT` αφορούν άλλο πίνακα και δεν επηρεάζονται.

Διορθώθηκαν επίσης δύο συγκεκριμένες ετικέτες παρουσίασης: StoreTransactionsPanel και kiosk-reports-audit διακρίνουν πλέον τα νέα paired IDs ως «Μετρητά προς άλλη βάρδια» / «Παραλαβή μετρητών από άλλη βάρδια». Κοινός read-only helper `shiftCashTransferLabel(id,type)` στο `shared/audit-readable.mjs` χρησιμοποιείται σε backend filtering/labels, readable audit, audit UI/CSV και ledger UI. Ο αρχικός ledger type/ID/amount και όλες οι παλιές owner ετικέτες διατηρούνται. Το νέο StoreShiftTransactionsModal ήδη διέκρινε άλλη βάρδια.

Τελικό integration suite: **40 PASS / 0 FAIL / 0 SKIP**, Node20 + isolated PG wrapper `cash`, στις 8 σουίτες assistant-business-postgres/reports/period, assistant-transfer-numeric-filters, shift-cash-transfer, shift-cash-transfer-ui, audit-readable-day-ui και kiosk-reports-audit-v2. Πραγματικό mounted audit installer αποδίδει και εξάγει CSV με paired OUT/IN διακριτές ετικέτες μαζί με παλιά owner OUT· pure έλεγχος του πραγματικού compiled ledger label και readable audit διατηρεί raw στοιχεία και παλιά owner labels. Καμία αλλαγή σε cash arithmetic, reconciliation semantics ή γενική AI δρομολόγηση.

## Νεότερη καταγραφή — υλοποίηση / AWAITING LAB

Η ανάθεση δημοσιεύτηκε με #4492, πράσινο CI 11881, main `90b466ce7`. Η παρακάτω αρχική read-only καταγραφή διατηρείται ως ιστορικό. Με την εντολή συνέχισης του `/root` υλοποιήθηκε το cash scope στον κοινό κλάδο `feat/new-ideas-v2-implementation-20261204`, χωρίς ξεχωριστό commit ή παραγωγική πράξη από τον υποβοηθό.

**Υλοποίηση:** νέο `POST /api/transactions/stores/:storeId/shift-cash-transfer` και υπηρεσία `server/src/lib/shift-cash-transfer.js`. Ατομικό ζεύγος `TRANSFER_OUT`/`TRANSFER_AMOUNT` σε μία DB συναλλαγή, deterministic request identity, ακριβής replay, έλεγχος υπολοίπου, κοινή εταιρεία/κατάστημα, ενεργές διαφορετικές βάρδιες και source δεμένη στο τρέχον terminal. Κλείδωμα και των δύο βαρδιών σε σταθερή σειρά. Δεν αλλάζει αρχικό ταμείο, πώληση, έξοδο ή απόθεμα. Το πραγματικό υπάρχον `TRANSFER_AMOUNT` δικαίωμα επανελέγχεται στο auth· η παλιά απαγόρευση operator→owner `IN` παραμένει.

**Προβολή:** ο χειριστής επιλέγει Ιδιοκτήτη ή άλλη ενεργή βάρδια από τη φόρμα «Μεταφορά μετρητών». Η φόρμα και το timeline δείχνουν χωριστές παραλαβές/παραδόσεις με counterpart ταμείο/βάρδια, ποσό, χειριστή και χρόνο. Η minimal context προβολή επιτρέπει στον transfer-only χειριστή να δει τις μεταφορές της δικής του ενεργής βάρδιας χωρίς πρόσβαση στο γενικό ledger. Οι νέες παραλαβές άλλου χειριστή περιλαμβάνονται στην πλήρη active-session προβολή, όχι μόνο στις τελευταίες 80 κινήσεις. Μετά το πρώτο POST κλειδώνουν τα στοιχεία και η επανάληψη χρησιμοποιεί immutable ίδιο path/body/key, ώστε αβέβαιη απόκριση και αλλαγή προορισμού να μη δημιουργούν δεύτερη μεταφορά. Αλλαγή καταστήματος κρύβει το προηγούμενο context.

**Αντιλογισμός:** η γενική μεμονωμένη ακύρωση αποκλείεται για τις paired εγγραφές, ώστε να μη μείνει μόνο η μία πλευρά. Η εφαρμογή εξηγεί ότι πραγματική επιστροφή γίνεται με νέα αντίστροφη μεταφορά ανάμεσα σε ενεργές βάρδιες. Η παλιά owner-transfer συμπεριφορά διατηρείται.

**Έλεγχοι:** Node **20.20.2**, synthetic PostgreSQL cluster `cash` του wrapper `/tmp/mws-v2-test-pg/run-tests.mjs`: **15 PASS / 0 FAIL / 0 SKIP**, στις 8 σουίτες `shift-cash-transfer`, `shift-cash-transfer-ui`, `operator-cash-transfer`, `operator-cash-transfer-ui`, `backoffice-api-transfer-auth`, `store-shift-transactions-session-isolation-v1`, `operator-shift-mounted-revocation`, `operator-active-shift-payment-access`. Έγιναν πραγματικά isolated-PG tests για ζεύγη, διατήρηση συνολικών μετρητών, δύο παραλαβές από διαφορετικές βάρδιες, πραγματικό έξοδο χωριστά και αναμενόμενο υπόλοιπο, counterpart projection, tenant/store/terminal/closed isolation, concurrent overdraft, αντίστροφες μεταφορές χωρίς deadlock και exact replay μετά κλείσιμο. Mounted tests καλύπτουν επιλογή, παραλαβή άλλου actor, διπλό click, immutable retry, κλείδωμα στοιχείων, ανάκληση δικαιωμάτων και απόκρυψη παλιού store context. Δύο selectors παλιού regression test ενημερώθηκαν για το νέο γενικό menu label «Μεταφορά μετρητών», με όλους τους υπάρχοντες ελέγχους ανάκλησης διατηρημένους.

Η πρώτη απόπειρα σύνδεσης σε DB από προηγούμενο exec απέτυχε λόγω χωριστού loopback namespace· διορθώθηκε με wrapper που ξεκινά DB και tests στην ίδια εκτέλεση. Μεταγενέστερο τοπικό typo στο fixture SQL διορθώθηκε πριν το τελικό 15/15. Τα παραπάνω δεν αποτελούν CI ή LAB PASS.

**Απομένουν:** ενιαίο frontend build/full CI, code review, εγκατάσταση και έλεγχος ακριβούς revision από `/root`, ομαδοποιημένη LAB συνεδρία με baseline/after και πραγματική ορατότητα και στα δύο POS. PDF χειριστών μετά επιβεβαιωμένη κεντρική ενεργοποίηση. Δεν καταχωρίστηκε ποσό σε LAB ή πραγματικό κατάστημα και δεν άλλαξαν δικαιώματα.


## Κατάσταση

Read-only design / baseline, 04/12/2026. Συντονισμός `/root`, υποεργασία `cash_transfer`. Δεν έγινε αλλαγή κώδικα, χρηματική καταχώριση, αλλαγή δικαιωμάτων ή LAB πράξη. Η δημοσίευση της κεντρικής ανάθεσης εκκρεμεί· δεν ξεκινά υλοποίηση πριν ολοκληρωθεί. Η νέα ροή είναι **NOT IMPLEMENTED / NOT TESTED LAB**.

## Συμφωνημένο αντικείμενο

Μεταφορά μετρητών ανάμεσα σε δύο διαφορετικές ενεργές βάρδιες του ίδιου καταστήματος, διαθέσιμη βάσει των πραγματικών δικαιωμάτων χειριστή/καταστήματος. Η παράδοση καταγράφεται ως έξοδος μετρητών από τη μία βάρδια και παραλαβή στην άλλη, ποτέ ως επιχειρηματικό έξοδο ή πώληση. Πολλές αποστολές προς μία βάρδια παραμένουν χωριστές παραλαβές. Οι πραγματικές πληρωμές παραμένουν χωριστά από τις μεταφορές και το υπόλοιπο.

## Υφιστάμενη συμπεριφορά που προστατεύεται

- `server/src/lib/store-cash-transfer.js`: μία κίνηση `TRANSFER_OUT` για Ταμείο → Ιδιοκτήτης ή `TRANSFER_AMOUNT` για Ιδιοκτήτης → Ταμείο. Επαναλήψιμη υποβολή με ίδιο κλειδί, έλεγχος διαθέσιμων μετρητών, ενεργής βάρδιας και εταιρείας/καταστήματος/τερματικού.
- `server/src/middleware/auth.js`: ο χειριστής απαιτεί φρέσκο `TRANSFER_AMOUNT` και δεν δικαιούται εισφορά ιδιοκτήτη `IN`. Η νέα επέκταση δεν αλλάζει την παλιά σημασία ή τα παλιά δικαιώματα.
- `server/src/routes/store-transactions.js`: `transferIn` και `transferOut` διαχωρίζονται από `expensesTotal`. Το `current-shift-cash.js` αφαιρεί χωριστά μεταφορές και πραγματικές πληρωμές.
- Η παλιά επιβεβαίωση `CHECKPOINTS/CHANGES/2026-10-10-operator-cash-transfer-source.md` καλύπτει είσοδο/form/Cancel, όχι πλήρη οικονομική αποδοχή. Δεν αναβαθμίζεται σε νέο PASS.

## Προτεινόμενη οριοθετημένη υλοποίηση

1. Νέα υπηρεσία `server/src/lib/shift-cash-transfer.js` και ξεχωριστό POST endpoint, διατηρώντας την παλιά owner-transfer ροή.
2. Μία συναλλαγή βάσης, δύο συνδεδεμένες ledger γραμμές: source `TRANSFER_OUT`, destination `TRANSFER_AMOUNT`, κοινό αναγνωρίσιμο deterministic request identity. Ίδια εταιρεία/κατάστημα, διαφορετικές ενεργές βάρδιες, source δεμένη στο τρέχον terminal, έλεγχος επαρκούς υπολοίπου. Locks των δύο βαρδιών σε σταθερή σειρά για αποφυγή αδιεξόδου.
3. Ακριβής επανάληψη αιτήματος επιστρέφει το ίδιο ζεύγος, ακόμη και μετά το κλείσιμο των βαρδιών. Ίδιο κλειδί με διαφορετικό ποσό/αιτιολογία/προορισμό απορρίπτεται. Καμία μερική εγγραφή σε αποτυχία.
4. Minimal context προορισμών μόνο του ίδιου καταστήματος. Επιλογή «άλλη ενεργή βάρδια» στη φόρμα, χωρίς διεύρυνση πρόσβασης σε λοιπά οικονομικά στοιχεία.
5. Πλήρης προβολή των συγκεκριμένων paired transfers της τρέχουσας βάρδιας, ώστε και ο παραλήπτης να βλέπει παραλαβές άλλου χειριστή. Η παλιά recent λίστα έχει όριο 80 και own-actor φίλτρο· δεν αρκεί από μόνη της. Καμία γενική παράκαμψη ιδιωτικότητας άλλων συναλλαγών.
6. Το γενικό reverse endpoint σήμερα ακυρώνει μία μόνο γραμμή. Η νέα επέκταση πρέπει να αποτρέπει μονομερή ακύρωση paired transfer, με σαφές μήνυμα, ή να υλοποιεί πλήρη ατομικό αντιλογισμό με τους ίδιους ελέγχους. Δεν επιτρέπεται ζεύγος με μία ενεργή και μία ακυρωμένη πλευρά.

## Baseline έλεγχοι

Τοπική εντολή:

```text
node --test server/test/operator-cash-transfer.test.js server/test/operator-cash-transfer-ui.test.js server/test/backoffice-api-transfer-auth.test.js server/test/store-shift-transactions-session-isolation-v1.test.js
```

Αποτέλεσμα: **8 PASS, 0 FAIL, 1 SKIP**, στο `9bd02f0db81769479a3f27b1d92ee43bb289841f` με το προεπιλεγμένο **Node v24.22.3**. Απαιτείται επανάληψη με Node 20 σύμφωνα με το repository. Το SKIP αφορά πραγματικό PostgreSQL test επειδή δεν υπήρχε εγκεκριμένη απομονωμένη test βάση. Καλύφθηκαν παλιά OUT/IN δικαιώματα, φρέσκο middleware, minimal context, mounted validation/διπλό click/retry key, επιλεγμένο terminal BackOffice και exact active-shift isolation. Αυτά είναι baseline αυτοματοποιημένων ελέγχων, όχι LAB PASS ούτε έλεγχοι νέας υλοποίησης.

## Αποδοχή νέας υλοποίησης

- Native isolated PostgreSQL: ατομικό ζεύγος, exact replay, αλλαγή προορισμού με ίδιο κλειδί, κλειστός/ξένος προορισμός, ανεπαρκές υπόλοιπο, ταυτόχρονες αποστολές χωρίς υπερανάληψη, αντίστροφες μεταφορές χωρίς deadlock και ακεραιότητα αντιλογισμού.
- HTTP/auth: ανάκληση δικαιώματος, εταιρεία/κατάστημα/terminal, source και destination identity, καμία αύξηση γενικής πρόσβασης ledger.
- Mounted UI: επιλογή προορισμού, διπλό click, αβέβαιη απόκριση/retry, αλλαγή καταστήματος και ανάκληση δικαιώματος, ορατότητα incoming από άλλον χειριστή χωρίς έκθεση άσχετων κινήσεων.
- Ομαδοποιημένη LAB συνεδρία μετά από πράσινο CI και επιβεβαίωση εγκατεστημένου revision: baseline όλων των επηρεασμένων βαρδιών/ελέγχου· δύο χωριστές παραλαβές σε τρίτη βάρδια· μεταφορές εκτός εξόδων· χωριστή πραγματική πληρωμή μόνο εφόσον περιλαμβάνεται στη συγκεκριμένη έγκριση δοκιμής· συμφωνία υπολοίπων και αμετάβλητο control. Καμία παλιά πράξη δεν επαναλαμβάνεται για συμπλήρωση τεκμηρίων.

Επόμενη ενέργεια: ολοκλήρωση δημοσίευσης της ανάθεσης από `/root`, έπειτα bounded source implementation και νέοι έλεγχοι. Κεντρική πρόοδος στο νέο ν2 Markdown του συντονιστή.
