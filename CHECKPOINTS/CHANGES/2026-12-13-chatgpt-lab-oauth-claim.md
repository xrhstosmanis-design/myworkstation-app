# CHATGPT-PRO-LAB-02 — OAuth/MCP source claim

13/12/2026 Europe/Athens. Owner: retained /root. Source branch feat/chatgpt-lab-oauth-mcp-20261213.
Status: CLAIM BEFORE SOURCE / NOT IMPLEMENTED / LAB NOT TESTED.
Base: 8dd70e0d831f2b1208bb8c4a2d2eb97103a694dd. Earlier unmounted synthetic core #4662 full CI passed, with receipt #4663. Existing assistant/payment scopes remain protected.
Current instructions, active/tracker/pending records and the two prior ChatGPT checkpoints were reviewed locally. There is no actual account-linking LAB PASS to supersede.

## Bounded implementation
New modules under server/src/integrations/chatgpt-lab for public-client predefined registration, explicit consent through the existing authenticated session, PKCE S256, bound single-use codes, short-lived opaque tokens, revocation and no refresh tokens. State is bounded/in-memory for a single-instance LAB experiment; restart invalidates links. No durable financial/security schema is introduced.
Use official @modelcontextprotocol/sdk (version checked 1.32.2) with stateless Streamable HTTP, existing fixture-only core and no financial tools. Reject arbitrary files/URLs/rows and cross-company/store access.
Read current UserSession/User/Store/Company/module rows on consent and token/tool use. Pin verified LAB IDs, expected company/store names and an explicitly configured allowed actor. Reject support/impersonated/operator/staff identities. Reuse existing auth middleware without changing its behavior or 2FA.
New consent page uses the existing first-party session, explicit allow/deny and same-origin anti-CSRF checks. No password/OTP collector or new login method.
Only changes to existing runtime surfaces: one additive, default-disabled bootstrap call in server/src/index.js and pinned SDK dependency in server/package.json. No unrelated source or existing policies changed.
Default false means no active routes or SDK load in ordinary startup. Explicit enablement and exact actor/client/redirect values are a later controlled LAB installation step, not inferred or provisioned by this claim.

## Verification
Tests must exercise real SDK client/server over loopback HTTP, metadata, PKCE success/failure, redirect/resource/client binding, code replay/concurrency, grant expiry/revocation/session changes, role/LAB isolation, no arbitrary tool/file inputs and default-disabled startup. DB adapters are unit-tested with isolated fixtures; actual account/DB/LAB acceptance remains separately NOT TESTED until observed.
Full repository CI on exact source, then guarded installation and actual eligible personal ChatGPT login before any connectivity claim. Source/module tests are not LAB PASS.
No deployment, environment mutation, grant creation for a real user, file import or financial action is authorized by implementation tests. User already authorized the eventual own-account LAB test; credentials must use official UI only.

## Official references checked
https://developers.openai.com/plugins/build/auth
https://developers.openai.com/plugins/build/mcp-server
Predefined public OAuth clients and PKCE are supported. Actual personal-account eligibility, publishing/review and the 300 EUR commercial model remain unverified dependencies.

Next: merge this documentation-only claim after its checks, then implement the bounded modules and tests. Retain owner across turns and keep previous verified core behavior.
