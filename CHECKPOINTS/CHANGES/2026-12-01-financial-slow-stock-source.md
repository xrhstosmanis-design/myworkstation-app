# FINANCIAL-SLOW-STOCK-01 — Source candidate

01/12/2026 · /root · feat/financial-slow-stock-20261201 · #4414. Claim #4415 merged1c6f0aebe before source. Independent financial integration; No31 LowValueProductsPanel, original reader/endpoints and previous PASS unchanged.

New selected-store calendar report: active tracked stock strictly>5 and configurable gross sold native-unit quantity<=2 by default; zero included, returns separate. Parameterized single aggregate SQL; half-open Europe/Athens calendar bounds; current stock snapshot disclosed separately, no historical end-month stock claim. Name/SKU/barcode search and complete filtered print. Source caps at10000 with explicit error rather than partial list; unsupported units and malformed values disclosed/excluded.

SuperAdmin/Owner and explicit MANAGER read grant, separately explicit email grant; LOW_VALUE_PRODUCTS licensing preserved. New capabilities declared, no grants or recipient/settings changes. Fresh read/scope/grant verification before response and email; immutable report hash, scoped unique audit attempt and operation ID prevent concurrent/repeated SMTP submission, UNKNOWN never automatically retries. Manual email sends full current filtered report as plain text with explicit recipients. Monthly CASH supplement uses existing authorized delivery slots/recipients and immutable payload validation; gated by store/company licensing, source failure distinct from zero. Monthly defaults stock>5/sold<=2; manual filters do not alter monthly policy.

Local validation: 7/7 pure/reader, actual mounted Financial Reports UI and actual HTTP handler tests PASS; production frontend build PASS. Native isolated PostgreSQL test added (awaiting CI database). Existing ungenerated local Prisma dependency retained; no Prisma CLI generation, telemetry retry, production DB, actual email, stock/price/payment/invoice/fiscal mutations. Full CI, guarded deployment, actual LAB/Owner/Manager/inbox acceptance remain NOT TESTED. No financial or USER PASS closure/manual claim.

Next: full PR CI including native PostgreSQL/auth/automatic-report regressions, repair failures, full main CI and official guarded install, grouped read-only hosted acceptance and simple installed-scope operator PDF. Owner retained until complete/handoff.

## Review follow-up before release

Local7PASS repeated after review. Explicit future-period rejection, real scoped store name lookup for email/print, read-only lifecycle capability routing, server/toolbar refresh, 50-row UI pagination with complete print/email, stable monthly fingerprint when only the clock advances. Source data changes remain bound to a new snapshot; clock-only drift must not invalidate an eligible immutable monthly delivery. Still not installed/NOT TESTED in hosted roles.

Final local review: refresh/version identity suppresses stale export controls immediately; concurrent identical manual email requests submit SMTP once in the actual handler test. Local7PASS again. No additional runtime scope or real outbound action.

## Pack-source reconciliation

Review found that a separate POS package SaleLine records the package product, while immutable PosPackageStockPosting records the base product and signed stock quantity. Summing base-product SaleLine alone would create false low/zero demand. The independent reader now detects optional package sources, normalizes by recorded posting quantity/identity, excludes virtual package products and flags missing historical posting evidence instead of inferring today's conversion. All caller values remain bound parameters; only trusted static table variants are composed in SELECT SQL. The isolated native SQL fixture includes sold package24 versus current conversion6, virtual stock999 and unchanged table digests. Added pure source-variant/partial-source guard test. Local8/8 focused cases and2/2 existing function-catalogue tests pass; source remains NOT INSTALLED until final full CI/guarded release. Final toolbar/pagination styles match existing44px financial controls and preserve existing default report selection. Prepared operator guide is explicitly a draft, not an activation claim.
