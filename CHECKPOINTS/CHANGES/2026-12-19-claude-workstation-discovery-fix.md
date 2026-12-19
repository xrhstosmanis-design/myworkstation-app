## 19/12/2026 — CLAUDE-MWS-01 · Διόρθωση ανακάλυψης connector από το Claude · CODE / AWAITING CI · LAB FAIL πριν από τη διόρθωση

Owner: σελίδα Claude. Branch `fix/claude-workstation-discovery-20261219`.

### Πραγματική παρατήρηση (USER, 19/12/2026 15:49)

Ο ιδιοκτήτης πρόσθεσε στο Claude (mobile, «Add custom connector») τη διεύθυνση `https://myworkstation-app.onrender.com/claude-workstation/mcp`. Αποτέλεσμα: «Couldn't find an MCP server at this URL». Ο έλεγχος με WebFetch την ίδια ώρα έδειξε σωστό JSON στα metadata (`/.well-known/oauth-authorization-server/claude-workstation`, `/.well-known/oauth-protected-resource/claude-workstation/mcp`) και ότι το `GET /claude-workstation/mcp` απαντά 4xx (405). Live revision: `0f54c33` (περιέχει το #4781), με ενεργό `CLAUDE_WORKSTATION_ENABLED`.

### Διόρθωση (μία αιτιακή αλλαγή: ανακάλυψη χωρίς σύνδεση)

- Κάθε μη πιστοποιημένο αίτημα στο `/claude-workstation/mcp`, όποια μέθοδο κι αν έχει (GET/HEAD/POST), παίρνει πλέον **401 με `WWW-Authenticate` (resource_metadata)** αντί για 405. Με έγκυρο token, το GET εξακολουθεί να δίνει 405.
- Γίνεται δεκτό και το `/claude-workstation/mcp/` (με κάθετο στο τέλος).
- Ο έλεγχος Host αγνοεί το προεπιλεγμένο `:443`.
- Tests: τα probes GET/HEAD/POST με κάθετο δίνουν 401 με challenge, και το πιστοποιημένο GET δίνει 405.

Δεν αλλάζουν: OAuth, δικαιώματα, εργαλεία, ChatGPT connector, root `/.well-known/*` (μένουν στο SPA, ώστε να μην επηρεάζεται η ανακάλυψη του ChatGPT).

### Αποδοχή

Μετά το deploy: νέα προσθήκη του connector από το Claude. Αναμενόμενο: κουμπί Connect και σελίδα σύνδεσης MyWorkStation. **NOT TESTED.**
