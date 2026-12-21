# 2026-12-21 — Claude: τυπωμένες μονάδες και προειδοποίηση ποσότητας (λίστα ιδιοκτήτη §9)

## Τι αλλάζει (μόνο `claude-workstation/write-tools.js`, πρόχειρο τιμολογίου)
- Νέα προαιρετικά πεδία γραμμής `printedUnit` και `printedLineTotal`.
- `printedUnit` ΤΜΧ/ΤΕΜ/… → `invoiceUnit=PIECE`, ΚΙΒ/ΣΥΣΚ/… → `PACKAGE` (`unitFromPrinted`)· άγνωστη μονάδα → `unitWarning`.
  Ρητό `invoiceUnit` υπερισχύει.
- `printedLineTotal`: αν διαφέρει από ποσότητα × τιμή × (1 − έκπτωση) πάνω από 0,05 € → `quantityWarning` και `lineWarnings`.
- Τα πεδία ελέγχου δεν στέλνονται στο MyWorkStation (μη απαριθμήσιμα).

## Έλεγχος
`test/claude-workstation-writes.test.js` (τοπικά 13/13). LAB: εκκρεμεί. CI PASS ≠ LAB PASS.
