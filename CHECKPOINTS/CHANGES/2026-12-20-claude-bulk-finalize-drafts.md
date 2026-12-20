## 20/12/2026 — CLAUDE-MWS-01 · Μαζική οριστικοποίηση προχείρων τιμολογίων αγοράς μέσω Claude · AWAITING CI · LAB NOT TESTED

Αίτημα ιδιοκτήτη (20:36): «ξεκίνα να περνάς τιμολόγια στην Αχαρνών» — 145 πρόχειρα (NEW), 106 χωρίς ένδειξη.

Νέο `mws_prepare_finalize_purchase_drafts` → `mws_confirm` (`PURCHASE_FINALIZE_BULK`):
- έως 50 πρόχειρα, read-only προεπισκόπηση μέσω `GET /api/purchase-orders/:id/detail?marginCheck=true`.
- εξαιρεί: μη πρόχειρα, χωρίς προμηθευτή, χωρίς γραμμές, γραμμή χωρίς είδος, κιβώτιο χωρίς τεμάχια.
- εκτέλεση: ανά τιμολόγιο `PATCH /api/purchase-orders/:id {status:"FINAL"}` (+ `expectedReopenVersion` όπου υπάρχει)· **καμία αλλαγή γραμμής**, άρα κανένας ξαναϋπολογισμός συνόλων. Όλοι οι native guards (διπλοεγγραφή, σύνολα, αντιστοιχίσεις, κλείδωμα, απόθεμα/αναμονή τιμολόγησης) ισχύουν· άρνηση αναφέρεται ανά τιμολόγιο.
- ένα confirm = μία εκτέλεση· replay χωρίς δεύτερη κλήση.

Tests: purchase-fix/core/writes 36/36 τοπικά. Πριν από χρήση: Αχαρνών 309 χωρίς απογραφή 20/10–20/12 (mws_inventory_report stocktakes: 0).
