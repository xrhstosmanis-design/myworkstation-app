# TICKETS-ACHARNON-01 — deployed, existing LAB authentication pending

11/12/2026, owner /root, retained issue #4649. This supersedes the earlier CI-pending handoff #4653. The assignment remains with /root; no parallel takeover or release.

## Verified delivery

- PR #4651 merged after all five jobs of exact-head CI 48862680799 passed for `8651100e411fa125a8e7b8e7d77b0fd61c65cbd6`.
- Main merge `2281a13e39655b4ceea3bf1559b6e423797f6f3d`; all five main CI jobs in 48866594257 passed. Server suite: 7,898 tests, 7,893 PASS, 0 FAIL, 5 SKIP. Separate HTTP E2E: 9 PASS, 0 FAIL.
- Ordinary guarded Render deployment 48870767461 passed. Public `/api/health` returned `ok:true` with exact revision `2281a13e39655b4ceea3bf1559b6e423797f6f3d` before LAB navigation.
- During the deployment wait, health briefly returned camera branch `0b10810ab423692c96714a72a51a949e3745301d`, based on e99bc8f and lacking ticket code. It was not accepted as ticket deployment evidence. Final health and guarded deployment both confirm the ticket main merge above. No camera source was edited by this assignment.

## Actual existing LAB observation and blocker

Canonical Super Admin entry: https://myworkstation-app.onrender.com/platform-admin . The existing company MYWORKSTATION LAB and store ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ (`cmtpopbgo000trhb5ng9ytiru`) were visibly located. Existing active terminals LAB-POS-01 and LAB-POS-02 were observed without settings changes. N40 CONTROL 20261010 remains the existing separate control store.

After exact deployment, clicking the store's Πλήρες Backoffice returned «Απαιτείται σύνδεση.». Reload showed the ordinary Platform Super Admin email/password/device-name sign-in form with 2FA requirement. The previously visible session had expired. No ticket form or authenticated ticket GET was verified, and no new ticket mutation or financial/stock/fiscal action occurred. This is AUTHENTICATION PENDING / LAB NOT TESTED, not a feature failure or LAB PASS.

Next action: securely renew the existing Super Admin session, open the existing selected-store LAB Backoffice → Έξοδα & Πληρωμές → Εισιτήρια, and collect the measured acceptance evidence required by AGENTS.md. Owner/Manager parity and denied-operator tests remain unperformed live. Never broaden existing user grants or create a new LAB to bypass access.

## Boundaries and remaining activation work

Preserve the deployed existing audit stream, existing payment linkage without a second payout, lifecycle/idempotency and selected-store guards, plus #4652 workforce card permissions. No new runtime schema or duplicate payment/sale/stock/fiscal writer exists in this delivery.

Acharnon remains uninitialized: real machine balance, printed unsold quantities per denomination and count timestamp are still missing. The 300 EUR example is not an opening balance. No real top-up, ticket sale or initialization was executed for diagnosis.

The one-page Greek guide is prepared only as an intermediate draft. Final activation guide and manual PASS must describe the actually verified live flow and are not yet delivered. Existing protected PASS records and other assignments remain unchanged. The issue stays OPEN until the remaining LAB and actual-store acceptance are complete.
