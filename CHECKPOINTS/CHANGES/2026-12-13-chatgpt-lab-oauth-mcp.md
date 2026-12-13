# CHATGPT-PRO-LAB-02 — OAuth/MCP implementation

13/12/2026 Europe/Athens. Retained owner /root. Source branch feat/chatgpt-lab-oauth-mcp-20261213.
Claim #4664 merged before source at 42eeff59e072589c2062b60429689f58ff55a57a.
Status: LOCAL TESTS PASS / SOURCE CI PENDING / ACTUAL PERSONAL-ACCOUNT AND LAB ACCEPTANCE NOT TESTED.

## Implemented
Default-disabled bootstrap, pinned official MCP SDK 1.32.2, stateless HTTP, issuer/resource metadata, predefined public OAuth client, PKCE S256, explicit first-party consent, single-use codes, short-lived opaque tokens, revocation and disconnect.
Codes/tokens/cookies are never logged. The existing app session token remains first-party and is not forwarded to ChatGPT. Existing authentication and 2FA are not modified; the new adapter rejects staff/support/operator/impersonated contexts and checks the actual current user/session/LAB and module entitlement on consent and bearer use.
Fixed verified LAB IDs/names, active company/store, configured actor, current role/MFA/password-change/session-version and existing CASH_CONTROL policy are required. No Super Admin entitlement bypass is introduced.
Requests/codes/tokens are bounded in memory for single-instance LAB use; restart invalidates links. No refresh tokens or durable multi-process grants. Disconnect generation prevents in-flight consent/exchange from resurrecting a grant.
Same-origin cookie/CSRF consent, exact approved redirect/resource/client, canonical Host/origin checks and bounded input; JSON already parsed by the existing host is size-checked again, including chunked input.
Only the existing three synthetic read-only tools are exposed. No arbitrary file, URL, rows, store selector, invoice allocation or financial command. No provider AI call.

## Local evidence
Node 20.20.2: 52 total tests PASS / 0 FAIL / 0 SKIP across the preserved core and new OAuth/HTTP suites.
Actual loopback HTTP authorization form/context/consent/code exchange, official SDK initialize/list/call/get-preview, metadata discovery, anonymous challenge, revocation and token rejection passed. Generated consent JavaScript compiled successfully. The application session/DB backing in these tests is an isolated fixture, not a real user login or native DB observation.
Negative cases cover PKCE downgrade/mismatch, redirect/client/resource/scope pollution, code replay/concurrency, cookie/CSRF, request/code/token expiry, role/session/version/module/LAB changes, database errors, revoked/in-flight grants, capacity/restart, Host/origin/method/body limits including chunked JSON, and unrelated route preservation.
Ordinary bootstrap performs no SDK load or registration. Missing/invalid config leaves the app running without integration routes. Enabled bootstrap loads the actual SDK router with mandatory policy callbacks.
Full repository source CI, actual database/UI consent, HTTPS deployment and personal ChatGPT compatibility remain pending. A real browser rendering/click test of this specific consent page has not been performed; script compilation and HTTP flow are not browser acceptance.

## Preserved behavior and installation boundary
Only additive index import/bootstrap call and pinned SDK dependency touch existing runtime files. Existing POS/backup fix, BackOffice, auth/2FA, licensing, payments/OCR, schema, stock/fiscal and internal assistant remain protected.
Before this phase the read-only public health check returned ok=true at df90e56846d3823680e4e9b5c510f0e90446acbd (the prior synthetic-core revision). No deployment is claimed for the OAuth source.
No production environment setting, real user grant, schema, payment or file was changed. No module sale/activation or actual Pro connection is claimed. No manual PASS or store activation PDF is appropriate before real acceptance.

## Next action and handoff
Retain /root. Complete source CI/review before guarded installation. Verify the actual owner's application identity via the existing secure UI, configure the exact predefined client/callback from OpenAI management and the approved HTTPS origin, then enable only the fixed LAB scope through existing deployment safeguards.
After exact installed revision is verified, use official consent with the owner's eligible personal ChatGPT account; record actual plan/surface and response. Private custom MCP availability on a managed workspace does not establish personal Pro availability. Public review/distribution and 300 EUR monetization remain separate unresolved dependencies.
Credentials/OTP must never be supplied in chat. No further broad user approval is needed for already authorized LAB preparation; actual account authorization must happen through the official UI when available.
