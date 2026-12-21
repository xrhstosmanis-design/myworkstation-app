# 2026-12-21 — Claude: νέος προμηθευτής από ΑΦΜ (λίστα ιδιοκτήτη §4, μέρος α)

## Τι αλλάζει
- Νέο `server/src/integrations/claude-workstation/supplier-tools.js`: `mws_prepare_new_supplier` → confirm `NEW_SUPPLIER`.
- Στοιχεία από το native `GET /api/commerce/vat-lookup` (ΑΑΔΕ `official=1`, αλλιώς VIES όταν η ΑΑΔΕ δεν έχει ρυθμιστεί).
- Αν υπάρχει ενεργός προμηθευτής με το ίδιο ΑΦΜ (`localOnly=1`), επιστρέφεται ο υπάρχων και δεν ετοιμάζεται τίποτα·
  ο ίδιος έλεγχος ξανατρέχει αμέσως πριν από το native `POST /api/commerce/suppliers` (όπως η οθόνη «Νέα εγγραφή προμηθευτή»).
- Μόνο Ιδιοκτήτης/Super Admin. Native κώδικας δεν αλλάζει.

## Δεν περιλαμβάνεται
Συγχώνευση προμηθευτών (§4β): δεν υπάρχει native διαδρομή· χρειάζεται ξεχωριστό σχέδιο.

## Έλεγχος
`test/claude-workstation-suppliers.test.js` (τοπικά PASS). LAB: εκκρεμεί. CI PASS ≠ LAB PASS.
