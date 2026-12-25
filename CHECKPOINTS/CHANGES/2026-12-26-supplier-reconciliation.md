# 26/12/2026 — Έλεγχος προμηθευτών ανά μήνα (MyWorkStation, myDATA, πληρωμές, υπόλοιπα) — βήμα 1

**Κατάσταση:** ASSIGNED Claude · AWAITING CI · LAB NOT TESTED
**Branch:** `feat/supplier-statements-20261226`

Απόφαση ιδιοκτήτη 26/12/2026: κάθε τέλος μήνα, σε όλα τα καταστήματα με «Σύνδεση με Claude», αίτημα καρτέλας πελάτη σε όλους
τους προμηθευτές με κίνηση (έγκριση με ένα «ναι»), αυτόματη ανάγνωση της απάντησης από το email και σύγκριση με τιμολόγια,
πληρωμές και myDATA. Email προμηθευτών: εύρεση από το σύστημα με έγκριση και καταχώριση από το κατάστημα.

Βήμα 1 (αυτό το PR, μόνο ανάγνωση):
- `server/src/services/supplier-reconciliation.js`: αντιστοίχιση εγκεκριμένων PurchaseDocument με εισερχόμενα myDATA (χωρίς 9.x)
  με σύνδεσμο, αριθμό (ή κατάληξη ≥3 ψηφίων) και ΑΦΜ, ή ποσό+ημερομηνία ±10 ημέρες· παράθυρο −120/+45 ημέρες γύρω από τον μήνα.
  Ανά προμηθευτή: λείπουν από MWS, δεν υπάρχουν στο myDATA, διαφορές ποσού, σύνολα.
- `server/src/routes/supplier-reconciliation.js` GET `/api/commerce/supplier-reconciliation?storeId&month` (Ιδιοκτήτης/Super Admin),
  με πληρωμές μήνα και υπόλοιπο από το υπάρχον `readSupplierBalances`.
- Εργαλείο `mws_supplier_reconciliation`.
- Δοκιμή με πραγματικά δεδομένα Διαδόχου (τοπική εκτέλεση της ίδιας λογικής): Δεκέμβριος 31 προμηθευτές, 7 με απόκλιση
  (5 λείπουν από MWS, 2 όχι στο myDATA: ΛΕΥΚΑΔΙΤΗΣ 2533 της 24/12 874,25 €, ΠΑΠΑΔΟΠΟΥΛΟΣ 004547 της 18/12 189,63 €).

Βήμα 2 (ίδιο PR): email προμηθευτών.
- `supplierEmailCandidates`: προμηθευτές με κίνηση 180 ημερών χωρίς email + υποψήφια email από το `rawText` των αναγνώσεων τιμολογίων
  του καταστήματος (φίλτρο κατάστημα/ημερομηνία/LIMIT· email κοινό σε πολλούς προμηθευτές = πάροχος/λογιστής, εξαιρείται).
- GET `/api/commerce/supplier-email-candidates`, εργαλεία `mws_supplier_email_candidates` και `mws_prepare_supplier_emails` → `SET_SUPPLIER_EMAILS`
  (PATCH του υπάρχοντος `/api/commerce/suppliers/:id`, μόνο για προμηθευτές χωρίς email). Το κατάστημα τα περνά και στην καρτέλα προμηθευτή.
- Διαδόχου: 0 από 130 προμηθευτές έχουν email· στο κείμενο τιμολογίων βρίσκονται λίγα (π.χ. T M ΕΠΙΛΟΓΗΣ).

Βήμα 3 (ίδιο PR): μηνιαίο αίτημα καρτέλας πελάτη.
- `server/src/services/supplier-statements.js`: `statementPlan` (προμηθευτές με κίνηση τον μήνα: με email/χωρίς/ήδη αίτημα),
  `sendStatementRequests` (ένα email ανά προμηθευτή και μήνα, καταγραφή SUPPLIER_STATEMENT_REQUESTED πριν την αποστολή, κωδικός
  `[ΚΑΡΤΕΛΑ XXXXXXXX]` στο θέμα), `runStatementDigest` (τελευταία ημέρα του μήνα από 20:00, ένα email στον ιδιοκτήτη/υπευθύνους με
  λίστες και αποκλίσεις, SUPPLIER_STATEMENT_DIGEST), scheduler 15′ με διακόπτη `SUPPLIER_STATEMENTS_ENABLED`.
- GET/POST `/api/commerce/supplier-statement-requests` (Ιδιοκτήτης/Super Admin), εργαλείο `mws_prepare_supplier_statement_requests`
  → `SEND_SUPPLIER_STATEMENT_REQUESTS` (μόνο με ρητό ναι). Αποστολή από το κεντρικό SMTP (MAIL_FROM)· οι απαντήσεις πάνε εκεί.

Επόμενα βήματα: μηνιαίο αίτημα καρτέλας, ανάγνωση απαντήσεων (IMAP), σύγκριση καρτέλας, απλό PDF.
Έλεγχος: `server/test/supplier-reconciliation.test.js` (4 pass).
