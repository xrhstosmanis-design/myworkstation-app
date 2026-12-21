## 21/12/2026 — Λίστα ιδιοκτήτη §7 (μέρος α): το «πιθανό διπλό POS/myDATA» λέει ΠΟΙΟ παραστατικό · CODE / AWAITING CI

Owner: σελίδα Claude (λίστα ιδιοκτήτη 21/12 02:29, ενότητα 7). Branch `fix/invoice-duplicate-message-details-20261221`.

### Αλλαγή (μόνο μήνυμα, χωρίς αλλαγή στον έλεγχο)

Στο `lib/invoice-line-evidence.js` (`assertNoLineEvidenceDuplicate`), το 409 `INVOICE_LINE_IDENTITY_REVIEW` αναφέρει πλέον ποιο παραστατικό θεωρείται διπλό. Παράδειγμα: «…Θεωρείται διπλό με το myDATA 01 170687 της 18/12/2026 (245,60 €), ΜΑΡΚ …». Το error object κρατά επίσης `duplicate {mydataDocumentId, mark, series, documentNumber, issueDate, totalGross, linkedOrderId, currentOrderId}`.

Η συνθήκη του ελέγχου, το status και ο κωδικός δεν αλλάζουν. Καμία κίνηση αποθήκης, καμία αλλαγή στην οριστικοποίηση.

### Δεν περιλαμβάνεται (§7 μέρος β)

Το `confirmNotDuplicate=true` με αιτιολογία παρακάμπτει την προστασία οριστικοποίησης. Είναι ροή τιμολογίων/Gate 3 και θα γίνει χωριστά, με τη σύμφωνη γνώμη της σελίδας τιμολογίων και δοκιμή LAB.

### Tests

`invoice-duplicate-label.test.js` (μορφή ετικέτας, κενός αριθμός). Τοπικά 1/1.
