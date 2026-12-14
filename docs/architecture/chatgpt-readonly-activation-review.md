# Read-only ChatGPT module — activation review, 14 December 2026

Status: INACTIVE CANDIDATE / NOT HOSTED ACCEPTANCE. Owner /root, CHATGPT-MWS-REAL-01, source PR #4713. Existing actual Owner/Super Admin report and native Excel/PDF evidence remains valid. No repeated financial action is required.

## Concrete installation boundary

The proposal server/prisma/chatgpt-delegation.proposed.sql creates four dedicated tables: ChatgptOAuthActor (disconnect epochs), ChatgptOAuthGrant (sealed original identity and expiry), ChatgptOAuthToken (hashed one-use codes/access/refresh lineage), and ChatgptOAuthRequest (sealed pending authorization with hashed CSRF/cookie). No native table is altered. The proposal is not an executable runtime installer. No production DDL has been authorized or executed in this batch.

The crypto factory requires a dedicated32-byte base64url key and a random external restore epoch (22–128 base64url characters). Provision these through the existing secret mechanism only after the supported restore protocol is enforced. Neither may be sourced from the restored database or committed in Git. Every supported restore must rotate the external epoch before enabling this connector or exposing restored grants. Key/epoch rotation intentionally requires new user consent. Never fall back to an old key, to shared integration keys, or to the RAM prototype after a durable-mode error. This source batch provides the primitive but NOT the deployment/restore guard.

The repository exposes bounded cleanup: batch1 default, max10, binding-specific, dedicated auth tables only, transaction10s/lock2s/statement5s, SKIP LOCKED. It preserves actor epochs and all active refresh replay lineage. It is not scheduled or invoked in production. Review the existing worker lifecycle before choosing a caller; do not create a paid service or change the separately owned backup workflow as an incidental module edit.

## Required activation evidence

1. Supported restore path enforces epoch rotation and keeps the connector unavailable until verified. Restore an isolated snapshot containing an old grant and prove it is rejected under the new external epoch. Crypto unit tests alone do not satisfy this.
2. Review exact four-table SQL and install through the normal approved schema process; verify current schema without startup or HTTP DDL. Keep rollback as connector-disable, not native business-table rollback.
3. Provision dedicated secrets outside this chat. Add explicit default-OFF runtime selection and fail-closed handling confined to this connector; preserve existing native auth and app availability. Do not silently downgrade scopes or consent.
4. Exercise isolated bounded cleanup, then schedule through an existing approved lifecycle without changing backup or POS behavior. No business records are read for this maintenance.
5. Exact source/main CI, guarded release, exact deployed health revision, then one grouped hosted connection/restart/revocation/export acceptance. Reuse earlier report/file evidence where the behavior is unchanged.

## Product and authority bounds

The refresh chain remains capped by the original native session and signed JWT (current native policy12h); it does not provide unlimited or independent30-day access. Native logout/revocation/role/company/store/module checks remain effective. Request5min and code60s deadlines are unchanged. Only configured native actors and currently supported roles are admitted; no partner/manager is coerced into Owner.

The source adds no external AI-provider calls or new billed infrastructure. The commercial target is300EUR setup/one-off and no module monthly fee; no catalog price, entitlement or charge is activated by this candidate. Actual customer's ChatGPT availability/installation and native permitted reader roles remain separate open acceptance items. Financial modifications, payments, imports, uploads, approval and record linking are excluded for every connector role.
