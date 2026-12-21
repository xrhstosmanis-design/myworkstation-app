# 21/12/2026 — Ενιαία παρτίδα εκκρεμοτήτων (ένα merge) · AWAITING CI

Ρητή οδηγία ιδιοκτήτη, 21/12 19:24: να ολοκληρωθούν όλες οι εκκρεμότητες και να γίνει ένα μόνο merge.
Το PR αυτό αντικαθιστά τα #4849 και #4894, που κλείνουν χωρίς merge.

## Περιεχόμενο
1. **Προστασία DDL εκκίνησης (από #4849).** `runSchemaBootstrap` και `replaceTriggerIfChanged` στο `hot-table-schema.js`:
   - ίδιος trigger → κανένα DROP/CREATE·
   - διαφορετικός → ατομική αντικατάσταση·
   - κάθε DDL με `lock_timeout` (5s στην εκκίνηση, 3s στα routes)·
   - οι στήλες του `StoreTransaction` στα routes βάρδιας/ελέγχου/pilot/προμηθευτών ελέγχονται αντί για `ALTER`.
   Λεπτομέρειες: [2026-12-20-startup-ddl-lock-guard.md](2026-12-20-startup-ddl-lock-guard.md).
2. **Τα υπόλοιπα 5 σημεία με triggers:** `online-transaction-actor-fix.js`, `kat-online-ordering-bootstrap.js` (`StoreTransaction`),
   `owner-product-bootstrap.js` (`StockMovement`), `routes/store-preparation.js` (2 triggers), `video-events-bootstrap.js` (3 triggers).
   Οι ορισμοί που επιστρέφει η Postgres επιβεβαιώθηκαν ότι ταιριάζουν, με ανάγνωση στην παραγωγή.
3. **Κουμπί BackOffice «Διόρθωση τρόπου πληρωμής» και απλό PDF (από #4894).** [2026-12-21-payment-method-correction-ui.md](2026-12-21-payment-method-correction-ui.md)
4. **Ανοιχτά τιμολόγια από το myDATA.** Απλήρωτο εγκεκριμένο έγγραφο τιμολογημένης παραγγελίας, με πηγή πρόχειρο myDATA χωρίς πληρωμή ή κατανομή,
   χωρίς άλλο εγκεκριμένο με τον ίδιο αριθμό και χωρίς ενεργή πληρωμή με τον ίδιο αριθμό, εμφανίζεται και πληρώνεται στο «Πληρωμή ανοιχτών τιμολογίων».
   Ο ίδιος όρος ισχύει στη λίστα και στον έλεγχο της πληρωμής. Τα υπόλοιπα υπολογίζονται σε λεπτά.
   - Ανάγνωση στην παραγωγή, Ριζαρείου: νέα ανοιχτά Β 9605 LOVE (7,50 €), ΚΑΠΝΟΠΟΛΙΣ ΤΔΑΕΧ3 5500 (29,49 €), ΜΟΥΧΑΛΗΣ 01 166478 (1.256,53 €),
     ΧΑΤΖΗΒΑΣΙΛΟΓΛΟΥ ΤΔΑ 148644 (133,39 €). Ο ιδιοκτήτης να επιβεβαιώσει ότι είναι πράγματι απλήρωτα.
5. **AGENTS.md:** κανόνας `statement_timeout`/`lock_timeout` για χειροκίνητα ερωτήματα στην παραγωγή.

## Έλεγχοι
- `schema-bootstrap-lock-guard` (9) και `hot-table-schema` PASS.
- Σενάριο Postgres για διόρθωση τρόπου πληρωμής PASS σε τοπική PostgreSQL 16.
- `open-invoices-mydata-only`, tests πληρωμών/ανοιχτών/UI (96) και `npm run build` PASS.
- Στα 43 test files των αρχείων εκκίνησης, οι 5 αποτυχίες υπάρχουν ίδιες και χωρίς την αλλαγή (απαιτούν Prisma/Postgres που λείπουν εδώ).

## NOT TESTED / κριτήρια
- Κουμπί BackOffice: δεν ελέγχθηκε σε browser.
- Επόμενο deploy: στο `pg_stat_activity`, κατά την εκκίνηση, κανένα `DROP TRIGGER` σε αναμονή lock.
- Β 9605: εμφανίζεται στο «Πληρωμή ανοιχτών τιμολογίων» της LOVE COMPANY στο Ριζαρείου. Πληρωμή 7,50 € μία φορά, και μετά δεν εμφανίζεται ξανά.
