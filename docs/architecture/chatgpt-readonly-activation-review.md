# Read-only ChatGPT module — activation review, 14 December 2026

Status: INACTIVE CANDIDATE / NOT HOSTED ACCEPTANCE. Owner /root, CHATGPT-MWS-REAL-01, source PR #4713. Existing actual Owner/Super Admin report and native Excel/PDF evidence remains valid. No repeated financial action is required.

## Concrete installation boundary

The proposal server/prisma/chatgpt-delegation.proposed.sql creates four dedicated tables: ChatgptOAuthActor (disconnect epochs), ChatgptOAuthGrant (sealed original identity and expiry), ChatgptOAuthToken (hashed one-use codes/access/refresh lineage), and ChatgptOAuthRequest (sealed pending authorization with hashed CSRF/cookie). No native table is altered. The proposal is not an executable runtime installer. No production DDL has been authorized or executed in this batch.

The crypto factory requires a dedicated32-byte base64url CHATGPT_WORKSTATION_DELEGATION_KEY. Its external restore epoch comes from the existing validated AUTOMATIC_REPORT_ACTIVATION_CONTROL, read-only through readActivation. The supported controlledRestore command already rotates that control before any restore child and again after restore, requires suspension/zero instances, and never resumes automatically. No backup/restore source or automatic-report activation setting is changed. Provision only the dedicated key through the existing secret mechanism after exact source verification. No key or external control may be sourced from the restored database or committed in Git. Key/epoch rotation intentionally requires new user consent. Missing key/control or a durable-mode error must not fall back to the RAM prototype. Explicit CHATGPT_WORKSTATION_DURABLE_ENABLED=true is required; absent/false preserves the existing prototype.

The repository exposes bounded cleanup: batch1 default, max10, binding-specific, dedicated auth tables only, transaction10s/lock2s/statement5s, SKIP LOCKED. It preserves actor epochs and all active refresh replay lineage. Durable authorization begin invokes batch1 cleanup at most once per minute per instance. It uses no startup call, worker or timer. Cleanup is opportunistic: no use means no cleanup until the next authorization. Do not remove active refresh lineage or actor epochs. No new paid service or backup workflow change.

## Required activation evidence

1. Keep the existing supported restore suspension/zero-instance/epoch-rotation protocol. Isolated evidence now includes an actual fresh PG17 dump/revoke/restore of four dedicated tables: old epoch demonstrates resurrection; rotated epoch rejects access/refresh and new consent succeeds. Existing controlledRestore is additionally exercised with injected API/child boundaries, not a hosted production restore. No restore is authorized by this document.
2. Review exact four-table SQL and install through the normal approved schema process; verify current schema without startup or HTTP DDL. Keep rollback as connector-disable, not native business-table rollback.
3. Provision the dedicated key outside chat output after source review and explicit schema authorization. The implemented explicit default-OFF runtime selection fails closed for missing config/schema while sibling health remains200 in isolated HTTP tests; preserve existing native auth and app availability. Do not silently downgrade scopes or consent.
4. Retain the tested bounded begin-time cleanup; it is opportunistic, not a retention deadline or background schedule. No native business record is read for this maintenance.
5. Exact source/main CI, guarded release, exact deployed health revision, then one grouped hosted connection/restart/revocation/export acceptance. Reuse earlier report/file evidence where the behavior is unchanged.

## Product and authority bounds

The refresh chain remains capped by the original native session and signed JWT (current native policy12h); it does not provide unlimited or independent30-day access. Native logout/revocation/role/company/store/module checks remain effective. Request5min and code60s deadlines are unchanged. Only configured native actors and currently supported roles are admitted; no partner/manager is coerced into Owner.

The source adds no external AI-provider calls or new billed infrastructure. The commercial target is300EUR setup/one-off and no module monthly fee; no catalog price, entitlement or charge is activated by this candidate. Actual customer's ChatGPT availability/installation and native permitted reader roles remain separate open acceptance items. Financial modifications, payments, imports, uploads, approval and record linking are excluded for every connector role.
