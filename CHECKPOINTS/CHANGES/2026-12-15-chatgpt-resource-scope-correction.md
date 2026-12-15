# CHATGPT-MWS-REAL-01 — resource-only read scope with explicit renewable consent

ASSIGNED /root retained on feat/chatgpt-resource-scope-20261215. Pre-change standards review #4729 merged e8347851df97fb65ea651a4f6cbfb68f43a82e51. Public technical implementation and synthetic evidence only; private account/connection acceptance records remain outside this repository.

## Bounded protocol correction

Durable authorization uses mws:read as its sole protected-resource scope. Discovery continues to advertise authorization_code and refresh_token grants; protected metadata, challenges, access-token scope and the stored grant binding consistently use the read resource permission. Additional write, LAB, arbitrary or unadvertised offline scopes are rejected. The current predefined OAuth client can therefore authorize using its read permission without being forced to request a refresh mechanism as a resource permission.

Renewal is still explicitly shown on the existing native consent page and requires a fresh valid consent flow. Original native session/JWT expiry, current roles/company/store access, fixed client/redirect/resource, PKCE/CSRF, one-use codes, hashed-token storage, encryption/external restore epoch, actor disconnect and refresh replay protection are unchanged. Prototype tokens are not converted into durable grants. There is no independent30day/permanent access. No auth schema/key/flag, native data, role/entitlement, backup/restore, protected runtime/start command or peer feature change. The existing synthetic restore-proof fixture now requests the read resource scope; this patch does not change restore mechanics or claim a new production restore.

## Exact local validation

Node20.20.2, fresh isolated PostgreSQL16.16:21PASS/0FAIL/0SKIP across durable OAuth, runtime/restore-control boundaries and the unchanged native startup-catalog coexistence regression. Actual loopback HTTP regression verifies read-scope authorization renders the explicit native-expiry consent form, protected metadata/challenge expose only mws:read, anonymous initialize401, official SDK exchanges a one-use code and rotates a refresh token while both returned scopes stay read-only, and revoke rejects access. Additional native case proves an existing prototype read token is not upgraded into a renewable grant without fresh consent. Existing replay, native expiry, actor disconnect, native-revocation and crypto checks pass.

Broader connector suite92PASS/0FAIL/2nativeSKIP (94total). The native cases above were independently executed with an actual isolated database; skips are not claimed as native acceptance. An initial sparse local checkout omitted shared code/font assets; restoring the tracked inputs made the unchanged export tests pass. No assertions, timeout or product source were changed to excuse a test failure.

## Evidence and remaining gate

Primary public protocol references are recorded in the preceding standards review: MCP Refresh Tokens guidance treats offline_access as optional client behavior and excludes it from protected-resource requirements. This correction follows that contract while retaining explicit lifetime consent; no browser URL modification or client account recreation is part of the fix.

Full source CI, combined-main CI, normal guarded release and exact deployed revision are still required before fresh hosted acceptance. Source/local tests are not a hosted login, customer-owned ChatGPT, partner/manager, financial report or commercial PASS. Keep earlier scoped real Owner/report/export evidence without duplicate financial operations. The existing module remains OPEN under /root. Single next action: full CI on this candidate, merge/release after green, then one normal read-only client authorization through its existing UI. No forced production restart or real transaction merely for diagnostics.
