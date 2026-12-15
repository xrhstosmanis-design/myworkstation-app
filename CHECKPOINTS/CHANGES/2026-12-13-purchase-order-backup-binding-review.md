# Purchase-order lock fix — review one recovery-package source hash

## 13 December 2026 — No. 1 · Review requested

This is a documentation step for [draft PR #4656](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4656). The purchase-order lock fix stays on `fix/purchase-order-backup-locks-20261212`. The request covers one metadata entry in the existing inactive company recovery proposal. Existing owners retain the company lifecycle, backup execution and store acceptance work.

The [new full CI run](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/49069576426) tested draft head `3c97eb197c5d1699f92fb39c3d06ab0b0626e820` against `8dca65218eb1d31686084a659fd6272e4d92e342`. Four jobs passed. The build job built its recovery image and reported eleven failed compatibility, packaging and native installation tests. The verifier refused the updated bytes of `server/src/routes/purchase-orders.js`.

## Exact scope and evidence

- Review only `sourceHashes["server/src/routes/purchase-orders.js"]` in `ops/backup/lifecycle/backoffice-company-compatibility.proposed.json`.
- The current hash, also verified against `main`, is `f95c520323a6cf25c07d0ab0d0df8b8538eb622f70fc45afcd860b6134221741`.
- The candidate hash is `5993eae7975127aea73cdda7eaadc909b1f79c264377a6d6933f8f0e146562c3`. Recomputed all 68 source hashes against the exact draft head. The purchase-order route is the sole mismatch.
- Within that route, eleven calls in schema initialization change from direct execution to the existing audited bootstrap helper. The SQL bytes and the rest of the route match `main`. In isolated PostgreSQL 18.1, the integrated fix preserved schema and records across 84 existing statements and allowed concurrent reads while the legacy path queued behind a reader.
- Replacing only the candidate hash in an isolated copy passed 12 checks, including one native PostgreSQL compatibility test. The actual recovery-image test was skipped locally. It and the three native recovery tests in the full CI run still need a clean run for the reviewed hash.

## Verification after review

After this documentation review is incorporated, verify the current source hash again on the final candidate tree and update that single entry in the draft fix. Preserve BASE, CAPTURE and CURRENT_CAPTURE plan and review hashes, active execution guards, and the other 67 source hashes. Keep `executionEnabled`, `productionActivated` and `eventReportVariantsPrepared` false. Run the existing full CI, including the actual recovery image and native installation tests. Record the separate functional LAB result before reporting store acceptance.

Procedure reference: [previous single-entry review](2026-12-07-pos-draft-supplier-permission-claim.md). This review proposes no change to infrastructure, production configuration or backup scheduling.
