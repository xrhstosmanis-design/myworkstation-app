# 22/12/2026 — Λήψη πρωτοτύπων από invoiceportal, iview και rapidsign (κεντρικά) · AWAITING LAB

## Αιτία (ανάγνωση παραγωγής)

Κάλυψη myDATA της Λυκόβρυσης, 01–22/12: 450 παραστατικά, 42 χωρίς γραμμές. Από αυτά, όσα «δεν κατεβαίνουν» με στάδιο `other` / 3 προσπάθειες ήταν σύνδεσμοι παρόχων που ο κώδικας λήψης (`originalDownloadUrl`) δεν υποστήριζε:
- invoiceportal.gr (99Α 0002458 / 2653 / 2823)
- www.iview.gr (ΘΑ 252635)
- invoices.rapidsign.gr (6 τιμολόγια Β / Ε)
- alphapsifiaki.gr (Β 6363, Β 6173)

Δοκιμή από το sandbox, χωρίς αλλαγή δεδομένων:
- **invoiceportal** `/invoices/<έτος>-<40hex>/pdf`: `application/pdf`.
- **iview** `/EL<ΑΦΜ>-<n>-<40hex>/pdf`: `application/pdf`.
- **rapidsign** `/INVOICES/PREVIEW/QR/<ΑΦΜ>/<uuid>`: `application/pdf`, χωρίς ανακατεύθυνση.
- Και τα 3 PDF έχουν κείμενο και περνούν το `verifyOriginalText`: MARK, ΑΦΜ εκδότη και λήπτη, αριθμός.
- **alphapsifiaki** `/invoices/<40hex>/pdf`: επιστρέφει σελίδα HTML για εκτύπωση, όχι PDF. Μένει εκτός και θέλει χωριστό αναγνώστη HTML.

## Αλλαγή (κεντρικά, όλα τα καταστήματα)

- `originalDownloadUrl`: δέχεται τα 3 σχήματα με αυστηρά patterns. Τα iview και rapidsign πρέπει να περιέχουν το ΑΦΜ εκδότη. Πάντα https, χωρίς query, port ή credentials. Η ταυτότητα του PDF ελέγχεται όπως πριν.
- Μία επιπλέον, οριοθετημένη προσπάθεια (attempt 4) για όσα απέτυχαν ως `other`, από 01/11/2026. Ισχύει και για υπάρχοντα XML πρόχειρα (IN_REVIEW): το πρωτότυπο επισυνάπτεται στο ίδιο πρόχειρο. Ενημερώθηκαν το `myDataOriginalRetryPending` και η ουρά του συγχρονισμού.
- Περίπου 12 παραστατικά: Λυκόβρυση 10, ΚΑΤ 1, ΠΑΝΟΡΜΟΥ 1.

## Όρια

- Η αλλαγή φέρνει το πρωτότυπο PDF στο πρόχειρο. Δεν προσθέτει τοπικό αναγνώστη γραμμών για αυτά τα PDF.
- Τα XML αυτών των παρόχων δεν έχουν περιγραφές ειδών, οπότε οι γραμμές συμπληρώνονται από τον βοηθό ή χειροκίνητα, ή από μελλοντικό αναγνώστη.
- Κανένα fiscal, stock, πληρωμή ή οριστικοποίηση.

## Έλεγχοι

- `server/test/mydata-direct-pdf-providers.test.js`: αποδοχή, απόρριψη (άλλο ΑΦΜ, σχήμα, query, host, http, alphapsifiaki), επανάληψη, SQL.
- `npm test -w server`: 7381 pass, 0 fail.

## LAB / αποδοχή — NOT TESTED

Μετά το deploy, άνοιγμα της Θυρίδας myDATA (Λυκόβρυση, ΚΑΤ, ΠΑΝΟΡΜΟΥ). Αναμένεται `originalDownloaded=true` και `originalAttempts=4` για τα παραπάνω, και το πρωτότυπο ορατό στο πρόχειρο.
