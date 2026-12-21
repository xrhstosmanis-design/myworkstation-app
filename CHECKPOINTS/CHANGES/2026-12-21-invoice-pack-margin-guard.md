# 21/12/2026 — PACK-REPAIR-01 · Πρόληψη: συσκευασία από την περιγραφή και ισχυρότερος έλεγχος margin · AWAITING CI

Αιτία: 145 γραμμές αγορών είχαν κούτα καταχωρημένη ως 1 τεμάχιο. Οι 144 εγκρίθηκαν πριν από την προειδοποίηση αρνητικού margin (29/11). Η 1 μετά (Λυκόβρυση 17/12, ΚΟΤΟΠΙΤΑ 6ΤΜΧ) πέρασε επειδή το νέο είδος δεν είχε λιανική, οπότε δεν υπήρχε σύγκριση.

Αλλαγές:
- `shared/product-margin-warnings.mjs`: `invoicePackHint` διαβάζει συντηρητικά «x24», «24Χ330ML», «1x6», «6ΤΜΧ», «12 ΤΕΜ», «6P», «3*190G» (όχι «5+1», «100s», «3*190 2%»). Οι γραμμές αρνητικού margin σε 1 τεμάχιο παίρνουν `packHint`. Νέα `invoiceCostJumpWarnings`: είδος χωρίς λιανική με κόστος τεμαχίου ≥2,5× της τελευταίας εγκεκριμένης αγοράς στο ίδιο κατάστημα. Νέα `invoicePackHintWarnings`: χωρίς λιανική και χωρίς ιστορικό, μόνο ένδειξη «ΠΡΟΣ ΕΛΕΓΧΟ».
- `purchase-orders.js` (detail): `previousPieceCost` με ένα read-only SELECT μόνο για είδη χωρίς λιανική. Επιστρέφει `costJumpWarnings` και `packHintWarnings`.
- `client/src/lib/invoice-margin-warnings.js`: η ειδοποίηση δείχνει «ΠΡΟΣ ΕΛΕΓΧΟ: μοιάζει συσκευασία των N». Σε NEW παραγγελία προτείνει διόρθωση με ένα OK (PATCH μόνο των γραμμών με ένδειξη, ανανέωση, χωρίς οριστικοποίηση). Αν η διόρθωση απορριφθεί και υπάρχει ένδειξη κόστους, χρειάζεται να γραφτεί «ΣΩΣΤΟ».
- `AiReaderPanel.jsx`: ίδια υποχρεωτική λέξη για γραμμές με ένδειξη συσκευασίας.

Δοκιμές: `invoice-pack-margin-guard.test.js` (νέο), `negative-margin-invoice-ui`, `negative-margin-ai-ui`, `mydata-printed-economics-ui` (ενημέρωση context του VM).
- Ανανέωση source hash του `purchase-orders.js` στο company compatibility packet.
