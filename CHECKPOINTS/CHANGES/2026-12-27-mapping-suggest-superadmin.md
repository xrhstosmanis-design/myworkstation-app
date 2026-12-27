# Προτάσεις αντιστοίχισης: ο Super Admin έπαιρνε «Χωρίς δικαίωμα»

**Ημερομηνία:** 27/12/2026 · **Branch:** `fix/mapping-suggest-superadmin-20261227` · **Κατάσταση:** AWAITING CI

- Στην παραγωγή το `mws_supplier_mapping_suggestions` γύριζε 403: ο Super Admin μέσα σε κατάστημα έχει token υποστήριξης με `role OWNER` και `isSuperAdmin`/`platformRole`, και ο έλεγχος κοιτούσε μόνο το `role`.
- Τώρα δέχεται και αυτά, όπως το `module-access`. Ιδιοκτήτης, προσωπικό και POS μένουν χωρίς πρόσβαση. Μόνο ανάγνωση.
- PASS τοπικά: `supplier-item-mapping-suggest-postgres`.
