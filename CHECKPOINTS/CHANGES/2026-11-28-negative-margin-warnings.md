# POS and invoice negative-margin warnings



## 28/11/2026 — NEGATIVE-MARGIN-WARNINGS-01 / ASSIGNED / BEFORE SOURCE

Owner /root / feat/negative-margin-warnings-20261128. Explicit new request: POS operators see products with negative margin and can inspect them in authorized Warehouse; invoice matching and finalization visibly warn about negative-margin products. Current main/history, complete rules/ownership/active/historical/pending registries and relevant cost/stock/invoice readers inspected; no negative-margin warning assignment found. Purchase writers, supplier packaging aliases, role/delegation, reports and all other owners retain their scopes. NOT TESTED / NOT INSTALLED. [Checkpoint](CHANGES/2026-11-28-negative-margin-warnings.md).

Scope: add a read-only, company/store-scoped POS warning list (no purchase-cost disclosure in the POS catalogue), with genuine product IDs and existing authorized Warehouse access. Preserve sale/fiscal/receipt flow; warning does not block POS checkout or grant new permissions. Bounded/paged reads, refresh throttling/cache and stale company/store/token rejection are required for24-hour stores.

Invoice scope: existing shared Purchase Orders inspection/detail and line matching UI in BackOffice/POS; display a negative-margin line/list warning and explicit continue-or-correct prompt before finalization/invoicing. Use current persisted draft economics and selected-store retail, proposed retail when applicable, VAT-exclusive revenue, sequential discounts/excise and verified base-unit package quantities. Unknown/missing cost, invalid packaging, credit/return or non-positive selling price must not be fabricated as a valid negative-margin percentage. Other fiscal/identity/myDATA/header/stock/mapping validations and idempotent writers remain unchanged. Existing document approval flow will be inspected for an equivalent read-only warning hook if separately exposed.

Runtime paths expected: new bounded shared margin warning math/read service and read routes; existing store-pos catalogue router/POS panel; existing POS Warehouse overlay for a real product handoff; Purchase Orders read detail/preview and common invoice installer. Any Warehouse cost-expression extraction must preserve its existing SQL semantics and be reused for base-unit cost warning evidence, not change accounting or historical-cost policy. Existing permissions, selected-store VAT override, credits, genuine unknown cost and supplier pack/code mapping remain protected. No auto price/stock update, production invoice finalization, migration, mail, paid scaling or grant.

Before-source evidence: POS already warns for negative stock but has no negative-margin flag. Warehouse current margin is net retail minus effective normalized purchase cost; its package-correction/evidence path must be preserved. Purchase Orders UI is shared by POS and BackOffice and exposes matching, finalize and invoice actions. Final source/path selection follows current supported authorization hooks.

Validation planned: pure net/VAT/discount/excise/package/zero/unknown cases, native PostgreSQL store/company/product/cost evidence with immutable before-after controls, mounted POS and actual invoice warning/continue/cancel/stale-scope behavior, plus required full CI and exact guarded release. Existing confirmed sales/native Warehouse card passes remain protected. Common user visual acceptance later; CI is not financial LAB PASS.


## 29/11/2026 — NEGATIVE-MARGIN-WARNINGS-01 / EXPANDED CLAIM / BEFORE SOURCE

Owner /root retained, branch feat/negative-margin-expanded-20261129. Explicit user approval: «Εγκρίνω τη δημοσίευση κώδικα και τεχνικών καταγραφών στο δημόσιο GitHub xrhstosmanis-design/myworkstation-app και την εγκατάσταση μετά τους ελέγχους». Expand the original POS/invoice warnings with a selected-store Financial Reports button, SuperAdmin/Owner and explicitly granted Manager access, real Warehouse card/purchases handoff, and a monthly negative-margin supplement through existing eligible monthly store email and recipients. No duplicate scheduler, recipient expansion, financial transaction, production grant, migration, price/stock change or diagnostic email. Preserve peers' report, permission, packaging and invoice writer scopes. Previous unpushed source was lost after workspace reset; rebuild current main and verify afresh. NOT IMPLEMENTED/NOT INSTALLED. Owner retained; next action merge expanded claim before source, implement, validate and guarded release. Common grouped visual acceptance later.


## 29/11/2026 — SOURCE PREPARED / AWAITING FULL CI

Owner /root / feat/negative-margin-expanded-20261129 retained. Expanded before-source claim PR4360 green CI46283031360 merged d3be28d66a7841f0f3bdef0f62efb51a85056d25 before rebuilding source. Explicit public publication and post-check installation approval is recorded above.

Fresh implementation: paged/throttled selected-store POS names/SKUs-only warnings; existing Warehouse handoff through operator inventoryPos access; financial negative-margin button with its own financial-negative-margin.read permission (SuperAdmin/Owner or explicitly granted Manager), name/SKU search, true native Warehouse card/purchases read-only handoff. Existing Warehouse unit-cost SQL extracted verbatim, including corrected package postings; VAT-exclusive retail, store VAT overrides, latest approved non-credit evidence and actual packaged base units used. No fabricated unknown/zero/gift/credit margins.

Saved invoice matching displays affected lines; FINAL/INVOICED and standalone approval require a fresh read-only same-store preview and explicit continue on negative lines. Cancel, missing verification, modal closure and stale context cannot call the existing writer. Existing fiscal/payment/stock/mapping/idempotency writers and peer assignments remain intact. Standalone matched draft preview is separate from the successful save.

Monthly analysis is an immutable fingerprinted supplement of existing enabled/eligible MONTHLY CASH mail, using existing configured recipients, slots and delivery authorization. No separate scheduler, recipient/grant change or automatic activation. Explicit current-price/current-last-purchase snapshot disclosure; not historical sales loss. Bounded first200 rows with total and full-report guidance; unknown/unavailable source is disclosed, never zero. Savepoint restores a failed optional reader without aborting the existing monthly transaction.

Fresh checks: focused91 tests /89PASS /0FAIL /2optional native skips; the new native PostgreSQL19 test executed separately1PASS/0FAIL/0SKIP, verified immutable source counts/amounts, store/company/product isolation, package correction and4x6 normalization, store VAT0, credits/unknown costs, pagination/literal search and3000-product indexed query under5000ms; failed optional query recovered inside the same transaction. Additional mounted financial/POS and actual GET handler suite2PASS/0FAIL. Existing shared invoice FINAL/INVOICED, standalone approval, revoked financial grant and stale-store tests passed. Monthly payload/mail transport fixture confirms one existing-slot email contains the supplement and rejects scope tampering before send. Build PASS12.93s/TABLE_SERVICE entry-jEZpXtUp.js; diff check PASS. No production mail, financial transaction, price/stock/grant mutation or migration. No financial LAB/USER PASS.

Full exact-head PR CI, main CI and guarded production installation remain pending. Single next action: publish source, require green full CI, merge and verify exact production health/bundle. Grouped manual acceptance later.


### Matching entry review

Actual separate entryLinesGrid now prepends the same saved negative-margin warning, so matching entry and the full order editor both show affected products. Its own rendering test verifies escaped names; actual FINAL/INVOICED controls remain covered. Earlier attempted string insertion missed the existing local columns declaration; corrected before installation. Additional actual matching grid test and invoice controls2PASS/0FAIL. PR4361 full CI must validate the updated exact head. No writer change.


### Full CI integration follow-up

PR4361 head7fb534b2 full CI46284896287 completed7542tests:7518PASS/20FAIL/4existingSKIP. Failures were reviewed in complete logs, not ignored: the existing inactive COMPANY compatibility packet still bound the previous purchase-orders source bytes; extracted Warehouse SQL tests still looked in the route; two synthetic native readers lacked the existing production VatDepartment table; VM/editor fixtures omitted new helper bindings and the explicit preflight response; native card assertion needed to preserve the new basic/purchases tab argument. Updated those fixtures/assertions with the actual dependencies and preserved their original fiscal/stock/role/source controls. Refreshed only the already-bound purchase-orders SHA in the inactive compatibility packet; all other source hashes, profile selectors, executionEnabled/productionActivated, ownership and existing rollback gates unchanged. No new backup capability, activation or migration.

The financial report controls now remain above its result table; snapshot view does not ask for an unrelated sales date range. Fresh follow-up suites:65PASS/0FAIL/2local-only native-image skips;41PASS/0FAIL;27native PostgreSQLPASS/0FAIL/0SKIP including old monthly-audit/ALFA19 paths and immutable controls; actual mounted report layout1PASS/0FAIL. Final local build13.17s PASS/TABLE_SERVICE entry-dGiysfOj.js; diffcheck PASS. Full CI must now validate the corrected exact head. No production mutation or LAB PASS. Owner retained; next action updated PR CI, main CI, guarded installation.


### Final permission-review catalogue entry

Corrected-head CI46286486691/head9a22e4f7 completed7542tests:7537PASS/1FAIL/4existingSKIP. The only failure required every existing store capability to retain its explicit review catalogue entry. Added financial-negative-margin.read as STORE/read to the existing backofficeFunctionCatalogue, using the shared key/label. Catalogue discovery remains non-authoritative, no automatic grant and no COMPANY capability. The exact failed catalogue test suite now2PASS/0FAIL; no assertions weakened. Prior backup/native/role/amount failures are green in this complete CI run. Next: full final-head CI and guarded release; no production installation yet.


## 29/11/2026 — TECHNICALLY INSTALLED / AWAITING GROUPED VISUAL ACCEPTANCE

Owner /root retained. Source PR4361 final head50ca9297d925d244d7a3ea70c9e9510d8bde6cbe merged main5e663ad5c622d367507b73764f751e63f49be46f. Full PR CI46288165666 and exact MAIN push CI46289651947 SUCCESS:7543server tests/7539PASS/0FAIL/4existing optionalSKIP;8backup tests/8PASS/0FAIL; all five jobs, build and browser checks green. Guarded Deploy workflow46293051420 selected validated source5e663ad (workflow context2e65618 is a subsequent docs-only commit), verified eligible full MAIN CI and freshness, preserved rollback checkpoint and pinned the existing hook. Deploy job141440805444 SUCCESS; Render dep-dc66i66i0phs73fvhtpg LIVE at2026-11-29T18:09:13Z. Independent public health ok=true/revision5e663ad5c622d367507b73764f751e63f49be46f; served bootstrap main-Dn27hmgi.js loads actual entry-IEDxnKCy.js (3173063 decoded characters), verified financial-negative-margin.read, margin-warnings and negative-margin markers in the actual served entry. Previous healthy revision01e23d1f6edc72edef28d2199d26a5d93dd98a2a retained by the workflow artifact.

Installed: POS advisory list (checkout remains available); actual saved invoice matching warnings plus fresh FINAL/INVOICED and standalone approval continue/cancel guards; Financial Reports > Είδη με αρνητικό margin with name/SKU search and actual read-only Warehouse basic/purchases cards; Owner/SuperAdmin or explicitly granted Manager selected-store read. Monthly current negative-margin snapshot is included only through already-enabled/eligible monthly CASH email using existing recipients and delivery slots. No new scheduler, activation, grant, recipient, immediate mail, price/stock change, migration or business test transaction. CI/health/served bundle are technical evidence only; no grouped USER/financial LAB PASS and no claim of first monthly delivery.

Single next action: grouped user visual acceptance after Ctrl+F5 of the installed POS/invoice/report flow and the next configured monthly delivery. No per-screen approval requested. Owner retained until that acceptance; peer scopes and manual PASS registers preserved.
