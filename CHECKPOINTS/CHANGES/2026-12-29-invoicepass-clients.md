# InvoicePass: πελάτες χωρίς κατάστημα στο MyWorkStation

Εντολή ιδιοκτήτη 29/12/2026: το MyWorkStation να μη γεμίζει με καταστήματα που δεν το χρησιμοποιούν και δεν πληρώνουν. Ο κωδικός σύνδεσης να βγαίνει αλλιώς.

- Νέος πίνακας `InvoicePassClient` (όνομα, ΑΦΜ, ενεργός). Δημιουργείται στην πρώτη χρήση, δηλωμένος στον έλεγχο εκκίνησης. Δεν γράφει στους πίνακες `Store` και `Company`.
- Μόνο ο Super Admin ανοίγει, κλείνει και βλέπει πελάτες. Ο κωδικός σύνδεσης, οι παρτίδες και τα διαβάσματα δουλεύουν όπως στα καταστήματα.
- Διακοπή συνδρομής: το πρόγραμμα δεν παίρνει και δεν ξεκινά τίποτα. Δέχεται μόνο το αποτέλεσμα όσων έτρεχαν. Με το ξανάνοιγμα ισχύει η ίδια σύνδεση.
- Εργαλεία Claude: `mws_invoicepass_overview` χωρίς `storeId`, και `addClient`, `closeClient`, `openClient` στο `mws_prepare_invoicepass`.

Κατάσταση: CODE / AWAITING CI · LAB NOT TESTED.

Έλεγχοι: `invoice-pass-postgres.test.js`, `claude-workstation-invoice-pass.test.js`, `pos-cash-paper-price-checker-compatibility*.test.js`.
