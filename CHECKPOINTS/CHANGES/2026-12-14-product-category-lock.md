# Skip redundant ProductCategory legacyCode ALTER behind concurrent readers

Owner /root · fix/product-category-lock-20261214 · 14/12/2026 20:03 Athens · No 1 · PARTIAL

At 19:53 Athens, PostgreSQL logged a 4599 ms wait for the redundant category ALTER and 1189 ms for the category reader. The column already exists. This occurred separately from the earlier RBS rejection. No backup causation established.

Guard only the exact ProductCategory.legacyCode TEXT definition through executeHotTableBootstrap. Missing columns use the original DDL. Other SQL keeps its old path.

The regression failed before the fix with 55P03 on isolated PostgreSQL 17. The local PG17 and PG18 concurrency suites passed after the change with 85 statements. The old ALTER queues and blocks a third reader. The guarded version allows reads and preserves the schema and data. Unit tests for route and helper passed. Pending CI, hosted LAB and authorized rollout with read-only observation of category access. Keep the backup cron suspended.

No production writes, deployments, cron changes or backup runs. Rollback before release by discarding this branch.

14/12/2026 21:08 Athens · 7a0e93f2 CI 49355440636 succeeded (5/5). The isolated Render backup LAB report records ten category reads during a synthetic dump with the category guard. Merged main 96b4ed4d into this branch preserving both work entries. No runtime edits in conflict resolution. Repeat CI pending. Production remains unverified.
