# Νέες ιδέες ν2 — Μέρος06 — Απομόνωση CI fixture

Νεότερη συνέχεια: [Μέρος07 — εγκατάσταση και πραγματική οθόνη LAB](2026-12-05-new-ideas-v2-07-installation.md).

Συνέχεια [Μέρους05](2026-12-05-new-ideas-v2-05-destruction.md), ίδιος owner /root, branch fix/destruction-reasons-20261205 / PR4503. Ανεξάρτητο, οριοθετημένο σκέλος μόνο test fixture. Δεν αναλαμβάνεται ο παραγωγικός installer ούτε αλλάζει η υφιστάμενη ανάθεσή του.

CI11916/run47524005432:7680 PASS,1 FAIL,4 optional skips. Μόνη αποτυχία native CAPTURE company installation, backoffice-company-installation-postgres.test.js:144, PostgreSQL0A000 cached plan must not change result type. Πριν και μετά από επιβεβαιωμένο ADD COLUMN companyCapabilities, το test χρησιμοποιεί ίδιο prepared SELECT a.*. Η νέα περιγραφή αποτελέσματος συγκρούεται με pooled prepared statement. Δεν σχετίζεται με την αλλαγή Φύρας/Καταστροφής, της οποίας τα mounted tests πέρασαν.

ASSIGNED / NOT TESTED: μόνο στο συγκεκριμένο test θα χρησιμοποιηθεί σταθερό row_to_json(a) AS account και ρητά πεδία grant, με flatten για την ίδια αυστηρή σύγκριση παλιών πεδίων και χωριστό companyCapabilities=[]. Όλοι οι έλεγχοι πραγματικού backup/restore, authorization, idempotency, stocks, epochs, native reports και runtime παραμένουν. Καμία αλλαγή production source, schema, CI permissions, skips ή assertions αποδοχής. Απλό retry βάσει τύχης διαφορετικής σύνδεσης δεν επιλέγεται.

Μετά διόρθωση απαιτούνται πλήρες CI και κανονική εγκατάσταση. Τα1–7 του ν2 και τα πραγματικά LAB υπόλοιπα παραμένουν όπως στο Μέρος05. Καμία οικονομική ή stock πράξη δεν εκτελέστηκε.

## Υλοποίηση fixture — AWAITING FULL CI

Η ανάθεση δημοσιεύτηκε στο main με PR4504 /5fae8a7aa μετά docs CI11918 SUCCESS. Προστέθηκε σταθερή JSON προβολή λογαριασμού στο υπάρχον test, πριν και μετά από την πραγματική εγκατάσταση. Διατηρείται σύγκριση όλων των παλιών πεδίων/grants και χωριστό assertion για companyCapabilities=[]. Δεν παρακάμπτεται prepared-plan error με retry ή skip. Τοπικός native PostgreSQL δεν είναι διαθέσιμος, συνεπώς native proof παραμένει AWAITING FULL CI. Δεν αλλάζει κανένας παραγωγικός writer.
