# POS-VOICE-QUANTITY-01 — φωνητική ποσότητα γραμμής καλαθιού στο POS (31/12/2026)

Owner: /root · branch `feat/pos-voice-quantity-20261231` · Status: AWAITING LAB (CI pending, LAB NOT TESTED).

Scope: μικρόφωνο δίπλα στο «−/ποσότητα/+» κάθε γραμμής του καλαθιού (`StorePosPanel.jsx`). Ο χειριστής λέει αριθμό (1–99, ψηφία ή ελληνικές λέξεις) και η ποσότητα αλλάζει μέσω της υπάρχουσας `qty()`, άρα ισχύουν τα ίδια όρια αποθέματος, έλεγχοι set-προϊόντων, audit και σύνολα. Χωρίς αυτόματη υποβολή.

Changed: `client/src/components/store/StorePosPanel.jsx`, `client/src/components/voice/spoken-quantity.js` (νέο), `server/test/spoken-quantity.test.js` (νέο).

Not changed: πληρωμές, απόθεμα, fiscal, server, auth.

Local tests: spoken-quantity 2/2 μαζί με voice και layout: 14/14 PASS. Build: PASS.

LAB acceptance (NOT TESTED): σε Chrome, επιλέγω είδος, πατώ μικρόφωνο της γραμμής, λέω «τρία»: η ποσότητα γίνεται 3 και καταγράφεται στο audit «CART_QTY_CHANGE». Μη αναγνωρισμένη φράση δείχνει μήνυμα χωρίς αλλαγή. Πριν/μετά: τιμή γραμμής και σύνολο καλαθιού.

## Δοκιμή LAB σε κινητό (31/12/2026)
- Η φωνητική αναζήτηση προϊόντος δούλεψε σε Chrome κινητού (το όνομα μπήκε στο πεδίο).
- Η φωνητική ποσότητα δεν ήταν ορατή: το κουμπί ήταν μόνο εικονίδιο, 15px, μέσα στη γραμμή ποσότητας. Διόρθωση: ετικέτα «Φωνή» και ορατό κουμπί στη γραμμή ποσότητας. LAB ξανά: NOT TESTED.
