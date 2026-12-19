# Checkpoint — Ασυνήθιστες κινήσεις χειριστών στο ημερήσιο email — 19/12/2026

Owner: Claude · Branch `feat/operator-anomalies-daily-email-20261219` · Tracker `OPERATOR-ANOMALIES-01` (υπόλοιπο: daily email)

## Αλλαγή (additive)

- Νέο `server/src/services/operator-anomalies-daily.js`: ενότητα κειμένου `MWS_OPERATOR_ANOMALIES_DAILY_V1` (scope + text + sha256), ίδιο μοτίβο με τα μηνιαία supplements (αρνητικό margin κ.λπ.).
- Μπαίνει **μόνο** σε ΗΜΕΡΗΣΙΑ κανονική αναφορά (όχι πρωινή ειδοποίηση εκκρεμότητας, όχι εβδομαδιαία/μηνιαία) και **μόνο** όταν το module `OPERATOR_ANOMALIES` είναι ενεργό για το κατάστημα (ίδιος κανόνας με `requireStoreModule`: έγκυρη άδεια, ρύθμιση καταστήματος υπερισχύει της εταιρείας). Χωρίς module η αναφορά/payload/fingerprint μένουν byte-for-byte ίδια.
- Διάστημα = ακριβής επιχειρησιακή ημέρα της αναφοράς (`preview.period.from/to`), storeId+companyId, μόνο SELECT, μέσα σε SAVEPOINT. Σφάλμα ανάγνωσης δεν σταματά την αναφορά ταμείων· γράφει «δεν ήταν διαθέσιμος», ποτέ ψεύτικο μηδέν.
- Email: εμφανίζει μόνο χειριστές με ένδειξη (έως 50) ή «Δεν βρέθηκαν ασυνήθιστες κινήσεις», με τη σημείωση ότι οι ενδείξεις δεν αποδεικνύουν λάθος.
- Το SQL της σελίδας μεταφέρθηκε αυτούσιο στο `services/operator-anomalies-source.js` (κοινό για σελίδα και email). Η σελίδα BackOffice κρατά τον ίδιο υπολογισμό ημερολογιακής ημέρας.
- Δεν αλλάζει κανένα οικονομικό ποσό, οικονομική οριστικότητα, παραλήπτες ή χρονοδιάγραμμα.

## Τεκμήρια

`node --test server/test/operator-anomalies-daily-email.test.js` 4/4 PASS · `operator-anomalies.test.js` PASS · πλήρες suite στο CI.

## Κατάσταση

AWAITING CI · LIVE NOT TESTED. Αποδοχή: την επόμενη ημερήσια αναφορά του Διαδόχου Παύλου (module ενεργό) το email περιέχει την ενότητα με τα ίδια αποτελέσματα που δείχνει η σελίδα για το ίδιο διάστημα· κατάστημα χωρίς module δεν τη λαμβάνει.
