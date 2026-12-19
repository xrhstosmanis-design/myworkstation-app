## 19/12/2026 — CLAUDE-MWS-01 · Φάση 2: mws_operator_anomalies, mws_store_health · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/claude-workstation-phase2-20261219`. Προδιαγραφή ιδιοκτήτη 19/12, εργαλεία 7 και 8.

### mws_operator_anomalies (εργαλείο 7)

Διαβάζει το έτοιμο native `GET /api/commerce/operator-anomalies` του **OPERATOR-ANOMALIES-01** (άλλη σελίδα, USER PASS Διαδόχου 19/12). Δεν υπάρχει δεύτερη υλοποίηση ούτε αλλαγή στο module. Ισχύουν τα όρια της native διαδρομής: module ενεργό ανά εταιρεία, μόνο Ιδιοκτήτης/Υπεύθυνος/Super Admin, ενώ το Προσωπικό και ο χειριστής απορρίπτονται. Επιλογή καταστημάτων και περιόδου όπως στη φάση 1. Οι ακατέργαστες καταγραφές (PosOperationalEvent, SafetyAudit, άνοιγμα συρταριού χωρίς πώληση) μένουν για επέκταση του module από την υπεύθυνη σελίδα.

### mws_store_health (εργαλείο 8)

Ανά κατάστημα, χωρίς SQL, μόνο native διαδρομές:
- Πωλήσεις σήμερα (`/api/commerce/sales/advanced-report`, ώρα Ελλάδας) έναντι αναμενόμενων = max(μέσος όρος ίδιας μέρας 4 εβδομάδων, μέσος όρος 7 ημερών με τις κενές μέρες ως 0). `ZERO_SALES_UNUSUAL` (HIGH) όταν είναι 0 μετά τις 10:00 και τα αναμενόμενα ≥5. `NO_RECENT_SALES` όταν δεν υπάρχει πώληση για >3 ώρες. Επιστρέφει και `lastSaleDay`.
- Τερματικά από τις βάρδιες 7 ημερών και `GET /api/cash/stores/:id/overview` με native header `x-mws-terminal-pos`: ανοιχτή βάρδια (χειριστής, ώρες), `OPEN_SHIFT_LONG` >14 ώρες, πωλήσεις εκτός σύνδεσης `OFFLINE_SYNC_PENDING`/`FAILED`.
- Super Admin: `GET /api/platform/device-operations/.../device-health` με το platform token. `DEVICE_OFFLINE` για ενεργό τερματικό εκτός επικοινωνίας >2′.
- Δεν περιλαμβάνεται φορολογικός μηχανισμός (StoreFiscalDevice): δεν υπάρχει native διαδρομή ανάγνωσης για ιδιοκτήτη. **NOT AVAILABLE.**

Τεκμήριο κανόνα (παραγωγή, read-only, 19/12): Δράκου είχε 115 πωλήσεις στις 17/12 και 0 στις 18–19/12. Ο μέσος όρος ίδιας μέρας μόνος του δεν θα έδινε ειδοποίηση (νέο κατάστημα), ενώ ο μέσος όρος 7 ημερών (16,43) δίνει `ZERO_SALES_UNUSUAL`.

### Tests

`server/test/claude-workstation-phase2.test.js` (4, μαζί με την περίπτωση Δράκου). Σύνολο claude-workstation: 29/29 τοπικά.
