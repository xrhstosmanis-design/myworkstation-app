# CHATGPT-MWS-REAL-01 — resource scope interoperability review

ASSIGNED /root retained on feat/chatgpt-resource-scope-20261215. Public technical scope only; account-specific acceptance records remain private. Current source inspection shows durable authorization requires offline_access as a protected-resource permission in addition to mws:read. A predefined OAuth client requesting only the read resource permission therefore cannot enter the authorization flow. This is a standards-compatibility issue in the public implementation; this note contains no account identities, private authorization parameters or live connection details.

## Proposed bounded correction

Use mws:read as the sole resource permission. Continue authorization_code and refresh_token grants, with the existing explicit renewable consent and original native session/JWT bound. Refresh tokens are an OAuth grant mechanism, not additional data permission. No previous prototype grant is upgraded automatically; existing PKCE, CSRF, fixed client/redirect/resource, actor/tenant checks, replay/disconnect/restore control, dedicated auth schema and read-only policy remain protected. No schema/key, role, start command, backup or business record change is in scope.

Add a synthetic actual HTTP/native PostgreSQL regression for this predefined read-scope client: authorization form renders; valid explicit native consent precedes issuance; official SDK receives read-scoped tokens and rotates refresh; malicious scopes/expiry/revocation remain denied. Require full source/main CI and guarded release before new hosted acceptance. Existing actual feature acceptance remains scoped; no new client or commercial PASS is claimed.

Primary public references: MCP 2026-07-28 authorization specification, Refresh Tokens section, https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/basic/authorization/index.mdx : clients MAY add offline_access, while protected-resource metadata/challenges SHOULD NOT require it because refresh tokens are not a resource requirement. OpenAI authentication guide: https://developers.openai.com/plugins/build/auth . These references establish protocol expectations, not actual hosted success.

Single next action: implement the bounded resource-scope correction and synthetic regressions. /root remains responsible. Full client acceptance remains OPEN. Retain private acceptance evidence separately; never publish credentials, authorization state, user identity or connection history here.
