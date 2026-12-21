# 21/12/2026 — PACK-REPAIR-01 · Ο πίνακας PurchasePackRepair στον ελεγμένο κατάλογο εκκίνησης · AWAITING CI

LIVE FAIL 20/12/2026 22:22 UTC: το deploy `5f568cf` (#4852) απέτυχε στην εκκίνηση (`update_failed`) με
`Unreviewed database relation: PurchasePackRepair` από `ensure-pos-cash-paper-schema.js` → `validateDatabase`.
Ο πίνακας δημιουργήθηκε στην πρώτη εφαρμογή του εργαλείου (20/12 23:44 Αθήνα) και δεν ήταν στον ελεγμένο κατάλογο. Η παραγωγή έμεινε στο `53ead7e` (live, χωρίς διακοπή)· όλα τα επόμενα deploy θα αποτύγχαναν.

Διόρθωση (ίδιο μοτίβο με `SupplierTurnoverCreditAllocation`, 71188faa): προσθήκη του `PurchasePackRepair` στο
`ops/backup/lifecycle/pos-cash-paper-price-checker-compatibility.v1.json` με τις ακριβείς στήλες της παραγωγής (attnum, τύπος, NOT NULL, default) και PK `lineId`, νέο `definitionSha256`, ενημέρωση test.
Μη ιδιοκτητικός, διατηρούμενος πίνακας (PRESERVED_NON_OWNING)· καμία αλλαγή σε reset/restore.
Δοκιμή: `pos-cash-paper-price-checker-compatibility.test.js` 5/6 τοπικά (το 6ο θέλει prisma generate, όπως στο main).
Μάθημα: νέος πίνακας με CREATE TABLE IF NOT EXISTS στο runtime πρέπει να μπαίνει στον κατάλογο στο ίδιο PR.

## Δεύτερο βήμα · 21/12 02:10
Το deploy `08ae6a8` (#4855) πέρασε τον έλεγχο «unreviewed relation» αλλά απέτυχε στη σύγκριση στηλών: το Render Postgres σημαδεύει τις στήλες που δημιουργήθηκαν πρόσφατα με `attoptions = {pg_attver=<digits>}` (το ίδιο υπάρχει σε `PurchaseOrderLine`, `PlatformStoreCatalogTransferAudit`). Ο έλεγχος δέχεται πλέον μόνο αυτό ακριβώς το ένα σημάδι ως «χωρίς επιλογές»· οποιαδήποτε άλλη επιλογή στήλης απορρίπτεται όπως πριν (νέο test). Ανανεώθηκε το source hash στο company compatibility packet.
