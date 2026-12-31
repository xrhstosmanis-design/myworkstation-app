# POS-VOICE-QUANTITY-01 — φωνητική ποσότητα γραμμής καλαθιού στο POS (31/12/2026)

Owner: /root · branch `feat/pos-voice-quantity-20261231` · Status: AWAITING LAB (CI pending, LAB NOT TESTED).

Scope: μικρόφωνο δίπλα στο «−/ποσότητα/+» κάθε γραμμής του καλαθιού (`StorePosPanel.jsx`). Ο χειριστής λέει αριθμό (1–99, ψηφία ή ελληνικές λέξεις) και η ποσότητα αλλάζει μέσω της υπάρχουσας `qty()`, άρα ισχύουν τα ίδια όρια αποθέματος, έλεγχοι set-προϊόντων, audit και σύνολα. Χωρίς αυτόματη υποβολή.

Changed: `client/src/components/store/StorePosPanel.jsx`, `client/src/components/voice/spoken-quantity.js` (νέο), `server/test/spoken-quantity.test.js` (νέο).

Not changed: πληρωμές, απόθεμα, fiscal, server, auth.

Local tests: spoken-quantity 2/2 μαζί με voice και layout: 14/14 PASS. Build: PASS.

LAB acceptance (NOT TESTED): σε Chrome, επιλέγω είδος, πατώ μικρόφωνο της γραμμής, λέω «τρία»: η ποσότητα γίνεται 3 και καταγράφεται στο audit «CART_QTY_CHANGE». Μη αναγνωρισμένη φράση δείχνει μήνυμα χωρίς αλλαγή. Πριν/μετά: τιμή γραμμής και σύνολο καλαθιού.

## Ανατροφοδότηση φωνής ποσότητας (31/12/2026)
- Στη δοκιμή, η φωνή έμπαινε στο πεδίο αναζήτησης και δεν υπήρχε ένδειξη. Προστέθηκε γραμμή «Φωνή ποσότητας: άκουσα «…» → n» πάνω από τη λίστα του καλαθιού, ώστε να φαίνεται τι άκουσε η εφαρμογή.
- LAB: NOT TESTED.
- Η φωνή στην αναζήτηση έβαζε κενά ανάμεσα στα ψηφία (π.χ. «520 12 43 55 82»), και το barcode δεν ταίριαζε. Όταν η φράση είναι μόνο ψηφία, τα κενά αφαιρούνται πριν μπει στο πεδίο. LAB: NOT TESTED.
