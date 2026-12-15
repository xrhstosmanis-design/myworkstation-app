# ChatGPT LAB preview integration

The fixture preview core remains dependency-free. The optional HTTP runtime adds
OAuth 2.1 PKCE and official MCP SDK Streamable HTTP. Ordinary startup does not
load the SDK or mount routes: `CHATGPT_LAB_PREVIEW_ENABLED` defaults to false.

## Local verification

```sh
node --test server/test/chatgpt-lab-preview-core.test.js server/test/chatgpt-lab-oauth.test.js server/test/chatgpt-lab-http.test.js
node server/scripts/run-chatgpt-lab-preview.mjs
```

The local runner uses a fictional authorizer and is never a login/service entry.
HTTP integration tests use an actual SDK client and loopback HTTP, with isolated
session/database fixtures. These tests are not real-user, database or LAB acceptance.

## Required controlled installation

Only the existing MyWorkStation service/repository is used. Before enabling:

- Verify the exact deployed revision and the real owner/session through the existing secure UI.
- Set `CHATGPT_LAB_PUBLIC_ORIGIN` to the canonical HTTPS origin, without a trailing slash.
- Set `CHATGPT_LAB_ALLOWED_ACTOR_ID` to that verified user's application ID.
- Configure a predefined public OAuth `CHATGPT_LAB_CLIENT_ID` in the OpenAI app management UI.
- Copy the exact callback shown there into `CHATGPT_LAB_REDIRECT_URI`. Only the supported ChatGPT HTTPS callback paths are accepted; no guessed callback or arbitrary redirect.
- Enable `CHATGPT_LAB_PREVIEW_ENABLED=true` only through the existing guarded LAB installation process, with current module/role/identity evidence.

Invalid or incomplete configuration leaves the existing application running and
mounts no LAB integration routes. No credential, account ID, grant or environment
value was provisioned during source tests.

The issuer is `<origin>/chatgpt-lab`; the resource is `<origin>/chatgpt-lab/mcp`.
Discovery is at `/.well-known/oauth-authorization-server/chatgpt-lab` and
`/.well-known/oauth-protected-resource/chatgpt-lab/mcp`. OAuth endpoints under
`/chatgpt-lab/oauth/` are authorize, context, consent, token, revoke and disconnect.
MCP accepts POST only; it has no SSE session or financial writer.

The consent page reuses the first-party MyWorkStation `token` session and the
existing authentication middleware. Passwords and OTPs are entered only through
`/platform-admin`. Cookie/CSRF/origin checks protect explicit consent. The normal
application session token never becomes the MCP bearer or leaves MyWorkStation.
Only a separately issued resource-bound opaque token is given to the OAuth client.

Every consent, exchange and bearer use checks the actual active UserSession,
version, user role, password-change state, Super Admin MFA if applicable, fixed
LAB store/company identity and current CASH_CONTROL entitlement. Staff, support,
operator and owner-company impersonation contexts are rejected. Only the pinned
user can authorize the fixed LAB. Existing authentication/licensing is reused,
not modified or bypassed.

## Scope and limits

Only `lab_connection_status`, `lab_preview_bank_rows` (built-in fictional fixture)
and `lab_get_preview` exist. Tools cannot receive arbitrary rows, files, download
URLs, company/store selectors or settlement commands. The status tool indicates
that account linking is implemented only after a real HTTP bearer has passed
the authority checks; this does not assert that a ChatGPT account has connected.

Requests, single-use codes and opaque grants live in bounded memory, for a
single-instance LAB experiment. Requests expire in five minutes, codes in one
minute, tokens within fifteen minutes and the parent session expiry. There are
no refresh tokens. Restart or another process cannot reuse a link; reconnect is
required. This is not durable production multi-instance OAuth infrastructure.
Revocation, session logout/version/role changes and explicit disconnect deny
further access. In-flight consent/exchange cannot recreate disconnected grants.

The core uses a bounded expiring preview cache and copied results. Matching is
fictional/exact; it does not allocate invoice balances. Repeated transaction IDs
within a preview stay unresolved. Persistent financial idempotency is not implemented.

No database schema creation, real bank-file parser, financial write, provider AI
API, real invoice/stock/fiscal operation or paid module activation is included.
Personal ChatGPT eligibility, external registration/review, actual owner consent,
Android/browser usage and real LAB acceptance remain unverified until observed.

## Read-only deployed endpoint check

After the guarded deployment, run:

```sh
node tools/chatgpt-lab/check-installation.mjs https://myworkstation-app.onrender.com EXPECTED_REVISION
```

This requires the exact healthy revision, JSON OAuth/resource metadata, public-client
PKCE S256 and an anonymous MCP 401 challenge. It supplies no account token and
executes no authenticated tool. A passing endpoint check is not account/LAB acceptance.

The optional `ui_locales` authorization hint sent by ChatGPT is accepted as a
bounded language-tag list and ignored. It does not change the fixed Greek
consent UI, access policy, tenant, client, callback, PKCE, resource or scopes.
All other unrecognized authorization parameters still fail closed.
