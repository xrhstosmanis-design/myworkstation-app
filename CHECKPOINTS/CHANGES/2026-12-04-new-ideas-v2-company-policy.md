# Νέες ιδέες ν2 — συμβατότητα COMPANY και recovery

Συνέχεια του [σχεδιασμού φύρας/συνέταιρου](2026-12-04-new-ideas-v2-waste-partner-design.md) και της [ενιαίας καταγραφής ν2](2026-12-04-new-ideas-v2-02.md). Συντονιστής `/root`, υλοποίηση policy `/root/waste_partner`, ανεξάρτητο πραγματικό archive round-trip `/root/labels_barcode`.

Κατάσταση: **ΠΕΡΙΟΡΙΣΜΕΝΟΙ ΤΟΠΙΚΟΙ ΕΛΕΓΧΟΙ PASS / AWAITING CI, INSTALL, LAB**. Καμία παραγωγική migration, καμία απενεργοποίηση gate.

## Ακριβείς αλλαγές πολιτικής

- Τα canonical CREATE των δύο staff πινάκων περιλαμβάνουν πλέον τα ονομασμένα v2 CHECKs για email/PARTNER. Ο versioned helper εξακολουθεί να αναβαθμίζει υπάρχον v1 schema. Έτσι νέα βάση/restore δέχεται τα νέα δεδομένα από την αρχή, χωρίς να βασίζεται σε μεταγενέστερη χαλάρωση constraints.
- Η ανεξάρτητη CURRENT, read-only εταιρική προβολή καταχωρίζει ακριβώς `DispatchNote.supplierId` ως nullable TEXT στη θέση 21 και δύο μη ιδιόκτητους πίνακες: `DispatchExchangeLink`, `DispatchStockPosting`. Δεν εισάγονται selectors reset/delete για αυτούς.
- CURRENT κατάλογος: **289 γνωστοί πίνακες + 4 εσωτερικοί = 293**, **12 μη ιδιόκτητοι πίνακες**, **242 FKs**. Η επτάδα νέων ελεγχόμενων constraints είναι ακριβώς δύο staff CHECKs και πέντε DA PK/UNIQUE/FK constraints.
- Ο πλήρης νέος DA κατάλογος ελέγχεται πριν από οποιαδήποτε legacy μεταδεδομένη προβολή: 2 relations, 14 columns, 5 constraints, 3 indexes, 0 triggers, μαζί με τύπους/defaults/RLS/ACL/ιδιοκτησία. Ο κοινός package trigger ελέγχεται χωριστά από την υπάρχουσα operational πολιτική.
- Μόνο μετά από αυτούς τους ακριβείς ελέγχους προβάλλονται εκτός του αμετάβλητου legacy SOURCE inspection οι συγκεκριμένοι νέοι μη ιδιόκτητοι πίνακες και η επιπλέον στήλη. Τα πραγματικά δεδομένα δεν μεταβάλλονται.
- Ο υπάρχων source-derived defaults generator αναγεννήθηκε σε **16 πίνακες / 182 στήλες**. Ο υπάρχων guard generator αναγεννήθηκε με δύο επιπλέον FKs. Οι SHA δεσμεύσεις έγιναν **66 πηγές**, περιλαμβάνοντας `backoffice-partner-bootstrap.js`, `extended-modules-bootstrap.js` και `services/dispatch-exchange.js`, και αντιστοιχούν στα πραγματικά bytes. Η recovery εικόνα αντιγράφει και αυτές τις πηγές στις ορθές θέσεις.
- Τα αμετάβλητα BASE/CAPTURE manifests και ο source fence hash **δεν άλλαξαν**. Μόνο τα χωριστά CURRENT σχέδια, η ρητή ανασκόπηση στηλών/constraints/catalogue και οι αντίστοιχες JS/Python δεσμεύσεις επεκτάθηκαν. Παραμένει η απαγόρευση scoped recovery για COMPANY_READ_ONLY και η απαίτηση πραγματικού signed worker/backup proof.

Ακριβή CURRENT hashes:

| Αντικείμενο | SHA-256 |
|---|---|
| Αμετάβλητο legacy source fence | `59ca657191a03dfeb751e907d95abe4291a3fc61da30c9d0602a116ed78757c2` |
| CURRENT SOURCE | `2ddfa21f220eae5cac3612cc5c54a6f96d94a313b2e0f8076ace314e728b1364` |
| CURRENT TARGET | `b8bfa7993fe4c5d2d8e5ac509e3df59325f03375fd055cd5ced8be65a71f2f12` |
| CURRENT review | `e67b7a3dae6b7e670a2ef2cd7ecf37de6536903ff6770ec6e42d5ceefe6953c0` |

## Έλεγχοι και πρακτικά όρια

1. Node 20, `node --test server/test/backoffice-company*.test.js`: **55 PASS, 0 FAIL, 5 SKIP**. Περιλαμβάνει relocated source package, paired JS/Python σχέδια, source-derived defaults, guard review, purpose/rollback/proof gates και νέες αρνητικές δοκιμές staff CHECK/DA uniqueness/FK/nullable supplier/RLS/index.
2. Η ίδια compatibility σουίτα σε απομονωμένο PostgreSQL 17.12 με όνομα δοκιμαστικής βάσης που ικανοποιεί τον προϋπάρχοντα native guard: **6 PASS, 0 FAIL, 0 SKIP**, συμπεριλαμβανομένου του native closed-schema ελέγχου.
3. Το νέο `server/test/backoffice-new-ideas-restore-postgres.test.js` εκτέλεσε πραγματικό `pg_dump`/`pg_restore` σε απομονωμένο PostgreSQL/client 17.12: **1 PASS, 0 SKIP**, σύμφωνα με την ανεξάρτητη παράδοση `/root/labels_barcode`. Ελέγχει old staff και email/PARTNER grant, DA rows/supplierId, ακριβείς schema/row/constraint/index digests και αρνητικούς CHECK/FK/UNIQUE ελέγχους. Δεν ισοδυναμεί με ολοκληρωμένο private recovery installation proof.
4. Η native BASE/CAPTURE/CURRENT εγκατάσταση δοκιμάστηκε με πραγματικό PG17 server/clients. Οι τρεις πλήρεις δοκιμές παραμένουν **ΜΗ ΟΛΟΚΛΗΡΩΜΕΝΕΣ τοπικά**, επειδή το sandbox απαγορεύει Unix-domain sockets για τον προβλεπόμενο ιδιωτικό restore server. Ανεξάρτητη ανάγνωση του προσωρινού PostgreSQL log επιβεβαίωσε `XX000: could not create Unix socket ... Operation not permitted` και `could not create any Unix-domain sockets`. Δεν άλλαξε το `verify_restore.py`, η clean-env πολιτική, το Unix-only private runtime ή ο μηχανισμός restore για να παρακαμφθεί ο περιορισμός.
5. Μετά τη διόρθωση της CURRENT legacy προβολής, νέα native CURRENT εκτέλεση πέρασε την πραγματική προετοιμασία schema, τα closed catalogue/default/constraint/index metadata, τις source worker drift δοκιμές και την εφαρμογή μέχρι το πραγματικό backup βήμα. Τερμάτισε μόνο στο ίδιο απαγορευμένο private Unix socket. Αυτό δεν σημειώνεται ως PASS ολόκληρης της εγκατάστασης.

Οι πέντε offline skips είναι: η πραγματική recovery Docker εικόνα, ο native closed-schema έλεγχος χωρίς DB (ελέγχθηκε χωριστά στο σημείο 2), και οι τρεις private installation δοκιμές. Η πραγματική recovery εικόνα και το πλήρες private restore παραμένουν υποχρεωτικά στο απομακρυσμένο CI, όπου παρέχονται οι προβλεπόμενες δυνατότητες.

## Αναπαραγωγή

Offline:

```sh
PYTHONDONTWRITEBYTECODE=1 npm exec --yes --package=node@20 -- node --test server/test/backoffice-company*.test.js
```

Οι δύο υπάρχοντες generators ελέγχονται χωρίς `--write`:

```sh
npm exec --yes --package=node@20 -- node server/scripts/backoffice-company-current-default-review.mjs
npm exec --yes --package=node@20 -- node server/scripts/backoffice-company-current-guard-review.mjs
```

Native CURRENT επαλήθευση μέχρι το τοπικό Unix-socket εμπόδιο: ίδιο test `server/test/backoffice-company-installation-postgres.test.js`, μέσω `/tmp/mws-v2-test-pg17/run-tests.mjs policy17 --test-name-pattern='native CURRENT_CAPTURE'`, με τα διαθέσιμα PG17.12 binaries στο PATH. Το προσωρινό wrapper δημιουργεί μόνο απομονωμένη synthetic βάση. Δεν αποτελεί παραδοτέο ή παραγωγικό εργαλείο.

Επόμενο βήμα: ενιαίο publication/CI από τον συντονιστή, με τις παραπάνω ειλικρινείς διακρίσεις. Δεν αποδίδεται τελικό PASS από hashes ή από τους τοπικούς ελέγχους.
