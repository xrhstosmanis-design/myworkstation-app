## 19/12/2026 — Αντικατάσταση καταλόγου · η διόρθωση τμήματος στο BackOffice δεν έφτανε στο POS · FIX / AWAITING CI

Owner: σελίδα Claude, `STORE-CATALOG-REPLACE-01`.

Παρατήρηση ιδιοκτήτη 07:43: το MYBLU PODS GOLDEN TOBACCO 1.6 άλλαξε από το BackOffice Δράκου σε ΕΙΔΗ 24. Read-only SQL: `Product` = ΕΙΔΗ 24 / 24%, όμως `StoreProduct."vatDepartmentIdOverride"` = ΣΚΡΑΤΣ ΞΥΣΤΟ (0%). Το `store-pos-catalog.js` προτιμά το override (`CASE WHEN sp."vatDepartmentIdOverride" IS NULL THEN p."vatRate" ELSE vd."vatRate"`), άρα το POS θα πουλούσε ακόμα με 0%. Αιτία: η αντικατάσταση (#4774) έγραψε override ίσο με το τμήμα του είδους σε όλα τα 6.835 είδη. Το ίδιο κάνει και η παλιά μεταφορά καταλόγου. Και στα 6.835 το override ήταν ίσο με το τμήμα του είδους, εκτός από το MYBLU μετά τη διόρθωση.

Διόρθωση:
- Η αντικατάσταση καταλόγου δεν γράφει πλέον override ΦΠΑ καταστήματος.
- Νέο βήμα εκκίνησης `clear-catalog-replace-store-vat-overrides.js`: για κάθε audit `CATALOG_REPLACE` που δεν έχει υποστεί επεξεργασία, καθαρίζει **μία φορά** τα overrides του καταστήματος προορισμού και της εταιρείας του, και σημειώνει `storeVatOverridesCleared` στο audit. Έτσι μεταγενέστερα, εσκεμμένα overrides δεν αγγίζονται ποτέ. Μετά το τρέξιμο, το POS παίρνει τμήμα και ΦΠΑ από το είδος, που είναι ίδια για όλα και το MYBLU πάει σε 15/24%.
- Τοπική PostgreSQL 16: 3/3 PASS. Το SQL του script ελέγχθηκε σε απομονωμένο schema: καθαρίζει μόνο τον προορισμό, η μεταφορά/άλλο κατάστημα μένει ανέγγιχτο, και είναι one-shot.

Μετά το deploy: έλεγχος με read-only SQL ότι τα overrides της Δράκου είναι 0, και στη συνέχεια πώληση MYBLU στην ταμειακή επί τόπου (αναμένεται 24%).
