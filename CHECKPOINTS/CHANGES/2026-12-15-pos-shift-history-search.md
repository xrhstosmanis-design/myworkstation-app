# POS shift and return history search

## 15/12/2026 — POS-SHIFT-HISTORY-SEARCH-01 · ASSIGNED /root · NOT TESTED

Owner /root, source `fix/pos-shift-history-search-20261215`. Independent bounded continuation of the shared POS read-list experience: owner reports the older 16.50 EUR sale cannot be reached after the 50.50 EUR cancellation. Source diagnosis: `/sales/recent` hard LIMIT 50, no older-page/search controls in either shift timeline or return flow. Add bounded server-side retrieval by page/search and chronological ordering, scrollable responsive controls within current selected store and original OPEN shift. Preserve previous POS-SHIFT-LOAD-01, No33/35, existing fiscal/internal return, permissions/terminal and duplicate gates, ledger totals and EFTPOS history; do not change connectors, payment/refund/fiscal actions or shifts. Real incident availability NOT TESTED. Before source, this documentation claim must merge. Required isolated synthetic coverage >50 rows, amount/time/receipt search, chronological order, same company/store/terminal/shift, role and stale requests, mobile/desktop scrolling; no real financial mutation. Checkpoint `CHECKPOINTS/CHANGES/2026-12-15-pos-shift-history-search.md`.

Baseline main cb2aeab4c67ba4861be4c8f63538edf9f43e6dfa. No source changes and no production transactions. Previous FTEXT-INTERNAL-RETURN and POS-SHIFT-LOAD-01 remain protected.

## Source candidate — 15/12/2026

Claim #4747, docs CI 49641082657 SUCCESS merged d0768cef8a6c3d92037fe8aca3ee081394d9e3d7 before source.

The shared route retains the 50-row legacy response. New explicit history reads use 51-row fetch/50-row pages, stable sale ID tie-break, search before limit (amount, Athens HH:MM and receipt substring), and eligible open-shift return candidates before limit. The modal never changes fiscal/financial action methods or permissions; existing internal return/write gate remains authoritative. Search in shift timeline focuses on sales; ordinary EFTPOS and ledger entries remain shown when query cleared. Page cap 10000, search 120 characters. Refresh starts from page one.

Local Node24: 38 relevant tests PASS, 4 native SKIP, 0 FAIL; separately actual tagged route query on isolated PGlite synthetic fixture 2 PASS including 66 additional rows and exact 16.50/15:28/receipt. Client production build PASS. Browser geometry test unavailable in this executor (Chromium wrapper reports missing binary), therefore desktop/mobile browser acceptance NOT TESTED; require full CI and normal LAB. No live read of the original incident, no production financial/state actions, no connector alterations, no deployment.

## Compact geometry correction — 15/12/2026

Original candidate PR #4748 head 9b6a7c6466d6340dc68839eddb607613a44a11de, CI 49642084963. Wholesale isolated LAB failed before role initialization: Chromium Target.createTarget timeout; core job still running when the local isolated browser was provided. Exact old return fixture failed at 683x512: the details panel covered the search input. The fix is scoped to the <=760px display: non-shrinking vertical flex flow and modal-main scrolling, preserving separate bounded sale list. Local Chromium 158 with the same mounted fixture/geometry assertions over CDP (local headless-shell does not implement --dump-dom) now passes six geometry groups, 26 viewport cases including 390x844 and 360x640 and the 50-sale shift timeline search/last-sale reachability. Existing customer/holds/mixed/supplier geometry preserved. CI includes the new viewport/shift cases. Local only, no hosted LAB or real store action. Require green CI on exact new head and normal guarded release.
