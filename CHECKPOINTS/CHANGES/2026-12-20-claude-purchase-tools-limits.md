## 20/12/2026 — CLAUDE-MWS-01 · Διόρθωση ορίων εργαλείων τιμολογίων (PR #4821) · AWAITING CI · LIVE FAIL πριν τη διόρθωση

Πραγματική χρήση 20/12 ~15:35, Περίπτερο Διαδόχου Παύλου, Μαντζίλας 00ΤΔΓ 17341 (ανοίχτηκε ως πρόχειρο με openForReview — PASS):

- `mws_invoice_originals`: `MWS_RESULT_TOO_LARGE` (όριο 512 KB του native client). **FAIL**.
- `mws_prepare_invoice_assistant` → `mws_confirm`: διακοπή στα 30 s (native timeout) → αποτέλεσμα UNKNOWN. Ο βοηθός μπορεί να ολοκληρώθηκε στον server και να χρεώθηκε το πορτοφόλι AI. **FAIL**.
- Ανασκόπηση κώδικα: ο native client δεχόταν μόνο GET/POST/PATCH, άρα η διαγραφή γραμμής στη διόρθωση θα αποτύγχανε. Δεν εκτελέστηκε.

Διόρθωση:

- native client: προαιρετικό `timeout` ανά κλήση (1–180 s, προεπιλογή 30 s). `DELETE` επιτρέπεται **μόνο** για `/api/purchase-orders/:id/lines/:lineId`· κάθε άλλο DELETE απορρίπτεται όπως πριν.
- πρωτότυπα: `maxBytes` 30 MB στην ανάγνωση, εικόνες 1600×2200 JPEG q72 προς το Claude.
- βοηθός: `timeout` 170 s.

Tests: core (DELETE μόνο σε γραμμή, timeout), purchase-fix, writes: 34/34 τοπικά.
