# Price Compliance Module — #4546

Status: OPEN / draft PR #4547. The initial standalone rules passed six local Node tests on 2026-12-06. BackOffice, store entitlement, PDF delivery and LAB acceptance are pending.

## Commercial terms
150 EUR net, one-time, no recurring charge. At 24% VAT: 36 EUR tax, 186 EUR gross. Existing module catalog, entitlement and billing; idempotent purchases; store scope and Enterprise treatment pending explicit decision. The existing Price Checker is the BackOffice entry point for the combined feature; its scanner and label workflows are reused.

## Ενιαίο Price Checker στο BackOffice

Το Price Checker, ο έλεγχος τιμών και καρτελακίων, οι τιμοκατάλογοι ψυγείων και η πρόσβαση στον επίσημο κανονισμό εμφανίζονται μαζί στην υπάρχουσα ενότητα Price Checker. Η μία εμπορική τιμή που έχει συμφωνηθεί για την ενιαία λειτουργία είναι 150 € πλέον ΦΠΑ εφάπαξ. Η μεταχείριση των ήδη ενεργών αδειών και του Enterprise θα καθοριστεί πριν από αλλαγές αδειοδότησης ή χρεώσεις.

Για κάθε ψυγείο, ο χειριστής συνδέεται από QR για να σαρώσει τα barcode των προϊόντων ή ξεκινά από φωτογραφία του ψυγείου. Επιβεβαιώνει τις αντιστοιχίσεις πριν την εκτύπωση. Από τα επιβεβαιωμένα προϊόντα δημιουργείται μικρός, ευανάγνωστος τιμοκατάλογος για το τζάμι (πρότυπο Α6), με την ενεργή λιανική του επιλεγμένου καταστήματος, ΦΠΑ και τιμή μονάδας όπου απαιτείται. Αλλαγή ενεργής τιμής θέτει τον αντίστοιχο κατάλογο σε εκκρεμότητα επανεκτύπωσης. Η ανάγνωση φωτογραφίας και η εκτύπωση καταλόγου εκκρεμούν ως υλοποίηση και αποδοχή LAB.

## Official regulation and customer handover
- Official current rules: https://gge.mindev.gov.gr/tomeas-emporiou/kanones-dieppy/
- Official legal framework: https://gge.mindev.gov.gr/tomeas-emporiou/thesmiko-plaisio-organomeno-emporio/
- Price-display references checked 2026-12-06: Y.A. 91354/2017 (B 2983), Article 2 as amended, and Y.A. 35952/2023 (B 2542/18.04.2023), which added Articles 2A–2E. Verify the current version before release. For announced reductions, see the [Ministry’s 2025 code](https://gge.mindev.gov.gr/tomeas-emporiou/thesmiko-plaisio-organomeno-emporio/), Y.A. 19138/2025 (B 1140).
- Provide official regulation PDF/source link plus clearly separate practical Greek guide, accessible in module and included at activation. Record source/date/version. Never claim official certification or substitute guide for law.

## Rule requirements
Articles 2 and 2A–2C and applicable unit measurement provisions: gross retail price, product name, unit price when required, bold prices with unit price font at least 70% of retail price in applicable packaged goods labels. Unit price exceptions for kiosks, shops under 50 m² not selling bakery products, specific food/product thresholds and other statutory exceptions. Unknown shop area or item data must remain unresolved. Price checker does not generally replace shelf labels; specific frozen variable-weight exception has barcode, distance and signage conditions. Above 300 m² check required device count. Separate rules for promotions and regulated prices; review legal edge cases before release.

## Οδηγός καταστήματος — κείμενο για το PDF

| Σημείο ελέγχου | Τι ελέγχει ο υπεύθυνος |
| --- | --- |
| Τιμή στο προϊόν ή στο ράφι | Ευδιάκριτη ονομασία και τελική τιμή με ΦΠΑ, πάνω ή δίπλα στο προϊόν. Για τα συσκευασμένα προϊόντα, η τιμή ανά μονάδα αναγράφεται όπου απαιτείται. Οι τιμές εμφανίζονται έντονα και η τιμή μονάδας έχει μέγεθος τουλάχιστον 70% της τιμής συσκευασίας. Άρθρα 2Α–2Β. |
| Περίπτερο ή μικρό κατάστημα | Περίπτερα και καταστήματα λιανικής κάτω από 50 τ.μ. που δεν πωλούν προϊόντα αρτοποιίας εξαιρούνται από την αναγραφή τιμής ανά μονάδα για συσκευασμένα προϊόντα. Η υποχρέωση αναγραφής τελικής τιμής ισχύει. Άρθρο 2Β παρ. 1 και 6. |
| Price Checker και ταμείο | Ο πελάτης πρέπει να μπορεί να χρησιμοποιήσει το Price Checker πριν από το ταμείο. Σε καταστήματα άνω των 300 τ.μ. απαιτείται τουλάχιστον μία συσκευή ανά 300 τ.μ. Σύγκρινε λιανική τιμή σε καρτελάκι, Price Checker και POS, και ανανέωσε το καρτελάκι όταν αλλάζει η ενεργή τιμή. Άρθρο 2 παρ. 6 και άρθρο 2Β παρ. 8–9. |
| Κατεψυγμένα μεταβλητού βάρους | Η εξαίρεση από την αναγραφή τιμής ανά συσκευασία προϋποθέτει barcode αναγνώσιμο από Price Checker έως 10 μ. από το σημείο έκθεσης και ευμεγέθη πινακίδα στην κατάψυξη με ονομασία και τιμή μονάδας. Άρθρο 2Β παρ. 7. |

Παράδειγμα. Το καρτελάκι για συσκευασία 500 g με τελική τιμή 2,50 € δείχνει και 5,00 €/kg όπου απαιτείται. Μετά από αλλαγή τιμής, ο υπεύθυνος εκτυπώνει το νέο καρτελάκι, το τοποθετεί δίπλα στο προϊόν και συγκρίνει την τιμή με το POS και το Price Checker.

### Κυρώσεις και πηγή

- Άρθρο 2 παρ. 14 περ. Ε. 2.000 € για έλλειψη συστήματος ελέγχου τιμών ή άλλου πρόσφορου ηλεκτρονικού μέσου όπου απαιτείται από την παρ. 6.
- Άρθρο 2Ε. 1.000 € ανά κωδικό για παραβάσεις των άρθρων 2Α–2Δ, με συνολικό ανώτατο όριο ανά κατάστημα και έλεγχο 3.000 €, 10.000 €, 20.000 € ή 30.000 €, ανάλογα με τον συνολικό κύκλο εργασιών της επιχείρησης.
- [Επίσημοι Κανόνες ΔΙ.Ε.Π.Π.Υ.](https://gge.mindev.gov.gr/tomeas-emporiou/kanones-dieppy/)

## Delivery sequence
1. Inventory source paths, existing billing and price/label pipelines; coordinate active label and scanner work.
2. Implement versioned rules, store policy and label state, central price change queue, permissions and audit.
3. Native BackOffice module UI, POS notifications, batch print and physical confirmation, current price checker integration, regulation download and guide.
4. Billing catalog and server entitlement; no real charge in LAB.
5. CI, exact release and LAB acceptance, role/store isolation, no regression or duplicate charges. No final PASS before actual LAB acceptance.
