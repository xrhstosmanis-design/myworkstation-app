# 31/12/2026 — Claude: PUT για τον κανόνα συνοδευτικού κατηγορίας

Πρόβλημα: το `mws_confirm` του `mws_prepare_category_companion` αποτύγχανε πάντα, γιατί ο native client επιτρέπει PUT μόνο σε λίστα διαδρομών και η `/api/owner-products/category-companion` έλειπε. Βρέθηκε στο ΔΡΑΚΟΥ, όταν ο κανόνας ΚΑΡΤΕΣ → ΠΑΡΟΧΗ έπρεπε να μεταφερθεί στη νέα κατηγορία «Κάρτες και υπηρεσίες».

Αλλαγή: προστέθηκε η διαδρομή στο `PUT_ALLOWED` του `server/src/integrations/claude-workstation/native-client.js`. Ο native έλεγχος (Ιδιοκτήτης/Super Admin, module INVENTORY) αποφασίζει όπως πριν.

Τεστ: `server/test/claude-workstation-native-put-companion.test.js` (PASS τοπικά).
