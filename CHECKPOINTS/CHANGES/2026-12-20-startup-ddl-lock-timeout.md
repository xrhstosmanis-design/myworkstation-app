# 20/12/2026 — Αλλαγές σχήματος με σύντομη αναμονή κλειδώματος

Κλάδος `fix/startup-ddl-lock-timeout`. Κατάσταση: **ΚΩΔΙΚΑΣ / ΑΝΑΜΟΝΗ CI**.

## Περιστατικό 20/12, 21:42–21:48 Αθήνας

- Ένα χειροκίνητο SELECT ανάλυσης myDATA / AiReaderJob έτρεχε 71 λεπτά (pid 925077). Δεν ήταν από την εφαρμογή.
- Το deploy b2bfefd6 ξεκίνησε στις 21:39. Στην εκκίνηση εκτελεί `DROP TRIGGER … ON "AiReaderJob"` και `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS …`, που περίμεναν πίσω από το SELECT για ισχυρό κλείδωμα.
- Πίσω από αυτά μπήκαν στην ουρά όλα τα αιτήματα της **παλιάς, ενεργής** έκδοσης, π.χ. `deviceAuth` των POS:
  - «Timed out fetching a new connection from the connection pool»
  - P2028
- Επανήλθε στις 21:48, όταν τελείωσε το SELECT. Η νέα έκδοση ενεργοποιήθηκε στις 21:49. Μετά δεν υπήρξαν σφάλματα.

## Αλλαγή

- **Νέο `server/src/ddl-lock-timeout.js`:** τυλίγει τα `$executeRawUnsafe` και `$executeRaw` του κοινού `prisma`. Για ALTER/CREATE/DROP/COMMENT ON και για DO που περιέχει τέτοια εντολή, εκτός από CONCURRENTLY/VACUUM/REINDEX/DATABASE:
  - η εντολή τρέχει σε δική της συναλλαγή με `SET LOCAL lock_timeout='5000ms'`
  - σε 55P03 γίνεται νέα προσπάθεια, έως 8, με αναμονή 2–16 s
  - μετά η εντολή αποτυγχάνει: η εκκίνηση της νέας έκδοσης δεν ολοκληρώνεται και μένει η παλιά, όπως ορίζει το health check του Render
- Οι εντολές δεδομένων, το `$queryRaw` και τα models περνούν αμετάβλητα.
- Ενεργό μόνο με `NODE_ENV=production` (και `DDL_LOCK_GUARD` όχι `off`). Γράφει `DDL_LOCK_GUARD active` στην εκκίνηση. Τα mock tests του prisma μένουν αμετάβλητα.
- Τοποθετείται έξω από το `withLifecyclePrisma`. Έγινε έλεγχος ότι καμία εντολή σχήματος δεν εκτελείται μέσα σε ομαδικό `$transaction([...])`.
- Ίδιο μοτίβο με τις νεότερες εγκαταστάσεις, που ήδη κάνουν `SET LOCAL lock_timeout='2s'`.

## Όρια

- **Εντολές σχήματος μέσα σε δικές τους συναλλαγές (`tx.$executeRaw…`):** δεν καλύπτονται, εκτός αν ορίζουν ήδη lock_timeout.
- **Όριο χρόνου για χειροκίνητες αναλύσεις:** δεν μπορεί να επιβληθεί από την εφαρμογή. Τα ερωτήματα εργαλείων εκτός εφαρμογής δεν περνούν από αυτήν. Με την αλλαγή, ένα μακρύ SELECT δεν σταματά πια τα καταστήματα στο deploy.
- **Ξεχωριστός PrismaClient στο `ensure-workforce-v2-schema.js`:** δεν αλλάζει.

Tests: `ddl-lock-timeout.test.js` 5/5 (τοπικά).
