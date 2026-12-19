## 19/12/2026 — CLAUDE-MWS-01 · Φάση 3α: mws_sales_report (σύγκριση), mws_inventory_report, διόρθωση ειδοποίησης τερματικών · CODE / AWAITING CI

Owner: σελίδα Claude. Branch `feat/claude-workstation-phase3-20261219`.

### Παρατήρηση στην παραγωγή (19/12 23:12, `mws_store_health` all, Super Admin)

Τα 12 καταστήματα διαβάστηκαν. Η Δράκου δίνει σωστά `ZERO_SALES_UNUSUAL` (τελευταία πώληση 17/12). Το `DEVICE_OFFLINE` όμως βγήκε σε 14 τερματικά: η native ένδειξη θεωρεί offline κάθε τερματικό χωρίς αναφορά για 2′. Η Αχαρνών είχε 534 πωλήσεις και τελευταία αναφορά πριν από 8′, ενώ τερματικά που δεν ενεργοποιήθηκαν ποτέ (lastSeen κενό) εμφανίζονταν επίσης ως offline. **FAIL κανόνα → διόρθωση:** ειδοποίηση μόνο μετά από ≥60′ σιωπής, καμία για τερματικά που δεν ενεργοποιήθηκαν ποτέ (εμφανίζονται με `neverActivated`), MEDIUM όταν υπάρχουν πωλήσεις τις τελευταίες 3 ώρες, αλλιώς HIGH.

### Νέα εργαλεία (μόνο native «Αναλυτικές αναφορές», `/api/reports/*`)

- `mws_sales_report`: `/api/reports/sales-analysis` με προαιρετικό `compareTo` = `previous_period` | `same_weekday_last_week` | `last_year`. Οι ημερομηνίες σύγκρισης υπολογίζονται και περνούν ως native `compareFrom/compareTo`. Ρόλοι όπως η native διαδρομή: Super Admin, Ιδιοκτήτης, Admin, Manager.
- `mws_inventory_report`: `report` = `stock_analysis` | `movements` | `destructions` | `price_changes` | `stocktakes` | `dispatch_notes` | `documents`. Κοινά φίλτρα from/to/storeId/q, module ΑΠΟΘΗΚΗ (INVENTORY) όπως η native.
- Λίστες >200 γραμμών κόβονται **ρητά** (`truncated`, `total`, `shown`). Όριο native απάντησης 6 MB.

### Εκκρεμεί από τη φάση 3

Έξοδα (6, μέχρι τότε από τις βάρδιες), myDATA (10), online παραγγελίες (11), υπόλοιπα προμηθευτών (13) και τράπεζα (16). Η native `bank-ledger` γράφει (`syncVirtualBankInflows`) όταν ανοίγει, γι' αυτό δεν εκτίθεται ως εργαλείο ανάγνωσης χωρίς απόφαση.

### Tests

`claude-workstation-reports.test.js` (4: σύγκριση περιόδων, κοπή λιστών, χαρτογράφηση διαδρομών, περίπτωση Αχαρνών 8′), `phase2` ενημερωμένο. Σύνολο: 33 PASS τοπικά. Το http test τρέχει στο CI.
