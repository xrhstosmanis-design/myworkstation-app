## 20/12/2026 — CLAUDE-MWS-01 · Φάση 3β: mws_expenses, mws_supplier_reports, mws_mydata_status · CODE / AWAITING CI

Owner: σελίδα Claude. Branch `feat/claude-workstation-phase3b-20261220`.

### Τεκμήρια προηγούμενων αλλαγών στην παραγωγή (19/12/2026)

- **Μόνιμη σύνδεση (#4804): PASS σε πραγματικό deploy.** Ο connector της σελίδας Claude (Super Admin) συνδέθηκε στις 23:12. Μετά το deploy του #4810 (live 23:52), η κλήση `mws_store_health` στις 23:56 απάντησε χωρίς νέα σύνδεση.
- **Υγεία καταστημάτων μετά τη διόρθωση (#4810), 23:56:** Αχαρνών 309 = OK (551 πωλήσεις / 3.240,70 € έναντι αναμενόμενων 525, βάρδια Θεοδωρή από 23:04, χωρίς ψευδή ειδοποίηση τερματικού). Δράκου = ALERT: `ZERO_SALES_UNUSUAL` (τελευταία πώληση 17/12) και `DEVICE_OFFLINE` (DRAKOU-01, σιωπή 3.525′).
- `mws_sales_report` / `mws_inventory_report`: δεν έχουν δοκιμαστεί ακόμα στην παραγωγή, γιατί ο connector της σελίδας κρατούσε την παλιά λίστα εργαλείων. **NOT TESTED.**

### Νέα εργαλεία

- `mws_expenses`: native `GET /api/cash/stores/:id/reporting-overview`. Επιστρέφει έξοδα ταμείου (`SUPPLIER_PAYMENT`, `OTHER_EXPENSE`, όχι αντιλογισμένα) ανά προμηθευτή, τύπο, χειριστή βάρδιας και ημέρα, σε ώρα Ελλάδας. Η native λίστα έχει όριο 500 κινήσεων **μαζί με τις πωλήσεις**, οπότε το `coverage.coveredFrom` δείχνει πραγματικά από πότε καλύπτονται τα στοιχεία και το `complete=false` όταν δεν καλύπτεται όλη η περίοδος. Για μεγάλα διαστήματα: σύνολα εξόδων ανά βάρδια από το `mws_cash_shifts`.
- `mws_supplier_reports`: native `/api/supplier-control/reports/{balances|payments|invoices|purchases}` (εταιρικές αναφορές «Έλεγχος προμηθευτών»). Το export δεν εκτίθεται.
- `mws_mydata_status`: native `/api/commerce/documents/mydata/status` ανά κατάστημα (module DOCUMENTS). Τα παραστατικά τα δίνει το `mws_inventory_report` με `report=documents`.

### Tests (fixture από την παραγωγή)

Διαδόχου, βάρδια Λεωνίδα 18/12: 5 πληρωμές προμηθευτών = **1.008,69 €** (PEPSICO 126,17, ΦΟΡΤΙΣ 21,57, ΠΑΠΑΔΟΠΟΥΛΟΣ 189,61, FRESH SNACK 171,34, ΜΑΝΤΖΙΛΑΣ 500,00), ίσο με το «Σύνολο εξόδων» του χειρογράφου και με το `expenses` της βάρδιας. `claude-workstation-phase3b.test.js` (3). Σύνολο: 36 PASS τοπικά.

### Εκκρεμεί

Online παραγγελίες/efood (11): δεν βρέθηκε ακόμα native διαδρομή αναφοράς για ιδιοκτήτη. Τράπεζα (16): χρειάζεται απόφαση ιδιοκτήτη, γιατί η native `bank-ledger` γράφει όταν ανοίγει. Προσωπικό (15), εγγραφές 17 και 20 (απόφαση ελέγχου ταμείου, αποστολή αναφοράς email).
