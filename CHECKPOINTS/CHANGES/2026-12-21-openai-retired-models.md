# 2026-12-21 · Μοντέλα OpenAI: gpt-5 / gpt-5-mini → gpt-5.6-sol

## Πρόβλημα
- `gpt-5-mini`: 404 `model_not_found` σε κάθε κλήση από 17/12 (τελευταία επιτυχία 15/12).
- `gpt-5` (`OPENAI_INVOICE_MODEL`): 404 κατά διαστήματα.
- Αποτέλεσμα: αποτυχίες ανάγνωσης χαρτιών ταμείου (Αχαρνών), Βοηθού Ιδιοκτήτη, τιμολογίων,
  και κρατήσεις πορτοφολιού σε REVIEW (19 κρατήσεις έκλεισαν με εμπορική απαλλαγή 21/12).

## Αλλαγή
- Νέο `server/src/lib/openai-model-defaults.js`: `DEFAULT_OPENAI_MODEL='gpt-5.6-sol'`,
  `minimalReasoning(model)` → `minimal` μόνο για `gpt-5`/`gpt-5-2025-08-07`, αλλιώς `low`.
- Όλες οι προεπιλογές `gpt-5` / `gpt-5-mini` (Βοηθός Ιδιοκτήτη, Command Center, χαρτιά ταμείου,
  τιμολόγια FAST/FULL/κύριο, έλεγχος εκπτώσεων, πρόγραμμα εργαζομένων, Invoice Learning) → `gpt-5.6-sol`.
- Οι κλήσεις που έστελναν πάντα `reasoning:{effort:"minimal"}` χρησιμοποιούν `minimalReasoning(model)`.
- Ρητές τιμές env εξακολουθούν να υπερισχύουν.
- Render env: `OPENAI_INVOICE_MODEL` από `gpt-5` σε `gpt-5.6-sol`.

## Έλεγχοι
- Tests ενημερώθηκαν για τις νέες προεπιλογές· CI.
- LIVE: να επιβεβαιωθεί επιτυχής κλήση Βοηθού Ιδιοκτήτη / ανάγνωσης χαρτιού / τιμολογίου μετά το deploy.
