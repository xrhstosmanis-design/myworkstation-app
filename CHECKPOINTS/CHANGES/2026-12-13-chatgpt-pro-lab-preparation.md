# CHATGPT-PRO-LAB-01 — Προετοιμασία δοκιμαστικής εφαρμογής
Date: 13/12/2026 Europe/Athens. Responsible page: /root in this conversation.
Status: PREPARATION ONLY / NOT IMPLEMENTED / NOT TESTED.
Branch: docs/chatgpt-pro-lab-preparation-20261213. Base reviewed: 8dca65218eb1d31686084a659fd6272e4d92e342.
This draft is a preparation record, not an authoritative source-code claim or a LAB PASS.

## Owner request and delivery boundary
The owner authorized his own ChatGPT account for a MYWORKSTATION LAB test.
Commercial target: one-time MyWorkStation module at 300 EUR without an additional monthly MyWorkStation fee.
Do not infer the account's exact plan from that request. Verify the plan and eligible connection capabilities in the official UI before acceptance.
Existing ChatGPT subscription, platform usage limits, infrastructure/maintenance costs, review eligibility and pricing-policy compliance remain separate dependencies.

## Access and source preparation
The selected development executor repeatedly failed at startup with HTTP 502, including this attempt.
GitHub connector access works. Main remains at the reviewed revision above.
The current AGENTS.md, COMMON_WORK_RULE.md, ACTIVE_WORK_2026.md, OPEN_WORK_TRACKER.md and PENDING_WORK.md were retrieved for preparation.
No dedicated ChatGPT Pro LAB integration claim was identified by focused keyword review; this is not a blanket claim that all assistant or payment scopes are free.
Existing internal assistant, owner-payments, OCR and bank-import assignments remain protected.
Before any source/config/schema change, publish a narrowly scoped claim in the authoritative tracker on main and complete the repository's pre-change evidence gate.
No deployed revision, live LAB identity or historical LAB acceptance was verified during this preparation.
The failed executor does not authorize bypassing local validation, CI, deployment guards or financial before/after evidence.

## Proposed first implementation
Use the existing repository. Do not create another production service or repository.
Add an initially disabled integration adapter; keep current POS, BackOffice, authentication and licensing behavior intact.
Initially expose read-only connection identity, explicitly selected LAB store, synthetic fixture preview and preview-result retrieval.
Keep the adapter unmounted from production until source review, automated checks, exact-revision installation and LAB acceptance are complete.
A synthetic preview milestone is not an accepted public app submission: publication requires a complete, reliable product under current OpenAI review rules.

## Login and authority
OAuth 2.1 authorization-code flow with PKCE S256, protected-resource and authorization-server metadata.
User authenticates only on the real MyWorkStation authorization screen; never request passwords, OTPs, API keys or broad administrator tokens in chat.
Reuse existing identity and role verification through a scoped integration grant.
A grant must bind company, the verified LAB store ID, the authorized user, allowed actions, expiry and revocation.
Resolve IDs from authenticated server state. Never trust a store name or model-supplied company ID.
Do not assume Super Admin can act as another owner through this integration.
Read and write scopes must be separate; future write tools must recheck grant, current role, selected store and entitlement at execution.
Private custom MCP availability on a managed workspace does not prove availability on the owner's personal ChatGPT account.
Public directory approval and actual personal-account tool execution remain separate required evidence.

## Proposed tool contract (names are design proposals, not installed endpoints)
| Tool | Purpose | Effect |
| --- | --- | --- |
| lab_connection_status | Return current linked identity, allowed LAB store, grant expiry and capabilities | Read only |
| lab_preview_bank_rows | Validate user-approved synthetic rows in the selected LAB store | Preview only |
| lab_get_preview | Retrieve one authorized, unexpired preview and proposed matches | Read only |
| lab_prepare_settlement | Later phase: prepare exact allocations against current invoice balances | Not implemented |
| lab_confirm_settlement | Later phase: commit only the reviewed allocations with explicit confirmation | Not implemented |

File handling must support explicit user-selected files, bounded size/row count, MIME/content validation and authorized file references.
Do not treat arbitrary model-provided URLs as trusted download locations; use validated platform file references and a bounded fetch policy.
Keep raw bank files and supplier/customer data out of public repository fixtures.
The basic design calls no provider AI API using MyWorkStation credentials.
Parsing, decimal validation, authorization, duplicate prevention and authoritative balance calculations happen on the server.
ChatGPT may propose structured rows or explanations; those remain untrusted input.
No new database DDL may execute from a preview request.

## Synthetic first fixture
Use fictional identities and rows; no real supplier names, account numbers or tax IDs.
| Reference | Direction | Amount EUR | Expected |
| --- | --- | --- | --- |
| LAB-OUT-001 | Outgoing | 250.00 | Single proposed supplier match |
| LAB-IN-001 | Incoming | 250.00 | Excluded from supplier-payment proposals |
| LAB-AMB-001 | Outgoing | 100.00 | Ambiguous match stays unresolved |
| LAB-BAD-DATE | Outgoing | 10.00 | 31/02/2026 rejected |
| LAB-OUT-001 repeated | Outgoing | 250.00 | Duplicate identified; cannot create a second settlement |

Do not deduplicate distinct genuine transfers solely by equal date, amount and beneficiary.
Require a scoped bank transaction identity or an explicit ambiguity-resolution workflow.
Do not pass these fixtures through the existing production preview-bank route.

## Preserved findings from the earlier local source audit
At base 8dca65218eb1d31686084a659fd6272e4d92e342, isolated calls to the existing bank parser showed sign loss (-250 and +250 both became 250), an unrelated supplier score of 45 for an empty beneficiary, and rollover of 31/02/2026.
The preview-bank route also contains ALTER TABLE. No new replay or production invocation was performed in this draft.
These are prerequisites for any future reuse, not changes made by this PR.
Kiosk preview/import is a distinct flow and must not be relabeled as bank reconciliation or invoice settlement.

## Acceptance and evidence
1. Local/runtime tests: expired/revoked/wrong-audience grant, other-company/store access, strict dates, directions, ambiguous matches and file limits.
2. CI: repository-required checks on the exact source revision; no CI-only result may be called LAB PASS.
3. Personal-account check: owner installs an eligible integration and authorizes LAB access; capture plan/surface and actual tool invocation without recording secrets.
4. File check: synthetic Excel produces the expected preview; same result can be exported to Excel/PDF through the chosen workflow.
5. Future write acceptance: record fresh LAB before values, one explicit action, after values and IDs; verify the unaffected control and repeat protection.
6. Cost check: measure added infrastructure, storage and maintenance; no promise of zero operating costs or perpetual compatibility.

## Release and monetization dependencies
Current official documentation allows public plugins subject to review and account availability.
Custom private MCP connections are documented for Business/Enterprise/Edu.
Current plugin guidelines restrict digital-service sales in the plugin and ChatGPT-specific surcharges.
The 300 EUR commercial design requires validation as an existing MyWorkStation entitlement with no ChatGPT-specific surcharge.
Do not present that interpretation as approval.
Execution of money transfers is outside scope; future payment tools record an already-made payment in MyWorkStation.

## Observed outcome and single next action
This PR changes documentation only; there is no executable application, OAuth registration, deployment, account link, settlement or LAB PASS.
Next action: restore a working development executor, reconcile source ownership/evidence, publish the narrow claim, then implement the disabled read-only LAB adapter and its tests.
No additional owner approval is required for that preparation. User authorization through the official account-linking UI is deferred until the integration actually exists.

## Official references
- https://help.openai.com/en/articles/20001256-plugins-in-chatgpt
- https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt
- https://developers.openai.com/plugins/build/auth
- https://developers.openai.com/plugins/reference
- https://developers.openai.com/plugins/deploy/submission
- https://developers.openai.com/plugins/plugin-guidelines

## 13/12/2026 — Executor recovered; narrow source claim
The environment now executes commands. Prior workspace was absent; the existing repository was re-cloned.
CI run 49097775644 for preparation head 2f40442facf6af87043f9ed8c850dd7a7760fd0d completed SUCCESS. It was documentation-only: build-and-test and wholesale-isolated-lab were SKIPPED, not source-test PASS.
Owner /root claims only the new unmounted synthetic preview core, new dedicated tests and local fixture runner on feat/chatgpt-lab-preview-core-20261213. No existing shared payment/auth routes are claimed or changed.
Current records and instructions were read locally. Baseline remains 8dca65218eb1d31686084a659fd6272e4d92e342. No deployed or LAB revision has been verified; all live acceptance remains NOT TESTED.
Protected behavior: existing POS session/backup fix, tenant permissions, payment deduplication, fiscal/stock state, internal assistant and Kiosk import remain untouched.
Implementation boundary: no HTTP endpoint, OAuth authorization server, real bank file processing, financial writer or mounted production route in this first causal change. Verified caller context is a future host responsibility; unit fixtures must not be presented as real authentication.
The authoritative tracker and pending roadmap identify the narrow owner; claim takes effect only after this documentation PR merges on main. Source work starts after that merge, not before.
