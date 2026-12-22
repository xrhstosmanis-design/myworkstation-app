# 20/12/2026 — Διακοπή POS 21:43–21:49: κλείδωμα από DDL εκκίνησης · AWAITING CI

## Τι συνέβη (παραγωγή, παρατήρηση από logs και `pg_stat_activity`)
- ~20:35 (Αθήνα) ξεκίνησε ένα **χειροκίνητο, μόνο-ανάγνωσης** ερώτημα στη βάση παραγωγής (pid 925077, client 10.26.222.231):
  `SELECT m."documentNumber", m."totalNet", … regexp_replace(substring(j."resultJson"->>'rawText' … 'ΕΙΣΠΡΑΧΘΗΚΕ'))` πάνω στο `AiReaderJob`.
  Δεν υπάρχει στον κώδικα του repository. Το περιεχόμενο ταιριάζει με τον «δομικό έλεγχο σε όλα τα 50 παραστατικά της ΚΑΠΝΟΠΟΛΙΣ»
  του [2026-12-20-entersoft-einvoicing-lines.md](2026-12-20-entersoft-einvoicing-lines.md) (#4847). Η προέλευση είναι **πιθανή, όχι αποδεδειγμένη**.
  Ο ρόλος της βάσης δεν έχει `statement_timeout`, οπότε έτρεχε ~71 λεπτά.
- 21:39 ξεκίνησε το deploy του #4847. Το `ensureSupplierItemLearningSchema()` εκτελεί σε **κάθε εκκίνηση**
  `DROP TRIGGER IF EXISTS trg_mws_preserve_ai_reader_lines ON "AiReaderJob"` (AccessExclusiveLock), που περίμενε πίσω από το ερώτημα.
- Όλα τα αιτήματα που άγγιζαν τον πίνακα μπήκαν στην ουρά πίσω από το DDL. Ακολούθησαν και τα `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS …`
  των routes (`owner-shifts`, `cash-control`, `pilot-report`, `supplier-control-bootstrap`), που δεν περνούσαν από τον έλεγχο στήλης.
  Το pool του Prisma (9 συνδέσεις) γέμισε και εμφανίστηκαν P2024 / «Unable to start a transaction», 503, «ο έλεγχος συνεδρίας δεν είναι διαθέσιμος»
  και POS εκτός λειτουργίας.
- 21:48: με έγκριση του ιδιοκτήτη, `pg_cancel_backend(925077)`. Η ουρά άδειασε αμέσως, το deploy ολοκληρώθηκε στις 21:49 (live) και επανήλθαν τα 200.

## Αλλαγή (μία αιτιακή διόρθωση: κανένα DDL εκκίνησης/route δεν μπλοκάρει πια την εφαρμογή)
- `server/src/hot-table-schema.js`: νέο `runSchemaBootstrap(client, statements, {lockTimeout})`.
  - Ζεύγος `DROP TRIGGER IF EXISTS x ON "T"` + `CREATE TRIGGER x … ON "T"`: αν ο ζωντανός trigger έχει ήδη ακριβώς τον ίδιο ορισμό (`pg_get_triggerdef`, χωρίς `public.`),
    **παραλείπονται και τα δύο**. Αλλιώς αντικαθίσταται σε μία συναλλαγή.
  - Κάθε δήλωση τρέχει σε δική της σύντομη συναλλαγή με `SET LOCAL lock_timeout`: 5s στην εκκίνηση, 3s στα routes. Το SQL κάθε δήλωσης μένει ίδιο.
    Αν η εκκίνηση αποτύχει λόγω lock timeout, η διεργασία τερματίζεται (υπάρχον `process.exit(1)`) και το Render κρατά live την προηγούμενη έκδοση.
  - Στις ελεγμένες στήλες του `StoreTransaction` προστέθηκαν τα `supplierName TEXT` και `sourceType TEXT`, ώστε να γίνεται έλεγχος στήλης αντί για ALTER.
- Χρήση: `supplier-item-learning-bootstrap.js` (3 triggers σε `AiReaderJob`/`PurchaseOrderLine`), `supplier-control-bootstrap.js`,
  `routes/pilot-report.js`, `routes/cash-control.js`, `routes/owner-shifts.js` (μόνο οι δηλώσεις του `StoreTransaction`).
- Καμία αλλαγή σε fiscal, πληρωμές, απόθεμα, δικαιώματα ή δεδομένα. Καμία νέα στήλη ή μεταβολή σχήματος.

## Έλεγχοι
- `server/test/schema-bootstrap-lock-guard.test.js`: ίδιος trigger → κανένα DROP/CREATE· διαφορετικός ή ανύπαρκτος → ατομική αντικατάσταση με lock_timeout·
  ακριβές SQL για τις άλλες δηλώσεις· παρούσες στήλες → μόνο έλεγχος· το lock timeout δεν αποσιωπάται· σύνδεση των 5 αρχείων.
- `hot-table-schema.test.js`: αμετάβλητο, PASS.
- Οι ορισμοί των τριών triggers στην παραγωγή επιβεβαιώθηκαν (μόνο ανάγνωση): ταιριάζουν με τις δηλώσεις μετά την αφαίρεση του `public.`.

## Εκκρεμούν / εκτός scope (NOT TESTED)
- Άλλα αρχεία που επίσης ξαναφτιάχνουν triggers σε κάθε εκκίνηση: `online-transaction-actor-fix.js`, `owner-product-bootstrap.js`,
  `kat-online-ordering-bootstrap.js`, `video-events-bootstrap.js`, `routes/store-preparation.js`. Χρειάζονται την ίδια μετάβαση σε επόμενο PR.
- Τα `ALTER TABLE "CashShiftSession" …` στο `owner-shifts.js` δεν άλλαξαν.
- Χειροκίνητα ερωτήματα στην παραγωγή: πρέπει να ορίζουν `SET statement_timeout` (π.χ. 60s). Δεν μπήκε όριο στον ρόλο της βάσης,
  γιατί θα επηρέαζε και τις μακριές εργασίες της εφαρμογής (backup/εκθέσεις). Χρειάζεται απόφαση ιδιοκτήτη.

## Κριτήριο αποδοχής
Μετά το merge: στο επόμενο deploy τα logs δείχνουν κανονική ολοκλήρωση του bootstrap. Στο `pg_stat_activity`, κατά την εκκίνηση,
δεν εμφανίζεται `DROP TRIGGER … "AiReaderJob"` ούτε `ALTER TABLE "StoreTransaction"` σε αναμονή lock.
