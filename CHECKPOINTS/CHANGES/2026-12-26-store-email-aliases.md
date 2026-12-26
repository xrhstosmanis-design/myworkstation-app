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
