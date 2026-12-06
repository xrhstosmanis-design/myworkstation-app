# Νέες ιδέες ν2 — Μέρος28 — Διόρθωση πλοήγησης AWAITING LAB

Συνέχεια [Μέρους27](2026-12-06-new-ideas-v2-27-navigation-claim.md), ίδιος owner/root και branch fix/new-ideas-v2-commerce-navigation-20261206. Claim4544/head afbe7e6535478019497842f6dc50d827c5b7e07a, docsCI12032/run47666104027 SUCCESS, merged003800e3038310c0eaec2a71f5cb7b2f18546295 πριν source. Διατηρήθηκε main29a6052 και η νέα επιλογή προμηθευτή4532.

## Μία αιτιακή αλλαγή

Το bindNative της ενότητας Παραγγελιών χρησιμοποιεί έναν capture listener στο συγκεκριμένο commerce module strip. Η επιλογή οποιουδήποτε άλλου κουμπιού στο ίδιο strip, συμπεριλαμβανομένου μεταγενέστερου κουμπιού Προμηθευτών και nested icon, εκτελεί την υφιστάμενη deactivate πριν από τον native handler. Το ίδιο κουμπί Παραγγελιών εξαιρείται, η επαναδέσμευση του strip αποτρέπεται. Δεν επεκτείνονται δικαιώματα, δεν αλλάζει το bootstrap, το stock, το posting, τα API, τα φίλτρα, η πρόταση4532 ή το label logic.

## Τοπικά τεκμήρια Node20.20.2

Νέο πραγματικό integration server/test/commerce-orders-suppliers-navigation.test.js: εκτελεί τα δύο production installers και τις ακριβείς entry guards/σειρά σε JSDOM, με το PDF renderer ρητά throw-on-call εκτός scope και transport πλήρως isolated. Πριν τη source αλλαγή απέτυχαν και οι δύο περιπτώσεις OWNER/SUPER_ADMIN στην ίδια ουσιαστική assertion supplier-control-suite must be visible. Μετά πέρασαν και οι δύο, με τέσσερις αμφίδρομες μεταβάσεις, nested icon, επανεκτέλεση entry guards, έναν report load ανά click, μεταγενέστερο native control, αμετάβλητο επιλεγμένο LAB και δεύτερο hub ως control. Δεν καλείται πραγματικό backend/provider. Το υπάρχον fast-recover POST προσομοιώνεται χωριστά και δεν παρουσιάζεται ως GET.

Batches:26 PASS/0 FAIL/0 SKIP για νέα πλοήγηση, refresh, visibility, supplier financial tabs, POS proposal UI/controls. Άλλο batch31 PASS/0 FAIL/0 SKIP για actual selected-store direct invoice entry/boundaries, reopen UI και POS purchase-orders UI. Το refresh fixture έλαβε μόνο τις πραγματικές ιδιότητες dataset/addEventListener του strip, χωρίς αλλαγή assertions. Το νέο integration καλύπτει την πραγματική DOM συμπεριφορά.

Η αρχική προσπάθεια ελέγχου controls χρειάστηκε Prisma client generation μετά από npm install --ignore-scripts. Το generation έγινε τοπικά χωρίς DB/migration/seed και επανέλεγχος26/26 πέτυχε. Το Work-compatible build με Node20 πέρασε14,59sec και TABLE_SERVICE bundle check. Η αρχική PDF-worker bundling ασυμβατότητα του harness λύθηκε με τον ίδιο throw-on-call renderer fixture που χρησιμοποιεί το υπάρχον mounted test, χωρίς αλλαγή navigation code ή production PDF.

## Κατάσταση

Local τεχνικοί έλεγχοι PASS. Full source/main CI, κανονικό exact guarded release και hosted read-only LAB acceptance εκκρεμούν. Δεν δίνεται ακόμη functional PASS ούτε αλλάζει το manual/PDF. Τα ήδη τιμολογημένα01/02 και τα προηγούμενα scoped labels PASS δεν επαναλαμβάνονται. Η τελική δοκιμή θα είναι μόνο πλοήγηση Suppliers→Orders→Suppliers σε φρέσκια σωστή LAB σύνδεση, με before/after ίδιων στοιχείων και χωρίς ανάγκη reload. Άλλες επτά εργασίες/φυσικός εκτυπωτής παραμένουν χωριστές.

## Προστασία απενεργοποιημένου κουμπιού στο ίδιο bounded fix

Κατά τον έλεγχο της capture αποχώρησης εντοπίστηκε ότι nested icon σε disabled button μπορεί να στείλει bubbling click, ενώ ο native handler δεν εκτελείται. Το ίδιο πραγματικό integration απέτυχε και για τους δύο ρόλους όταν προστέθηκε η assertion διατήρησης του PO panel. Προστέθηκε μόνο έλεγχος !button.disabled στην ίδια συνθήκη αποχώρησης. Disabled nested click και κενό strip click τώρα κρατούν τον τρέχοντα πίνακα χωρίς αίτηση. Το επόμενο ενεργό late button συνεχίζει να αποχωρεί κανονικά.

Final targeted navigation/refresh:10 PASS/0 FAIL/0 SKIP με Node20. Το αρχικό be32c449/PR CI12034/run47666659160 είναι superseded από αυτή την οριοθετημένη προστασία, όχι αποδοχή της τελικής έκδοσης. Χρειάζεται το CI του τελικού head, main και exact install πριν LAB. Τα προηγούμενα local batches είναι τεκμήρια των αναφερόμενων εκτελέσεων, όχι δήλωση πλήρους hosted PASS.
