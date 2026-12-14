# Real MyWorkStation adapter — initial read implementation

CHATGPT-MWS-REAL-01, retained /root. User's overall requirement is full native business access. This commit implements the real-read foundation, NOT that entire requirement. Hosted real-data connection/acceptance NOT TESTED. Existing synthetic LAB stays separate and unchanged.

## Wired reads

`mws_connection_status`, `mws_list_stores`, `mws_sales_totals`, and the existing native cash_review/sales_by_product/stock_by_product/sales_by_store/consumption_details/business_records sources are exposed through typed `mws_` tools. Explicit selected-store or central all-stores context is mandatory. General sales totals use canonical per-store `readSalesAnalysisReport` with `strictRead`, exact Greek calendar bounds, observed-through time, source completeness and reversals. Product/family/category/applied-offer matching uses the existing native reader. Unknown/missing/partial sources do not become zero totals. Quantities with different units are not aggregated.

Platform access uses the native Platform Assistant authority/session. Owner access uses native Owner Assistant session/module/store policy and actual persisted own-store authorization; foreign model-supplied company selection is rejected. This initial owner adapter therefore retains the native AI_OWNER_ASSISTANT/underlying-module entitlement requirements; it does not invent a separate licensing bypass. Partner/staff identities are deliberately NOT admitted until their separate native permission adapter is implemented.

`mws_export_report` builds actual XLSX/PDF from the already-read report through `buildAssistantReportFile`. No `/ask` or model/provider call occurs. Reports/files are memory-only, grant-bound, expire within5 minutes and are reauthorized for render and download. Opaque download links are temporary bearer file capabilities; possession permits download only while the original delegation and store rights still validate. Do not log them. There is no public persistent report bucket or base64 payload in model output.

## Authentication and activation

Separate issuer `/chatgpt-workstation`, resource `/chatgpt-workstation/mcp`, scope `mws:read`, PKCE S256 and exact ChatGPT callback. Never broaden `lab:preview` or relabel its synthetic app. Consent explicitly says real data, enabled read capabilities, native actor scope and remaining unsupported actions. It delegates the ORIGINAL first-party bearer through the ORIGINAL auth middleware; no fabricated Owner/support JWT or model-controlled identity. This bearer remains only in bounded in-memory private code/grant state and never enters MCP output, metadata or exports. Native session/role/version/MFA/actor allowlist are checked repeatedly. Grant expiry <=15 minutes, pending request5 minutes, code60 seconds, restart invalidates all. No refresh/persistence, multiple instances or commercial availability guarantee yet.

Default OFF. Existing application startup is preserved if configuration/dependency loading is absent or invalid. Explicit settings: `CHATGPT_WORKSTATION_ENABLED=true`, `CHATGPT_WORKSTATION_PUBLIC_ORIGIN`, `CHATGPT_WORKSTATION_ALLOWED_ACTOR_ID` (one verified current user in this initial install), `CHATGPT_WORKSTATION_CLIENT_ID`, `CHATGPT_WORKSTATION_REDIRECT_URI`. Save config without unpinned auto-deploy; require full source/main CI and existing guarded release. Actual authorization to real financial data requires the user's explicit new consent after the reviewable implementation is deployed. No production config is enabled by these source changes alone.

## Still OPEN for full requirement

Read-only replacement for legacy daily-cash endpoints (their GET handlers run lazy schema initializers); native business mutations/payments and their per-operation confirmation/idempotency/audit adapters; original uploads; partner/staff rights; product/customer/other unsupported business modules; durable/longer delegated sessions; real hosted report/file verification, distribution and €300 full-module commercial acceptance. Registered readers are not a claim that every actor has every store/module right. Financial writes are false. No generic URL, SQL, shell or arbitrary native mutation executor exists.

Local injected and loopback SDK tests are not hosted LAB/business PASS. Follow current checkpoint and publish a scoped manual/operator PDF only after actual hosted acceptance. Existing native financial/fiscal/backup modules and their owners stay unchanged.

Audit correction: legacy cash_details is neither advertised nor callable. Its existing native UI/API stays unchanged; only the new read-only adapter refuses the schema-initializing route. cash_review and selected cash-shift/business records remain available through their existing read-only sources.
