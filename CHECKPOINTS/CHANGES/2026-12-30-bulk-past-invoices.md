# 2026-12-30 — Μαζικό πέρασμα παλιών τιμολογίων από το Claude

Κεντρικά για όλα τα καταστήματα (αφορμή: ΠΑΝΟΡΜΟΥ, Αύγουστος–Οκτώβριος, ~1.200 παραστατικά):

- `mws_prepare_mydata_xml_drafts`, `mws_prepare_finalize_purchase_drafts`, `mws_prepare_value_credit_notes`: `["ALL"]` αντί για λίστα κωδικών (100 / 50 / 50 τη φορά, `["ALL+50"]` για τα επόμενα). Προεπισκόπηση, ναι και έλεγχος ένα-ένα όπως πριν.
- Νέο GET `/api/purchase-draft-picks` (μόνο ανάγνωση, όχι προσωπικό/POS). `coverage?undrafted=1`: όσα δεν έχουν πρόχειρο, χωρίς όριο 200.
- «Έξοδο, όχι εμπόρευμα»: λογαριασμός με σύνολο αλλά καθαρή 0/ΦΠΑ 0 στην επικεφαλίδα παίρνει τα ποσά του ίδιου παραστατικού myDATA (όπως τα πιστωτικά, #5149) και το ΑΦΜ του εκδότη όταν δεν υπάρχει προμηθευτής.

Χωρίς migration, χωρίς αλλαγή σε φορολογικά, άδειες ή δικαιώματα.
Έλεγχος: `purchase-draft-picks`, `claude-workstation-originals`, `claude-workstation-archive`, `claude-workstation-no-stock`, `purchase-value-credit`. LAB: NOT TESTED. CI PASS ≠ LAB PASS.
