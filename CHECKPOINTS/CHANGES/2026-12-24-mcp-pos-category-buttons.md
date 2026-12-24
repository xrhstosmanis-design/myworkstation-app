# 24/12/2026 — Claude (MCP): κουμπί κατηγορίας POS με υποκατηγορίες

**Κατάσταση:** AWAITING CI · LAB/USER NOT TESTED · ASSIGNED Claude · branch `feat/mcp-pos-category-buttons-20261224`

## Αίτημα
Ιδιοκτήτης (24/12/2026, Αχαρνών 309): κουμπί «ΕΙΣΙΤΗΡΙΑ» στο POS με δύο υποκατηγορίες, «ΟΛΟΚΛΗΡΑ» και «ΜΕΙΩΜΕΝΑ», να το στήσει ο Claude από τη σύνδεση MCP («Με αλλαγή στον κώδικα»), κεντρικά για όλα τα καταστήματα.

## Αλλαγή
- Νέο εργαλείο `mws_prepare_pos_category_buttons` (`server/src/integrations/claude-workstation/pos-button-tools.js`) + ενέργεια επιβεβαίωσης `POS_CATEGORY_BUTTONS` μέσω `mws_confirm`.
  - Ίδια μορφή με τη «Ρύθμιση πλήκτρων» του POS (`children` + `::MWSCHILD::` στο `categoryName`), έως 12 υποκατηγορίες × 40 προϊόντα.
  - Ίδια ονομασία → αντικατάσταση στη θέση του (κρατά id/χρώμα)· αλλιώς πρώτη κενή θέση· αλλιώς νέα θέση έως 20.
  - Μόνο Ιδιοκτήτης/Super Admin· προϊόντα πρέπει να είναι ενεργά στο POS του καταστήματος.
- `PUT /api/store-pos/stores/:storeId/layout`: προαιρετικό `expectedVersion` (optimistic lock, 409 αν άλλαξε η διάταξη). Χωρίς το πεδίο η συμπεριφορά μένει ίδια.
- Native client: PUT επιτρέπεται και στο `/api/store-pos/stores/:id/layout`.

## Προστατεύονται
Τα υπόλοιπα πλήκτρα, τα γρήγορα πλήκτρα, το `audienceSettings`, οι τιμές και το απόθεμα δεν αλλάζουν. Ο έλεγχος δικαιώματος `editPosButtons` του route μένει ίδιος. Ο επεξεργαστής POS συνεχίζει χωρίς `expectedVersion`.

## Έλεγχοι
- `server/test/claude-workstation-pos-buttons.test.js` 3/3 τοπικά (προεπισκόπηση χωρίς εγγραφή, μορφή υποκατηγοριών, αντικατάσταση ίδιου ονόματος, άρνηση άγνωστων προϊόντων/STAFF/>12, άρνηση όταν άλλαξε η διάταξη, επανάληψη confirm χωρίς δεύτερο PUT).
- Archive MCP tests 4/4. Το SQL fingerprint του `store-pos-catalog.js` (`backoffice-staff-final-passive.test.js`) ενημερώθηκε σκόπιμα για τη νέα συνθήκη `WHERE ... version`. Τα tests με express/zod/pdfkit δεν τρέχουν τοπικά (λείπουν πακέτα), θα τρέξουν στο CI.

## LAB/USER
NOT TESTED. Κριτήριο: στην Αχαρνών 309 εμφανίζεται το «ΕΙΣΙΤΗΡΙΑ» με ΟΛΟΚΛΗΡΑ/ΜΕΙΩΜΕΝΑ και τα σωστά εισιτήρια μετά την ανανέωση του POS, χωρίς αλλαγή στα άλλα πλήκτρα.
