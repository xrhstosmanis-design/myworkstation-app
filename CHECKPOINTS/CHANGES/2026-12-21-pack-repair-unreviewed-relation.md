## 21/12/2026 — Deploy blocker: σχέση `PurchasePackRepair` χωρίς έγκριση στον κατάλογο · διόρθωση · AWAITING CI

Owner: σελίδα Claude, με ρητή ανάθεση του ιδιοκτήτη (21/12 01:44, «Ανέλαβε»). Το scope της PACK-REPAIR-01 μένει στη σελίδα της. Εδώ αλλάζει μόνο η αποθήκευση του δείκτη «επισκευάστηκε». Branch `fix/purchase-pack-repair-unreviewed-relation-20261221`.

### Εύρημα (παραγωγή, read-only)

- Το deploy `dep-dck59gd9el5s73bhslcg` (#4852, 22:22 UTC 20/12) έληξε `update_failed`.
  - Σφάλμα εκκίνησης: `ensure-pos-cash-paper-schema.js` → `transitionPosCashPaperCatalogue` → `validateDatabase` → `Unreviewed database relation: PurchasePackRepair` (store-lifecycle-executor.js:188).
  - Live παραμένει το #4848. Κάθε επόμενο deploy αποτυγχάνει με τον ίδιο τρόπο (#4851, #4854 κ.ά.).
- Αιτία: το `purchase-pack-repair.js` δημιουργεί runtime τον πίνακα (`CREATE TABLE IF NOT EXISTS`). Ο reviewed κατάλογος (`ops/backup/lifecycle/manifest.json`, `planHash = hash(manifest)`, 1 fence) δεν τον περιέχει.
- Ο πίνακας έχει **129 γραμμές** (5 καταστήματα, 20/12 21:43). Είναι οι δείκτες των επισκευών που έγιναν, οπότε δεν διαγράφεται κενός όπως στο προηγούμενο της 18/12 (`PlatformStoreCatalogReplaceAudit`).
- Γιατί δεν προστέθηκε στο manifest: η αλλαγή του manifest αλλάζει το `planHash` και η εκκίνηση απορρίπτει με «source enrollment differs». Η πρόσθεση στο `INTERNAL` σπάει τα hash-bound reviewed profiles (εμπειρία 18/12).

### Διόρθωση (χωρίς αλλαγή σε reviewed/hash-bound αρχεία)

1. Το `purchase-pack-repair.js` γράφει τον δείκτη στον ήδη reviewed `StoreOperatorAudit` (`eventType='PURCHASE_PACK_REPAIR'`, `details.lineId` και στοιχεία επισκευής) και δεν δημιουργεί καμία σχέση.
   - Το «repaired» στην προεπισκόπηση διαβάζει το audit του ίδιου καταστήματος.
   - Ο έλεγχος «ήδη επισκευάστηκε» γίνεται μέσα στο υπάρχον `lockInvoiceStore`, που σειριοποιεί το κατάστημα.
2. Νέο βήμα εκκίνησης `server/scripts/migrate-purchase-pack-repair-markers.js`, πριν από το `ensure-pos-cash-paper-schema.js`. Σε **μία συναλλαγή**:
   - LOCK του πίνακα,
   - αντιγραφή κάθε γραμμής που λείπει στο `StoreOperatorAudit`, με την αρχική ώρα,
   - επαλήθευση ότι κάθε `lineId` έχει ακριβώς ένα marker,
   - **μόνο τότε** `DROP TABLE "PurchasePackRepair"`.

   Αν η επαλήθευση αποτύχει, γίνεται rollback και ο πίνακας μένει. Η επανεκτέλεση είναι no-op.

### Ενημέρωση 21/12 02:55 — το #4855 δεν αρκεί

Το #4855 (σελίδα PACK-REPAIR) καταχώρησε τον πίνακα στο `pos-cash-paper-price-checker-compatibility.v1.json`, αλλά και το δικό του deploy (`dep-dck6rjlbedkc739mhjr0`, 00:09 UTC) έληξε `update_failed` με `Reviewed POS cash paper PriceChecker catalogue changed`.

Αιτία (read-only έλεγχος παραγωγής): και οι 14 στήλες του `PurchasePackRepair` έχουν `attoptions = {pg_attver=662179976152}`, ενώ ο validator απαιτεί `options: null`. Το `SupplierTurnoverCreditAllocation`, το `Store` και το `StoreOperatorAudit` έχουν `attoptions` null. Τα ονόματα, οι τύποι, οι defaults, το PK και τα NOT NULL συμφωνούν.

Η μεταφορά και το DROP αυτού του PR είναι συμβατά με το #4855: ο validator ελέγχει μόνο όσους πίνακες του καταλόγου **υπάρχουν** (`present`). Αφού φύγει ο πίνακας, η καταχώρηση μένει αδρανής και η εκκίνηση περνά.

### Tests

- `purchase-pack-repair-migration.test.js` (3): χωρίς σχέση· αντιγραφή με αρχική ώρα και DROP μετά την επαλήθευση· αποτυχία επαλήθευσης χωρίς DROP. Τοπικά 3/3.
- `purchase-pack-repair.test.js` +1: marker στο audit, καμία αναφορά στη σχέση, skip χωρίς writes για ήδη επισκευασμένη γραμμή. Μόνο CI, γιατί λείπουν deps τοπικά.

### Αποδοχή

Επιτυχές deploy και έλεγχος στη βάση:
- 129 markers `PURCHASE_PACK_REPAIR`,
- ο `PurchasePackRepair` δεν υπάρχει,
- η προεπισκόπηση επισκευής δείχνει ως «ήδη επισκευασμένες» τις ίδιες γραμμές.
