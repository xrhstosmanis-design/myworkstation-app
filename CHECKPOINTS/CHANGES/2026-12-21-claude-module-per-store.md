# 2026-12-21 — «Σύνδεση με Claude» ως module ανά κατάστημα

## Αποφάσεις ιδιοκτήτη
- Ενεργοποίηση και χρέωση ανά κατάστημα: εφάπαξ 1.500 € + 100 €/μήνα (προεπιλογή, αλλάζει ανά κατάστημα).
- Ενεργοποιεί μόνο ο Super Admin. Ο Super Admin βλέπει όλα τα καταστήματα· όλοι οι άλλοι μόνο όσα έχουν ενεργό module.

## Τι αλλάζει
- `module-catalog.js`: `CLAUDE_CONNECTOR` (commercialReady, `perStore`, `setupFeeEur:1500`, `monthlyPriceEur:100`).
- `claude-workstation/module-gate.js`: ενεργό = γραμμή `StorePaidModule` (ενεργή, μέσα σε ημερομηνίες)· χωρίς κληρονομιά από εταιρεία.
  Εφαρμόζεται στο `callClaudeTool` (storeId/storeIds πριν από κάθε native κλήση), στο `all:true`, στο `mws_who_am_i`
  (εμφανίζει μόνο ενεργά + λίστα «χωρίς Claude») και ξανά στο `mws_confirm` (αν απενεργοποιήθηκε μετά την προετοιμασία).
- `platform-store-modules.js`: modules `perStore` δεν κληρονομούνται από την εταιρεία· το εφάπαξ καταγράφεται ΜΙΑ φορά, στην πρώτη
  ενεργοποίηση, στο `StoreOperatorAudit` (`STORE_MODULE_SETUP_FEE`)· η απάντηση δίνει `setupFeeCharged`.
- `StorePaidModulesManager.jsx`: πεδίο «Εφάπαξ ενεργοποίηση €» (ή ποσό/ημερομηνία αν καταγράφηκε).
- Καμία νέα σχέση/στήλη. Δεν γίνεται αυτόματη χρέωση (όπως όλα τα modules: καταγραφή συμφωνίας).

## Έλεγχος
`claude-workstation-module-gate.test.js`, `store-module-setup-fee.test.js`. LAB: εκκρεμεί. CI PASS ≠ LAB PASS.
