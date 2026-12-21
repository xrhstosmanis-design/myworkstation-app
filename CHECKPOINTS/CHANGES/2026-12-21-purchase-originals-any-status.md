# 2026-12-21 — Πρωτότυπα τιμολογίου σε κάθε κατάσταση (λίστα ιδιοκτήτη §8 PDF / §10)

- Νέο native `GET /api/purchase-orders/:orderId/originals?storeId=` (`routes/purchase-order-originals.js`, μόνο ανάγνωση):
  φωτογραφίες/σελίδες AI Reader του παραστατικού + PDF myDATA της θυρίδας, για πρόχειρο, οριστικό, τιμολογημένο, αρχειοθετημένο.
  Έως 6 αρχεία / 12 MB. Ιδιοκτήτης/Διαχειριστής/Υπεύθυνος (όχι Προσωπικό/POS). Module INVENTORY.
- Claude `mws_invoice_originals`: αν το υπάρχον «πρωτότυπα προχείρου POS» δεν δίνει αποτέλεσμα (404/409), χρησιμοποιεί τη νέα διαδρομή·
  έτσι διαβάζονται και οριστικά/τιμολογημένα, και το PDF myDATA όταν λείπουν φωτογραφίες.
- Δεν αλλάζει το υπάρχον `invoice-assistant/source`.

Έλεγχος: `test/claude-workstation-originals.test.js` (τοπικά PASS). LAB: εκκρεμεί. CI PASS ≠ LAB PASS.
