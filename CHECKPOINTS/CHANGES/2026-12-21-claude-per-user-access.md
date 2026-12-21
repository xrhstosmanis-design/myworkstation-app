# 2026-12-21 — Claude ανά χρήστη: ο ιδιοκτήτης δίνει «Χρήση του Claude» στους συνεργάτες του

## Απόφαση ιδιοκτήτη
Σε καταστήματα με ενεργό module, ο ιδιοκτήτης επιλέγει ποιοι χρήστες Προσωπικού χρησιμοποιούν το Claude· ο καθένας
με τον δικό του λογαριασμό και τα δικά του δικαιώματα. Οδηγίες σύνδεσης στην ίδια οθόνη.

## Τι αλλάζει
- `shared/backoffice-staff.mjs`: νέο δικαίωμα καταστήματος `claude.use` (ενότητα «Σύνδεση με Claude» στον πίνακα δικαιωμάτων).
- `shared/backoffice-functions.mjs`: καταχώριση `claude.use` (STORE). `backoffice-staff-access.js`: `claude.use` → module `CLAUDE_CONNECTOR`.
- `claude-workstation/module-gate.js`: `claudeEnabledFor` = module ∩ (για Προσωπικό) καταστήματα με `claude.use` από `/api/backoffice-staff/me`.
  Εφαρμόζεται σε κάθε εργαλείο με storeId/storeIds, `all:true`, `mws_who_am_i` και ξανά στο `mws_confirm`. Ιδιοκτήτης: μόνο module. Super Admin: όλα.
- `client/.../backoffice/ClaudeConnectInfo.jsx` στην οθόνη «Χειριστές και δικαιώματα»: διεύθυνση σύνδεσης (`/claude-workstation/mcp`) με αντιγραφή
  και βήματα για Claude Team/Enterprise και Pro/Max.
- Δεν δίνεται αυτόματα σε κανέναν: υπάρχοντα δικαιώματα δεν αλλάζουν.

## Έλεγχος
`claude-workstation-module-gate.test.js` (τοπικά PASS). LAB: εκκρεμεί. CI PASS ≠ LAB PASS.

## Συμπλήρωμα: «όλοι οι συνεργάτες αυτού του καταστήματος»
- Native `PUT /api/backoffice-staff/admin/stores/:storeId/claude-access {enabled, userIds?}` (`backoffice-staff-claude-access.js`):
  μόνο Ιδιοκτήτης/Super Admin (`authorizeStaffAdmin`)· αλλάζει ΜΟΝΟ το `claude.use` στις ενεργές εκχωρήσεις του καταστήματος,
  κρατά τα όρια POS/ανάγνωσης, νέα αναθεώρηση λογαριασμού και `BackofficeStaffAudit` `CLAUDE_ACCESS_GRANTED/REVOKED` ανά συνεργάτη.
  Δεν ανακαλεί συνδέσεις (τα δικαιώματα διαβάζονται ζωντανά σε κάθε κλήση).
- UI: στο πλαίσιο οδηγιών, επιλογή καταστήματος + «Δώσε σε όλους» / «Αφαίρεσε από όλους» με επιβεβαίωση.
- Test: `test/backoffice-staff-claude-access.test.js` (τρέχει μόνο στο CI: χρειάζεται express).
