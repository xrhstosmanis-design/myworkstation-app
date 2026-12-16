## 14/12/2026 19:01 Athens · No. 1 · ASSIGNED /root · fix/http-conflict-observation-20261214

Group otherwise invisible HTTP 409 and 5xx responses by fixed service labels. Synthetic tests only, hosted LAB NOT TESTED. See CHECKPOINTS/CHANGES/2026-12-14-http-conflict-observation.md. No production changes.

The Render status counters recorded 2,692 conflicts between 18:04 and 19:00 Athens. The existing six route timings report only status classes. One checkout 4xx in the same interval cannot explain the total. No attribution to a specific store or conclusion about card settlement.

Keep the existing latency metrics. Emit MWS_HTTP_ERRORS per active fixed group per busy minute on the next completed API response. Include window bounds and 409/5xx totals only. Unknown API groups are folded into other_api. No additional queries, timers, request data, payment changes, retries or lock changes. A process exit may drop the open window. No inference about requests that never reach Express.

Local verification on the branch module, with synthetic traffic
- Before: 3 new failures and 4 existing passes. After: all 7 pass including mounted Express, bounded grouping, redaction, aborted requests and sink failure.
- Isolated PG17 and PG18 synthetic checkout fixture using the combined lock-test workspace, with the monitor window shortened only locally. One duplicate 409 counted per run, no store ID, both distinct purchases accepted once, ledger 9 and POS/BackOffice reads 200. This exercise did not reproduce the source of the production conflicts.
- CI pending. No rollout or backup. Hosted LAB and production attribution remain open. No changes to fiscal device locking, store rights or records.
