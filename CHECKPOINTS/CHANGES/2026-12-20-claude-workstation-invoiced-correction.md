## 20/12/2026 — CLAUDE-MWS-01 · Διόρθωση τιμολογημένων αγορών μέσω Claude · CODE / AWAITING CI

Owner: σελίδα Claude. Branch `fix/claude-workstation-cash-shift-payment-20261220` (μαζί με την πληρωμή από ταμείο βάρδιας).

### Αίτημα ιδιοκτήτη (20/12/2026 20:01)

Το Claude πρέπει να διορθώνει και τα τιμολόγια αγοράς σε κατάσταση INVOICED («Τιμολογημένο»). Το #4821 τα είχε ως LOCKED. Το native το επιτρέπει ήδη: το `reopenPurchaseOrder` δέχεται `FINAL` και `INVOICED`, και το `purchase-supplier-correction` δέχεται `NEW/FINAL/INVOICED`.

### Αλλαγή (`purchase-fix-tools.js`)

- `correctionPath`: INVOICED → `REOPEN` για αλλαγή γραμμών, `SUPPLIER_ONLY` για αλλαγή μόνο προμηθευτή. Οι άλλες καταστάσεις (π.χ. ARCHIVED) μένουν LOCKED.
- Σε INVOICED με γραμμές, το `restoreInvoiced` εκτελεί τα βήματα: ελεγχόμενη επαναφορά (native preview, απογραφή, αρνητικό απόθεμα όπως πριν) → γραμμές → `FINAL` → `INVOICED` με `expectedReopenVersion`. Αν απορριφθεί το τελευταίο βήμα, η αναφορά λέει ότι διορθώθηκε και οριστικοποιήθηκε αλλά δεν ξανασημειώθηκε.
- Σε INVOICED δεν επιτρέπεται διόρθωση γραμμών χωρίς νέα οριστικοποίηση (`refinalize=false`, `openForReview`). Έτσι δεν μένει τιμολογημένο ανοιχτό ως πρόχειρο.

### Tests

`claude-workstation-purchase-fix.test.js`: σειρά εγγραφών για INVOICED (`reopen` → `line` → `FINAL` → `INVOICED`), άρνηση INVOICED χωρίς refinalize, `correctionPath` για INVOICED και ARCHIVED.

### Αποδοχή

Δοκιμή σε LAB (τιμολογημένο LAB) μετά το deploy, με ρητό ναι του ιδιοκτήτη.
