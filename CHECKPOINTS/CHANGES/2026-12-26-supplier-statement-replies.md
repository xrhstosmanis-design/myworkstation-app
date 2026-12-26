# 26/12/2026 — Καρτέλα πελάτη προμηθευτών: ανάγνωση απαντήσεων από το email και σύγκριση (βήμα 4)

**Κατάσταση:** ASSIGNED Claude · AWAITING CI · LAB NOT TESTED (χρειάζεται πραγματική απάντηση προμηθευτή και πρόσβαση IMAP)
**Branch:** `feat/supplier-statement-replies-20261226` · συνέχεια του #5027

- `server/src/services/imap-mini.js`: ελάχιστος πελάτης IMAP χωρίς εξωτερική βιβλιοθήκη, μόνο ανάγνωση (`EXAMINE`, `BODY.PEEK`, κανένα
  STORE/EXPUNGE). Ρύθμιση: `IMAP_HOST` (αλλιώς `smtp.`→`imap.` από το `SMTP_HOST`), `IMAP_PORT` 993, `IMAP_USER`/`IMAP_PASSWORD`
  (αλλιώς τα SMTP), `IMAP_MAILBOX` INBOX. MIME: multipart, base64/quoted-printable, RFC 2047/2231, 8-bit UTF-8 κεφαλίδες.
- `server/src/services/supplier-statement-replies.js`: κάθε 30′, μόνο αν υπάρχουν ανοιχτά αιτήματα (60 ημέρες), βρίσκει την απάντηση από
  τον κωδικό `[ΚΑΡΤΕΛΑ XXXXXXXX]`, διαβάζει Excel/CSV (κελιά με μορφή αριθμού/ημερομηνίας) ή PDF με κείμενο (γραμμές από θέση),
  βγάζει τιμολόγια/πιστωτικά/πληρωμές/υπόλοιπο και συγκρίνει με MWS (παραστατικά προμηθευτή, πληρωμές μήνα, υπόλοιπο έως τέλος μήνα).
  Καταγραφή `SUPPLIER_STATEMENT_RECEIVED` και ΕΝΑ email στον ιδιοκτήτη/υπευθύνους. Χωρίς συνημμένο ή σκαναρισμένο: ενημέρωση για έλεγχο.
  Διακόπτης `SUPPLIER_STATEMENT_REPLIES_ENABLED`. Δεν αλλάζει δεδομένα.
- GET `/api/commerce/supplier-statement-results`, εργαλείο `mws_supplier_statement_results`.
- Έλεγχος: `server/test/supplier-statement-replies.test.js` (9 pass τοπικά + 1 Excel μόνο στο CI).

Γνωστά όρια: σκαναρισμένες καρτέλες (εικόνα) δεν διαβάζονται αυτόματα· η ανάγνωση PDF/Excel είναι ευρετική και θα ρυθμιστεί με τις
πρώτες πραγματικές καρτέλες. Αν ο λογαριασμός email δεν επιτρέπει IMAP, ο έλεγχος απλώς δεν τρέχει (IMAP_NOT_CONFIGURED/σφάλμα στο log).
