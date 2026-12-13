# CHATGPT-PRO-LAB-01 — Isolated synthetic preview core

Date: 13/12/2026 Europe/Athens. Owner: retained /root. Branch: feat/chatgpt-lab-preview-core-20261213.
Claim: #4661 merged at 1861ec9a23b3c06827acbc2a4c5391cbe8c90b41 before source changes.
Status: SOURCE CI PASS / MERGED / UNMOUNTED; LAB/ACCOUNT CONNECTION NOT TESTED. Previous pending status is superseded by the receipt below.

## Result
New dependency-free core under server/src/integrations/chatgpt-lab, dedicated tests and local runner.
Explicit host-authorizer boundary, fixed company/store/user, audience/scope/expiration/revocation checks on each operation, same-grant preview retrieval, bounded expiring memory and copied results.
Only built-in fictional data can be selected. No arbitrary rows, files, URLs, store selector or financial tool is accepted through this core's callable interface.
Strict positive decimal EUR strings and ISO dates; incoming transfers excluded; empty/ambiguous beneficiaries unresolved; repeated transaction IDs within the fixture unresolved.
Configured LAB label is not a verified database store identity. Future host must independently verify actual LAB, auth tokens, live permissions and entitlement.
Host authorizer is injected and must not trust raw caller/model claims. Local runner authorizer is a fixture, never real authentication.

## Validation
Node 20.20.2, node --test server/test/chatgpt-lab-preview-core.test.js: 19 PASS, 0 FAIL, 0 SKIP.
Includes grant rejection/revocation/expiry/audience/scope/tenant/store/user checks; grant rotation; preview expiry/capacity; copied cached results; strict dates/amounts/directions; unknown tool and argument rejection; empty and ambiguous supplier; repeated IDs and equal-value distinct references.
Local runner: six fictional rows => MATCHED, EXCLUDED, PENDING, INVALID, DUPLICATE, DUPLICATE; matched amount 25000 integer cents.
No external API calls, live application requests or database connection used for these tests. No production transaction replay.
The original #4661 documentation CI skipped build-and-test and wholesale E2E; it is not source-validation evidence.
The runtime tests do not establish persistent financial idempotency or actual MyWorkStation authorization.

## Protected scope and explicit limits
Existing POS/backup fix, Kiosk imports, payment/OCR routes, authentication, company modules, licensing, schema, fiscal and stock behavior remain untouched.
No source file mounts/imports the new core into production. No database writes/DDL, HTTP endpoint, OAuth authorization server, MCP transport, real file parsing or financial writer.
No credentials were collected or account grants provisioned. No ChatGPT Pro connection, deployment revision, LAB before/after or real-file Excel/PDF acceptance was verified.
No manual PASS or store activation/PDF is claimed. Public plugin approval and the one-time 300 EUR commercial model remain unverified dependencies.

## Handoff
Retain this narrow owner; no other page should duplicate this source scope.
Next: complete source CI/review. Only then take a separately scoped authenticated MCP/OAuth integration phase with current ownership/evidence checks.
Actual owner's account authorization must happen through the official UI after a real integration exists; no password or OTP in chat.

## Source CI and merge receipt — 13/12/2026
Source PR #4662 merged at df90e56846d3823680e4e9b5c510f0e90446acbd; exact source head 806047d12d2f364ec379a46da578800d85878caa.
Full source CI https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/49099436621 completed SUCCESS for all five jobs.
Server suite: 7922 total / 7917 PASS / 0 FAIL / 5 SKIP. Skips are optional PostgreSQL WASM/PGlite catalogue tests; they are not counted as passes. Native PostgreSQL recovery: 9 PASS / 0 FAIL / 0 SKIP. Browser, invariants, real HTTP E2E and isolated wholesale jobs passed.
Git tree 73c8edb412d1bb81128f2ff6b2879801ce2b68ef is identical for the tested source and its merge commit. The follow-up receipt changes documentation only; main-push CI is a separate run and is not reported as complete here.
Read-only application health during validation: ok=true, revision 8dca65218eb1d31686084a659fd6272e4d92e342. This is the prior production revision, not deployment evidence for the new core.
No deployment, account-linking attempt or financial action was performed. No LAB PASS/manual/store activation is claimed.
Retain owner /root for continuity. The first core is implemented and CI-validated; whole module remains OPEN. Next source action requires a separately recorded authenticated MCP/OAuth transport scope, verification of current identity/role/LAB/entitlement sources, then integration tests. The owner's official authorization UI comes after an actual connectable application exists.
