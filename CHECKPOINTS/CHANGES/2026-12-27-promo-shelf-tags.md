# 27/12/2026 — Ταμπελάκια προσφορών από τις ετικέτες του POS

## Αιτία

Ο Χρήστος ζήτησε ταμπελάκια προσφοράς από την εκτύπωση ετικετών. Αφορμή ήταν οι προσφορές της Αθηναϊκής Ζυθοποιίας για τον Ιανουάριο 2027 σε Διαδόχου και ΔΡΑΚΟΥ.

## Αλλαγή (κεντρικά, όλα τα καταστήματα)

- Νέο `server/src/services/promo-shelf-tags.js`, μόνο ανάγνωση:
  - Διαβάζει τις ενεργές `PriceCatalogPromotion` του καταστήματος (μέσω `PriceCatalogPromotionStore`) που ισχύουν τώρα ή ξεκινούν μέσα σε 14 ημέρες.
  - Η τιμή προσφοράς υπολογίζεται από την τρέχουσα τιμή του καταστήματος, όπως στο POS: FIXED_PRICE, DISCOUNT_PERCENT ή DISCOUNT_AMOUNT. Το GIFT δίνει «X+Y ΔΩΡΟ».
- `GET /api/shelf-labels/stores/:storeId/promotions`:
  - Ίδια πρόσβαση με το pending: ιδιοκτήτης ή υπεύθυνος, το POS του ίδιου καταστήματος, προσωπικό με `products.print` (`shared/backoffice-staff.mjs`).
  - Δεν απαιτεί Price Checker.
- Client:
  - Νέο `client/src/utils/promo-tag.js`, που τυπώνει HTML στο μέγεθος των ρυθμίσεων ετικέτας.
  - Στο `PosShelfLabelBatch.jsx` μπαίνει κουμπί «Ταμπελάκια προσφορών», με επιλογή ανά προσφορά και έως 50 ταμπελάκια ανά εκτύπωση.
- Καμία εγγραφή στη βάση και κανένα νέο table.

## Έλεγχοι

- `server/test/promo-shelf-tags.test.js`: υπολογισμός ανά τύπο και scope της ερώτησης.
- `server/test/promo-shelf-tags-route.test.js`: το POS του ίδιου καταστήματος παίρνει δεδομένα, άλλο κατάστημα παίρνει 403, χωρίς Price Checker.
- Read-only ερώτηση στην παραγωγή για τη Διαδόχου: 5 ταμπελάκια (ΑΛΦΑ 2,10→1,70, HEINEKEN 1,70→1,30, FISCHER 2,60→2,10, ΑΛΦΑ ΧΩΡΙΣ 1,40→1,05, ΛΕΜΟΝΙ 1,20→0,90).
- Προεπισκόπηση σε headless Chrome 60×38mm.

## PDF

`docs/manual/promotions/MyWorkStation_Odigies_Tampelakia_Prosforon_2026-12-27.pdf`
