# POS shift and return history search

## 15/12/2026 — POS-SHIFT-HISTORY-SEARCH-01 · ASSIGNED /root · NOT TESTED

Owner /root, source `fix/pos-shift-history-search-20261215`. Independent bounded continuation of the shared POS read-list experience: owner reports the older 16.50 EUR sale cannot be reached after the 50.50 EUR cancellation. Source diagnosis: `/sales/recent` hard LIMIT 50, no older-page/search controls in either shift timeline or return flow. Add bounded server-side retrieval by page/search and chronological ordering, scrollable responsive controls within current selected store and original OPEN shift. Preserve previous POS-SHIFT-LOAD-01, No33/35, existing fiscal/internal return, permissions/terminal and duplicate gates, ledger totals and EFTPOS history; do not change connectors, payment/refund/fiscal actions or shifts. Real incident availability NOT TESTED. Before source, this documentation claim must merge. Required isolated synthetic coverage >50 rows, amount/time/receipt search, chronological order, same company/store/terminal/shift, role and stale requests, mobile/desktop scrolling; no real financial mutation. Checkpoint `CHECKPOINTS/CHANGES/2026-12-15-pos-shift-history-search.md`.

Baseline main cb2aeab4c67ba4861be4c8f63538edf9f43e6dfa. No source changes and no production transactions. Previous FTEXT-INTERNAL-RETURN and POS-SHIFT-LOAD-01 remain protected.
