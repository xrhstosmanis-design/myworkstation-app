# TICKETS-ACHARNON-01 — implementation, 11/12/2026

Owner /root; issue #4649; branch `feat/acharnon-ticket-balance`. Continues the published claim #4650 (main 48755a6909b78763692885ab6789e65bc456d106). No competing ticket implementation found. Status: LOCAL CHECKS PASSED / CI AND LAB NOT TESTED. This is not financial or physical LAB acceptance.

## Resulting behavior

Selected-store BackOffice Expenses & Payments → Εισιτήρια. Delegated staff see the same component in Payments with `payments.read`; mutations additionally require the new explicit `payments.tickets-manage` grant. Existing presets are not automatically expanded. Persisted role/company/store/module checks run inside the writer transaction before idempotent replay. Owner/Manager/Admin and scoped Super Admin use ordinary authentication; Store Mode operators are refused.

One opening inventory records precise Athens wall time, actual machine balance and existing product IDs with counted printed quantities and face values. Missing initialization is unknown, not zero. Older completed sales appear separately and never consume the opening count again. Later existing completed Sale/SaleLine rows supply sold quantities and receipts. Monetary returns do not assert physical resale; counted reusable returns, losses and differences use reasoned adjustments. No Sale, Payment, StoreTransaction, StockMovement or fiscal document is created by the ledger.

A top-up links one existing confirmed, unreversed SupplierPaymentSettlement/StoreTransaction from the selected store. Existing OTHER_EXPENSE records are excluded. The ordinary supplier payment handles cash/bank funding first; ledger linkage never dispenses cash again. Actual credit, paid amount, evidence reference and server-derived cash/external source remain separate. Changed/reversed source payments raise a reconciliation warning without pretending the machine automatically refunded credit. A linked payment is not released for reuse by a ledger reversal.

Recorded printing deducts actual machine charge and adds printed quantities; it does not operate a physical printer. Historical face values remain separate from actual sale receipts and printing charges. Append-only corrections/reversals retain actor, event time and record time, plus atomic StoreOperatorAudit. Scoped operation keys, advisory serialization and actor/payload-bound receipts prevent repeated or concurrent requests from duplicating entries. Uncertain browser submissions survive remount in sessionStorage with the same key; definite server rejection permits editing. Store/API changes invalidate old responses.

## Storage and lifecycle boundaries

The existing StoreOperatorAudit is the durable, append-only ticket event stream. One tagged row contains the normalized operation, actor, exact record/action times, generation, fingerprint and operation key; the OPEN event also contains the immutable opening inventory. The same row is the canonical audit, so there is no split ledger/audit commit. Scoped advisory serialization covers opening, idempotency replay, payment reuse and reversals. The existing row primary key supplies the event identity.

Neither GET nor POST installs or changes any relation, column, index, function, trigger or lifecycle profile. Missing canonical audit infrastructure is a 503 for writes, not a schema bootstrap. Existing reset ownership already classifies StoreOperatorAudit as store-owned REMOVE; ticket events retain the same existing archival/reset behavior. Current generation filtering prevents an old opening inventory from reappearing after a reset. Body generation must match the immutable request epoch, and the existing lifecycle fence is rechecked before writes or replay. No production migration, reset, financial write or real-store initialization was executed during development.

## Validation and protected behavior

- Work-safe frontend build passed (ordinary bundle-size notices only).
- 55 targeted unit/UI/regression checks passed, 1 PostgreSQL-only test skipped locally. Includes existing payments, payroll launchers, function permission catalogue and global Athens clock policy.
- The exported production SQL contract ran successfully against isolated embedded PostgreSQL (PGlite), with no production connection. Covers missing/open inventory, product/payment tenant isolation, exact baseline boundary, 300 credited −120 printed −20 ×1.20 sold → machine 180 / printed 96 / receipts 24, different credit/paid/face/charge values, mixed denominations, returns, reversal, changed payload, actor mismatch, revoked writer callback, concurrent replay, generation isolation and unchanged payment/sale counts with atomic audit.
- Full local suite was attempted: 7,398 tests; 6,871 passed / 80 failed / 447 skipped on the first attempt. Two new catalogue/clock failures and ten eager-JSX payroll-import failures were fixed and all affected tests passed in the 47-check rerun. The remaining observed failures were native Chromium (the installed launcher points to a missing executable) and an unrelated local OCR/WASM runtime test. Full Node 20/PostgreSQL/browser CI remains mandatory before merge; local counts are not CI PASS.
- Existing POS/fiscal/payment writers, store licensing policy, shared tracker history and current assignments are preserved. The generic client API now attaches HTTP status to its existing Error, allowing definitive rejected writes to be distinguished from network uncertainty without changing its message or successful return value.

## Next action

Run full CI for the exact implementation commit, resolve failures, then follow ordinary guarded deployment. Record the exact active revision before the measured existing LAB acceptance. Required: Owner and Manager access, denied operator and foreign store, one identified baseline/action at a time, before/after cash/control terminal/stock, and first opening/top-up/print/sale/return/reversal deltas. Do not initialize Acharnon or repeat a real sale for evidence. Deliver a simple Greek PDF for the actually activated behavior at final activation; no new manual PASS is asserted here.

## Exact follow-up verification

PR #4651 retains the original claim and store scope. The final implementation uses only the existing audit infrastructure and enforces both captured request epoch and body generation. It preserves earlier selected denominations during a second product search. The final isolated SQL contract also installs the actual production preparation-stock audit trigger while deliberately omitting preparation/stock tables: ticket events return through its real non-POS guard without accessing stock. A before/after catalogue comparison verifies that ticket operations do not create or alter application tables. The same contract verifies the exact opening boundary with a non-UTC Athens PostgreSQL session timezone.

Focused rerun: 55 PASS / 0 FAIL / 1 native-PostgreSQL-only SKIP. Embedded PostgreSQL contract passes again. Full CI is required for the exact final commit; no CI/LAB/deployment PASS is inferred. Existing payment and sale counts and the unrelated audit event are preserved. No production transaction or new runtime schema is involved.

## Native CI result and Node 20 import correction

CI run 48838147113 at 9dfb1bf executed 7,897 tests: 7,882 PASS, 10 FAIL and 5 SKIP. The production ticket SQL contract passed on real PostgreSQL, as did the new ticket permission/UI/epoch checks. All ten test failures were existing payroll launcher tests: the new dialog installer eagerly imported react-dom/client, which reads navigator when JSDOM supplies window but Node 20 has no global navigator. The installer now loads React, React DOM and the ticket component only when its own button is activated. Existing payroll tests pass 10/10 with global navigator explicitly disabled; ticket checks pass 12/12 with one PostgreSQL-only skip under the same runtime condition. This preserves the existing non-React launcher's import contract.

The separate wholesale browser job failed before application navigation with Target.createTarget timeout during Chromium startup. No gate was bypassed; full CI must run again for the corrected exact head. No merge, deployment, production transaction or claimed LAB PASS has occurred. The actual opening machine balance, printed quantities and count time for Acharnon have been requested and remain pending. A one-page Greek guide is prepared as a draft only, awaiting activation.

## Continuation after full CI PASS

Full CI 48842616082 passed all five jobs for exact head 0611de8098429c24ebcfea6ade13b7a3e3281978. Main subsequently contains e99bc8f (#4652, delegated workforce card actions) and the published ticket handoff #4653. Integration preserves both new workforce actions (`employees.create`, `employees.cards.print`) and `payments.tickets-manage`, with all other default and explicit grants unchanged. The only textual conflict was the capability array. Focused integration checks and the complete frontend build are rerun before publishing this merge. The merged head requires its own CI result; no deployment or real opening inventory is claimed.

Integration validation: 28 targeted ticket/payroll/permission/workforce checks PASS, 0 FAIL, 1 PostgreSQL-only SKIP, with global navigator disabled; full frontend build PASS.
