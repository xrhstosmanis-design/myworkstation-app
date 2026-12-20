## 20/12/2026 — CLAUDE-MWS-01 · Πληρωμή προμηθευτή από ταμείο βάρδιας μέσω Claude · CODE / AWAITING CI

Owner: σελίδα Claude. Branch `fix/claude-workstation-cash-shift-payment-20261220`.

### Εύρημα LAB (20/12/2026 19:53, ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ)

Η πληρωμή `CASH_SHIFT` μέσω `mws_confirm` απορρίφθηκε με 409 «Η ενεργή βάρδια έχει κλείσει», ενώ υπήρχε ανοιχτή βάρδια στο LAB-POS-01. Δεν αποθηκεύτηκε τίποτα (έλεγχος στη βάση: 0 κινήσεις).

Αιτία: το native `supplier-settlements` βρίσκει την ανοιχτή βάρδια με το POS του αιτήματος (`requestTerminal`: `x-mws-terminal-pos`, αλλιώς `MAIN`). Το Claude δεν έστελνε POS.

### Διόρθωση (μόνο module claude-workstation)

- `mws_prepare_supplier_payment` με `CASH_SHIFT`: διαβάζει τις ανοιχτές βάρδιες του καταστήματος (native daily summary των τελευταίων ημερών).
  - Αν υπάρχει μία, τη δείχνει στην προεπισκόπηση (POS, χειριστής, «αφαιρείται από τα μετρητά αυτής της βάρδιας»).
  - Αν υπάρχουν πολλές, ζητά `terminalPos` και τις απαριθμεί.
  - Αν δεν υπάρχει καμία, αρνείται πριν από την επιβεβαίωση.
- `mws_confirm`: στέλνει το POS της βάρδιας ως `x-mws-terminal-pos` (native client, ήδη επικυρωμένο regex).
- Οι υπόλοιποι τρόποι πληρωμής δεν αλλάζουν.

### Tests

`claude-workstation-writes.test.js`: νέο test για CASH_SHIFT (επιλογή ανοιχτής βάρδιας, header POS, λάθος POS, καμία ανοιχτή, τραπεζική χωρίς βάρδια). Το παλιό test πληρωμής χρησιμοποιεί πλέον BANK_TRANSFER.

### Αποδοχή

Επανάληψη της δοκιμής 8 στο LAB μετά το deploy, με ρητό ναι του ιδιοκτήτη.
