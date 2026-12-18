## 18/12/2026 — CLAUDE-MWS-01 · Σύνδεση MyWorkStation με Claude (MCP) · ΑΝΑΛΗΨΗ / NOT TESTED

Owner: σελίδα Claude (ανάθεση ιδιοκτήτη 18/12/2026). Branch claim: `docs/claude-workstation-claim-20261218`. Source branch (μετά το merge της ανάληψης): `feat/claude-workstation-connector-20261218`. Tracker: `CLAUDE-MWS-01`.

### Αίτημα ιδιοκτήτη (18/12/2026)

- Module στο MyWorkStation ώστε ο πελάτης (ιδιοκτήτης) να συνδέει το **δικό του Claude** και να ζητά με απλά λόγια αναλύσεις, ελέγχους, μηνιαία αποτελέσματα καταστημάτων, email κ.λπ.
- «Ό,τι μπορεί να κάνει χειροκίνητα, να το λέει στο Claude και να το κάνει.» Πιο εξελιγμένο και πιο εύκολο από τη σύνδεση ChatGPT.
- Πληρωμές = **καταχωρήσεις μέσα στο πρόγραμμα**, όχι τράπεζες ή μεταφορές χρημάτων.
- Τιμολόγιο από φωτογραφία: ο χρήστης ανεβάζει φωτογραφία στο Claude και δημιουργείται **πρόχειρο** στο MyWorkStation.
- **Συνεργάτης, υπεύθυνος κ.λπ.** χρησιμοποιούν το ίδιο, με τα δικά τους δικαιώματα.

### Σχέση με CHATGPT-MWS-REAL-01 (/root)

Το `server/src/integrations/chatgpt-workstation/*` και το `chatgpt-workstation-bootstrap.js` ανήκουν στο CHATGPT-MWS-REAL-01 (ASSIGNED /root, READ-ONLY για κάθε ρόλο κατά ρητή εντολή του ιδιοκτήτη για το ChatGPT). Η παρούσα ανάθεση **δεν τα τροποποιεί**. Νέος ξεχωριστός φάκελος `server/src/integrations/claude-workstation/` με δικό του issuer `/claude-workstation`, resource `/claude-workstation/mcp`, callback `https://claude.ai/api/mcp/auth_callback`, default OFF (`CLAUDE_WORKSTATION_ENABLED`). Επαναχρησιμοποίηση των υπαρχόντων native readers μόνο με import, χωρίς αλλαγή.

### Αρχιτεκτονική που αναλαμβάνεται

1. **Ταυτότητα:** native login (email/κωδικός/2FA) του ίδιου του χρήστη. Delegation του αρχικού native bearer στο αρχικό auth middleware. Καμία κατασκευασμένη ταυτότητα.
2. **Δικαιώματα:** OWNER, SUPER_ADMIN και **BackofficeStaffAccount (PARTNER, MANAGER, AUDITOR, STOCKTAKER)** με τα υπάρχοντα native grants/capabilities και όρια εταιρείας/καταστήματος. Κάθε εργαλείο εκτελείται μέσω της αντίστοιχης native διαδρομής, ώστε το `enforceBackofficeStaff` και οι έλεγχοι ρόλου να αποφασίζουν όπως στη χειροκίνητη χρήση. Κανένα shortcut ρόλου.
3. **Εργαλεία ανάγνωσης:** αναφορές, έλεγχοι ταμείου, πωλήσεις, απόθεμα, τιμολόγια/πληρωμές, Excel/PDF.
4. **Εργαλεία εγγραφής, δύο φάσεων:** `prepare_*` επιστρέφει προεπισκόπηση και token, και `confirm_*` εκτελεί μόνο μετά από ρητή επιβεβαίωση του χρήστη στη συνομιλία. Idempotency key ανά ενέργεια, audit log (χρήστης, εργαλείο, πριν/μετά, ref). Πρώτες εγγραφές: **πρόχειρο τιμολογίου αγοράς από φωτογραφία** (στοιχεία που διάβασε το Claude και τα πρωτότυπα), **πρόχειρη καταχώρηση πληρωμής προμηθευτή**. Η οριστικοποίηση, το απόθεμα, το fiscal και το myDATA μένουν στη native οθόνη, με έγκριση από άνθρωπο, εκτός αν ο ιδιοκτήτης αποφασίσει ρητά αλλιώς μετά από LAB PASS.
5. **Αυτοματισμοί:** μηνιαία αποτελέσματα ανά κατάστημα και email μέσω των υπαρχόντων αυτόματων αναφορών. Καμία δεύτερη αποστολή ανά εκτέλεση.

### Όρια ασφαλείας

Καμία αλλαγή σε fiscal, Netlink/RBS, licensing, υπάρχον auth ή ChatGPT connector. Κανένα generic SQL/URL/shell εργαλείο, μόνο ρητή allowlist. Καμία τραπεζική πράξη. Καμία εγγραφή σε πραγματικό κατάστημα πριν από LAB PASS. Καμία production ρύθμιση από αυτή την αλλαγή.

### Σειρά βημάτων και αποδοχή

1. Ανάληψη (αυτό το PR) → merge.
2. Source βήμα 1: σύνδεση Claude (OAuth + MCP) με ανάγνωση για OWNER, PARTNER και MANAGER μέσω native δικαιωμάτων. Isolated tests, full CI.
3. Source βήμα 2: πρόχειρο τιμολογίου από φωτογραφία και πρόχειρη πληρωμή (δύο φάσεων). Tests, CI.
4. LAB: σύνδεση από Claude με Owner και με Partner/Manager του LAB, πριν/μετά για κάθε πρόχειρο. Καμία οριστικοποίηση.
5. Μετά από LAB PASS: manual `docs/manual/claude-workstation/PASS.md` και απλό PDF για ιδιοκτήτες.

Κατάσταση: **ΑΝΑΛΗΨΗ, NOT TESTED**. Δεν υπάρχει κώδικας ακόμη.
