# 21/12/2026 — Επανάληψη λήψης impact/SoftOne και για πρόχειρα XML · AWAITING LAB

Συνέχεια του `2026-12-21-mydata-credit-original-lines.md`. Με το `mws_prepare_mydata_sync` (5 γύροι) στο ΔΡΑΚΟΥ δεν επιλέχθηκε κανένα παραστατικό ΜΑΝΤΖΙΛΑ. Αιτία: η λίστα εκκρεμών πρωτοτύπων δεχόταν μόνο inbox `RECEIVED`, ενώ αυτά έχουν ήδη πρόχειρο XML (inbox `IN_REVIEW`).

Αλλαγή (`server/src/routes/commerce-mydata-inbox.js`): ένα inbox `IN_REVIEW` γίνεται δεκτό μόνο όταν ισχύουν όλα:
- πρόχειρο XML (`mydataDraftOrderId`)
- attempt 3
- αποτυχία `transport/other/http/content_type`
- έκδοση από 01/11/2026
- σύνδεσμος `einvoice.impact|s1ecos.gr/p/`

Το `acquireOriginal` ήδη δένει το πρωτότυπο στο ίδιο αποθηκευμένο πρόχειρο XML. Μετά τη λήψη τρέχει μία φορά ακόμη (attempt 4). Τίποτα δεν οριστικοποιείται.

LAB: ΔΡΑΚΟΥ `mws_prepare_mydata_sync` → τα 10 παραστατικά ΜΑΝΤΖΙΛΑ (4 πιστωτικά, 6 τιμολόγια) πάνε σε attempt 4 με λήψη ή καταγεγραμμένο στάδιο αποτυχίας. NOT TESTED.

Επίσης LAB του #4880: `mws_prepare_mydata_prefill` στα ΠΤΔ26391 1070, 0 2936, ΠΤ 4182, 00Ζ 4002 και 00Ζ 4087 έγραψε 4/1/4/1/1 γραμμές (PROVIDER_PDF), χωρίς χρέωση βοηθού.
