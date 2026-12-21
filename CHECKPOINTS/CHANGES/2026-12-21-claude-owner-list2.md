# 2026-12-21 — Claude: λίστα ιδιοκτήτη 2 (§1–§6)

Κανόνες: όλα prepare → προεπισκόπηση → ρητό ναι → mws_confirm· κάθε ενέργεια με αιτιολογία και χρήστη στο ιστορικό.

1. **Σύνολο επικεφαλίδας**: native `GET/POST /api/purchase-orders/:orderId/printed-total` (`purchase-draft-printed-total.js`).
   Αλλάζει μόνο το πρόχειρο `PurchaseDocument` (DRAFT) σε NEW/FINAL· όχι αν έχει πληρωμή/κατανομή. Audit `PURCHASE_DRAFT_PRINTED_TOTAL_CORRECTED`
   με πριν/μετά. Claude: `printedTotal` (+ προαιρετικά `printedNet`/`printedVat`) στο `mws_prepare_purchase_invoice_correction`, μόνο του.
   GET χωρίς `totalGross` = τρέχοντα ποσά επικεφαλίδας (για πρόχειρα χωρίς γραμμές).
2. **Παράκαμψη ελέγχου διπλού**: `confirmNotDuplicate: [{orderId, originalMark, reason}]` στη μαζική οριστικοποίηση και τιμολόγηση.
   Native `not-duplicate` απαιτεί πλέον `mark` (9–20 ψηφία, ίδιο με το MARK myDATA του τιμολογίου αν υπάρχει) και αρνείται
   ίδιο αριθμό ή ίδιο MARK. Η επιβεβαίωση γράφεται πριν από την οριστικοποίηση/τιμολόγηση του ίδιου τιμολογίου.
3. **Αρχειοθέτηση**: και ΟΡΙΣΤΙΚΑ που περιμένουν τιμολόγηση (χωρίς απόθεμα)· επαναφορά στην προηγούμενη κατάσταση (`previousStatus`).
   Claude: υποχρεωτικό `reasonCategory` (παλιό / διπλό POS / δεν είναι εμπόρευμα / ακυρωμένο).
4. **Έξοδο**: πρόχειρα myDATA χωρίς γραμμές παίρνουν τα ποσά της επικεφαλίδας· `category` (ΔΕΗ, τηλεφωνία, ασφάλιστρα, τράπεζα, …).
5. **Πιστωτικά μόνο αξίας**: υποχρεωτικό `category` (native + audit)· ποσά από την επικεφαλίδα.
6. **Νέος προμηθευτής**: `assignToOrderIds` (πρόχειρα χωρίς προμηθευτή)· αν ο προμηθευτής υπάρχει, προσφέρεται μόνο η ανάθεση (`ASSIGN_SUPPLIER`).

Έλεγχος: `claude-workstation-owner-list2.test.js`, `purchase-archive.test.js`, `invoice-not-duplicate.test.js`, `claude-workstation-*` (τοπικά PASS).
LAB: εκκρεμεί. CI PASS ≠ LAB PASS.
