# 2026-12-21 — Ορισμός αντιστοιχίσεων κωδικών προμηθευτή (λίστα ιδιοκτήτη §6)

## Τι αλλάζει
- Νέο native `POST /api/commerce/supplier-item-mappings/set` (`server/src/routes/supplier-item-mapping-set.js`, mount στο `index.js`
  πριν από το router της αναζήτησης ΑΦΜ): έως 100 αντιστοιχίσεις «κωδικός προμηθευτή → είδος» (+ τεμάχια ανά μονάδα).
  Ίδιος πίνακας `SupplierProductMapping` και ίδια κανονικοποίηση κωδικού με την έγκριση τιμολογίου. Advisory lock ανά εταιρεία,
  μία συναλλαγή, audit `SUPPLIER_ITEM_MAPPING_SET` με το προηγούμενο είδος. Ρόλοι SUPER_ADMIN/OWNER/ADMIN/MANAGER· όχι staff/POS.
- Claude: `mws_prepare_set_supplier_mappings` (δείχνει την τρέχουσα αντιστοίχιση, παραλείπει τις ίδιες) → confirm `SET_SUPPLIER_MAPPINGS`.

## Δεν αλλάζει
Τιμολόγια, απόθεμα, τιμές, `SupplierProductLink` (κωδικοί στην καρτέλα είδους), αρχεία με hash.

## Έλεγχος
`test/supplier-item-mapping-set.test.js`, `test/claude-workstation-mappings.test.js` (τοπικά PASS). LAB: εκκρεμεί. CI PASS ≠ LAB PASS.
