# TICKETS-ACHARNON-01 — implementation, 11/12/2026

Owner /root; issue #4649; branch `feat/acharnon-ticket-balance`. Continues the published claim #4650 (main 48755a6909b78763692885ab6789e65bc456d106). No competing ticket implementation found. Status: LOCAL CHECKS PASSED / CI AND LAB NOT TESTED. This is not financial or physical LAB acceptance.

## Resulting behavior

Selected-store BackOffice Expenses & Payments → Εισιτήρια. Delegated staff see the same component in Payments with `payments.read`; mutations additionally require the new explicit `payments.tickets-manage` grant. Existing presets are not automatically expanded. Persisted role/company/store/module checks run inside the writer transaction before idempotent replay. Owner/Manager/Admin and scoped Super Admin use ordinary authentication; Store Mode operators are refused.

One opening inventory records precise Athens wall time, actual machine balance and existing product IDs with counted printed quantities and face values. Missing initialization is unknown, not zero. Older completed sales appear separately and never consume the opening count again. Later existing completed Sale/SaleLine rows supply sold quantities and receipts. Monetary returns do not assert physical resale; counted reusable returns, losses and differences use reasoned adjustments. No Sale, Payment, StoreTransaction, StockMovement or fiscal document is created by the ledger.

A top-up links one existing confirmed, unreversed SupplierPaymentSettlement/StoreTransaction from the selected store. Existing OTHER_EXPENSE records are excluded. The ordinary supplier payment handles cash/bank funding first; ledger linkage never dispenses cash again. Actual credit, paid amount, evidence reference and server-derived cash/external source remain separate. Changed/reversed source payments raise a reconciliation warning without pretending the machine automatically refunded credit. A linked payment is not released for reuse by a ledger reversal.

Recorded printing deducts actual machine charge and adds printed quantities; it does not operate a physical printer. Historical face values remain separate from actual sale receipts and printing charges. Append-only corrections/reversals retain actor, event time and record time, plus atomic StoreOperatorAudit. Scoped unique keys, advisory serialization and actor/payload-bound receipts prevent repeated or concurrent requests from duplicating entries. Uncertain browser submissions survive remount in sessionStorage with the same key; definite server rejection permits editing. Store/API changes invalidate old responses.

## Schema and lifecycle boundaries

GET is read-only and never bootstraps schema. The first authorized writer installs additive TicketAccount/TicketLedgerEvent tables in its own transaction. Both are explicitly generation-scoped; stale lifecycle requests are rejected before schema/writes/replay. Existing lifecycle manifest/executor rules are unchanged. The closed fresh/reset catalogue will refuse the new tables until their ownership is separately reviewed and classified; do not bypass that blocker or claim fresh/reset acceptance. No production migration, reset, financial write or real-store initialization was executed during development.

## Validation and protected behavior

- Work-safe frontend build passed (ordinary bundle-size notices only).
- 47 targeted unit/UI/regression checks passed, 1 PostgreSQL-only test skipped locally. Includes existing payments, payroll launchers, function permission catalogue and global Athens clock policy.
- The exported production SQL contract ran successfully against isolated embedded PostgreSQL (PGlite), with no production connection. Covers missing/open inventory, product/payment tenant isolation, exact baseline boundary, 300 credited −120 printed −20 ×1.20 sold → machine 180 / printed 96 / receipts 24, different credit/paid/face/charge values, mixed denominations, returns, reversal, changed payload, actor mismatch, revoked writer callback, concurrent replay, generation isolation and unchanged payment/sale counts with atomic audit.
- Full local suite was attempted: 7,398 tests; 6,871 passed / 80 failed / 447 skipped on the first attempt. Two new catalogue/clock failures and ten eager-JSX payroll-import failures were fixed and all affected tests passed in the 47-check rerun. The remaining observed failures were native Chromium (the installed launcher points to a missing executable) and an unrelated local OCR/WASM runtime test. Full Node 20/PostgreSQL/browser CI remains mandatory before merge; local counts are not CI PASS.
- Existing POS/fiscal/payment writers, store licensing policy, shared tracker history and current assignments are preserved. The generic client API now attaches HTTP status to its existing Error, allowing definitive rejected writes to be distinguished from network uncertainty without changing its message or successful return value.

## Next action

Run full CI for the exact implementation commit, resolve failures, then follow ordinary guarded deployment. Record the exact active revision before the measured existing LAB acceptance. Required: Owner and Manager access, denied operator and foreign store, one identified baseline/action at a time, before/after cash/control terminal/stock, and first opening/top-up/print/sale/return/reversal deltas. Do not initialize Acharnon or repeat a real sale for evidence. Deliver a simple Greek PDF for the actually activated behavior at final activation; no new manual PASS is asserted here.

## Follow-up verification

The first implementation is PR #4651, head e018063f1dfb7ad04f1a46c4fd63d3aebacfec14. A focused follow-up preserves earlier selected denominations during a second product search and verifies the opening boundary with a non-UTC PostgreSQL session timezone. Final focused rerun: 48 PASS / 0 FAIL / 1 native-PostgreSQL-only SKIP. Embedded PostgreSQL SQL contract passes again, including the Athens-session boundary. Initial full CI is running; no CI/LAB/deployment PASS is inferred.
