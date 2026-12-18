## 18/12/2026 — CLAUDE-MWS-01 · Βήμα 1: σύνδεση Claude (OAuth + MCP) με ανάγνωση για Ιδιοκτήτη, Προσωπικό και Super Admin · CODE / AWAITING CI · LAB NOT TESTED

Owner: σελίδα Claude. Branch `feat/claude-workstation-connector-20261218`. Ανάληψη: #4779 (`2026-12-18-claude-workstation-claim.md`).

### Τι προστέθηκε (additive, default OFF)

- `server/src/integrations/claude-workstation/`: `config.js`, `authority.js`, `oauth.js`, `native-client.js`, `tools.js`, `consent-page.js`, `http-app.js`, `runtime.js`, `errors.js`.
- `server/src/claude-workstation-bootstrap.js`. Στο `index.js` μία γραμμή import και μία γραμμή install, δίπλα στον ChatGPT connector. Ενεργοποίηση μόνο με `CLAUDE_WORKSTATION_ENABLED=true` και `CLAUDE_WORKSTATION_PUBLIC_ORIGIN`.
- Tests: `server/test/claude-workstation-core.test.js` (11/11 PASS τοπικά, χωρίς dependencies) και `server/test/claude-workstation-http.test.js` (Express + MCP SDK, τρέχει στο CI).

### Πώς δουλεύει

- **Εύκολη σύνδεση:** ο χρήστης προσθέτει στο Claude custom connector με URL `https://<host>/claude-workstation/mcp`. Το Claude ανακαλύπτει το OAuth (metadata RFC 8414/9728), κάνει δυναμική εγγραφή client (μόνο callbacks `https://claude.ai|claude.com/api/mcp/auth_callback`), PKCE S256 και ανοίγει τη σελίδα σύνδεσης.
- **Σελίδα σύνδεσης:** Ιδιοκτήτης (email/κωδικός, επιλογή εταιρείας), Προσωπικό (username/κωδικός, `/api/backoffice-staff/login`) ή Super Admin (email/κωδικός και κωδικός 2FA, `/api/auth/2fa/verify`). Προστέθηκε μετά από ρητό αίτημα ιδιοκτήτη 18/12 20:18. Το native token μένει μόνο στη μνήμη της σελίδας, χωρίς localStorage. Επιτρέπω/Δεν επιτρέπω, cookie + CSRF binding, same-origin.
- **Ταυτότητα:** delegation του αρχικού native bearer στο αρχικό `authenticate` (για προσωπικό στη διαδρομή session `/api/backoffice-staff/me`) και έλεγχος `UserSession` (revoked, sessionVersion, λήξη). Δεκτοί: OWNER, BackofficeStaff (EMPLOYEE με staffAccess: συνέταιρος, υπεύθυνος, ελεγκτής, απογραφέας) και SUPER_ADMIN μόνο με ενεργό 2FA (`totpEnabled`) και ρόλο SUPER_ADMIN στη βάση. Token με support context, απλός EMPLOYEE, mustChangePassword και OWNER claim σε χρήστη SUPER_ADMIN απορρίπτονται.
- **Super Admin σε δεδομένα πελάτη:** μόνο μέσω της υπάρχουσας native πρόσβασης υποστήριξης `POST /api/platform/companies/:id/support-access` (ανά κατάστημα), που ελέγχει ξανά το platform session και γράφει audit `SUPER_ADMIN_SUPPORT_ACCESS`. Το support token επαναχρησιμοποιείται έως 100 λεπτά (λήξη native: 120). Η λίστα καταστημάτων Super Admin είναι bounded query ενεργών εταιρειών/καταστημάτων (≤500).
- **Δικαιώματα:** κάθε εργαλείο καλεί **υπάρχουσα native διαδρομή** μέσω loopback (`127.0.0.1:$PORT`) με το token του ίδιου του χρήστη, και για το προσωπικό με `x-backoffice-store-id`. Έτσι αποφασίζουν το `enforceBackofficeStaff`, τα grants ανά κατάστημα, τα modules και το licensing ακριβώς όπως στην οθόνη. Δεν υπάρχει generic URL, SQL ή shell.
- **Tokens:** access 1 ώρα, refresh με rotation, ποτέ πέρα από τη λήξη της native συνεδρίας (12 ώρες). Αποθήκευση hashed στη μνήμη, οπότε restart σημαίνει επανασύνδεση. Disconnect και revoke ακυρώνουν όλη την οικογένεια tokens.
- **Εργαλεία βήματος 1 (μόνο ανάγνωση):** `mws_who_am_i` (`/api/stores` ή `/api/backoffice-staff/me`, με τα δικαιώματα ανά κατάστημα για το προσωπικό), `mws_sales_analysis` (`/api/commerce/sales/advanced-report`), `mws_purchase_invoices` (`/api/purchase-orders/report`). Αυστηροί έλεγχοι ορισμάτων. Όριο απάντησης 512 KB, πέρα από αυτό ζητείται μικρότερο διάστημα.

### Τι ΔΕΝ αλλάζει

ChatGPT connector (`chatgpt-workstation/*`, CHATGPT-MWS-REAL-01 /root), auth, fiscal, Netlink/RBS, licensing, schema, production config. Καμία εγγραφή σε δεδομένα.

### Εκκρεμεί

1. Full CI → merge → ενεργοποίηση στο Render (`CLAUDE_WORKSTATION_ENABLED=true`, `CLAUDE_WORKSTATION_PUBLIC_ORIGIN=https://myworkstation-app.onrender.com`) μόνο με απόφαση ιδιοκτήτη.
2. LAB: σύνδεση από claude.ai με Ιδιοκτήτη, με Συνέταιρο/Υπεύθυνο του LAB και με Super Admin (2FA), `mws_who_am_i`, ανάλυση πωλήσεων, τιμολόγια. Αναμενόμενο: ο συνέταιρος χωρίς `analytics.read` παίρνει άρνηση. **NOT TESTED.**
3. Βήμα 2: πρόχειρο τιμολογίου από φωτογραφία και πληρωμή προμηθευτή (prepare/confirm, idempotency, audit). Βήμα 3: αναφορές/email, ανθεκτικά tokens.
