# 26/12/2026 — Διεύθυνση email ανά κατάστημα (ψευδώνυμο στο κεντρικό domain)

**Κατάσταση:** ASSIGNED Claude · AWAITING CI · ΑΝΕΝΕΡΓΟ μέχρι να δημιουργηθούν τα ψευδώνυμα στη φιλοξενία
**Branch:** `feat/store-mailboxes-20261226`

Απόφαση ιδιοκτήτη 26/12/2026: κάθε κατάστημα να έχει δική του διεύθυνση, ως ψευδώνυμο στο κεντρικό γραμματοκιβώτιο
(email του domain στη φιλοξενία του site). Διαφορετικό από το «Email καταστήματος» (#5015, δικό του Gmail ανά κατάστημα για ανάγνωση).

- `server/src/services/store-alias.js`: σταθερά ονόματα για τα υπάρχοντα καταστήματα (diadoxou, kat, drakou, psychiko, dailybite,
  lykovrysi, acharnon, panormou, rizareiou, lab), αυτόματο όνομα από το όνομα για νέα. Domain από το MAIL_FROM.
  Ενεργό μόνο με `STORE_EMAIL_ALIASES_ENABLED=true`, ώστε να μη χάνονται απαντήσεις πριν από τη δημιουργία των ψευδωνύμων.
- `server/src/services/mail.js`: προαιρετικό Reply-To μόνο σε διεύθυνση του ίδιου domain με τον αποστολέα (έλεγχος + test).
- Αιτήματα καρτέλας πελάτη: Reply-To = διεύθυνση καταστήματος και αναφορά της στο κείμενο.
- Απαντήσεις: εκτός από τον κωδικό στο θέμα, αναγνωρίζεται και νέο email από τον προμηθευτή (αποστολέας = email του ανοιχτού αιτήματος).

Ενεργοποίηση: δημιουργία προωθήσεων (Forwarders) `<όνομα>@<domain>` → κεντρικό γραμματοκιβώτιο στη φιλοξενία, μετά `STORE_EMAIL_ALIASES_ENABLED=true` στο Render.
Έλεγχος: `server/test/supplier-statements.test.js`, `supplier-statement-replies.test.js`, `automatic-report-smtp-transport.test.js`.

## Ενημέρωση 26/12/2026 15:10 — διευθύνσεις με «+» αντί για προωθήσεις
Το MAIL_FROM είναι `support@myworkstation.gr` (το myworkstationapp.gr δεν υπάρχει· email στο mail-gr.securemail.pro, DNS Cloudflare).
Δοκιμαστικό email από xrhstosmanis@gmail.com στο `support+diadoxou@myworkstation.gr` (26/12 15:02) δεν επέστρεψε μετά από 3′.
Οι διευθύνσεις γίνονται `support+<όνομα>@myworkstation.gr` (π.χ. support+diadoxou@…, support+kat@…), χωρίς προωθήσεις, και είναι
ενεργές εκτός αν `STORE_EMAIL_ALIASES_ENABLED=false`. Εκκρεμεί επιβεβαίωση ότι το δοκιμαστικό φάνηκε στο γραμματοκιβώτιο support@.

## Ενημέρωση 26/12/2026 15:55 — ανενεργό ξανά
Το γραμματοκιβώτιο support@myworkstation.gr είναι στο Papaki (μοναδικό του domain, 51KB/1GB, όριο 500 αποστολές/ημέρα).
Ο ιδιοκτήτης άνοιξε το webmail: το δοκιμαστικό προς support+diadoxou@ δεν υπάρχει στα Εισερχόμενα (ούτε επέστρεψε).
Οι διευθύνσεις με «+» απενεργοποιούνται (μόνο με STORE_EMAIL_ALIASES_ENABLED=true) μέχρι να βρεθεί τρόπος παράδοσης.

## Ενημέρωση 26/12/2026 16:10 — ψευδώνυμα Papaki
Με έγκριση ιδιοκτήτη δημιουργήθηκαν στο Papaki (mail.controlpanel.pro) 10 ψευδώνυμα → support@myworkstation.gr:
diadoxou, kat, drakou, psychiko, dailybite, lykovrysi, acharnon, panormou, rizareiou, lab (@myworkstation.gr).
Ο κώδικας δίνει `<όνομα>@myworkstation.gr` μόνο για καταστήματα του STORE_ALIAS_NAMES (νέο κατάστημα: πρώτα ψευδώνυμο στο Papaki).
Ενεργό εκτός αν `STORE_EMAIL_ALIASES_ENABLED=false`. Δοκιμαστικό στο diadoxou@ στάλθηκε 16:00· εκκρεμεί επιβεβαίωση στο webmail.
