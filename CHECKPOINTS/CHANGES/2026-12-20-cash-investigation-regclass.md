# 20/12/2026 — «Ανάλυση παράδοσης και χειρόγραφων»: σφάλμα regclass · AWAITING USER PASS

## USER FAIL (Δράκου, 20/12 10:58)
BackOffice → Έλεγχος Ταμείων → βάρδια 17/12 → «Ανάλυση παράδοσης και χειρόγραφων»:
`Invalid prisma.$queryRaw() invocation … Failed to deserialize column of type 'regclass'`.

## Αιτία
`existingAuditTables()` στο `server/src/routes/cash-control.js` επέστρεφε τρεις στήλες `to_regclass(...)`
χωρίς μετατροπή. Το Prisma δεν διαβάζει τύπο `regclass`, οπότε το `GET /api/cash/sessions/:id/investigation`
αποτύγχανε για κάθε βάρδια. Τα tests του route χρησιμοποιούν mock της συνάρτησης, γι' αυτό δεν φάνηκε.

## Αλλαγή
`to_regclass(...)::text`, όπως ήδη γίνεται στα υπόλοιπα σημεία του server και όπως ήδη το διορθώνει η παράκαμψη της πρόσβασης προσωπικού (`backoffice-staff-cash-barcode.js`) μόνο για εκείνη τη διαδρομή. Οι καλούντες ελέγχουν μόνο αν
η τιμή υπάρχει, άρα η συμπεριφορά μένει ίδια. Δεν αλλάζει ποσά, ελέγχους, δικαιώματα ή δεδομένα.

## Έλεγχοι
`server/test/cash-audit-tables-regclass.test.js`: η συνάρτηση επιστρέφει text, και κανένα raw SELECT του server
δεν επιστρέφει γυμνό `to_regclass`. FAIL χωρίς τη διόρθωση, PASS με αυτήν.

## Κριτήριο USER PASS
Μετά το deploy, «Ανάλυση παράδοσης και χειρόγραφων» στη βάρδια 17/12 της Δράκου ανοίγει χωρίς σφάλμα.
