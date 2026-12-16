# POS-FTEXT-POLL-09

## 15/12/2026 16:04 EET — POS-FTEXT-POLL-09 · ASSIGNED /root 09 DBA
Branch `fix/ftext-error-poll-pending-index-20261215`. Independent checkout P2028 after the authenticated error-evidence reader held the device row. Limit scope to its existing pending index and synthetic PostgreSQL regression. Keep connector, fiscal, return and authentication behavior unchanged. LAB BLOCKED, no production action.

Passive evidence on 1cdae789 at 15:39:28 EET: 8407.938 ms error lookup, 7010.893 ms CloudDevice FOR UPDATE wait and expired 5000 ms checkout transaction. No personal data in this record. No full LAB acceptance or deployment. Next step: retain the exact selection and prove equivalence and index use with synthetic CI.

## Candidate · 15/12/2026 16:05 EET

The existing partial index FtextCashRequest_register_pending_idx already narrows to pending rows by tenant and store. State REQUIRES_CHECK and absence of the ftextVoid key imply two additional SQL conditions. Stating them explicitly makes the partial index eligible while preserving the original stricter WHERE, oldest-first limit and all post-query device checks. No schema, timeout, connector, payment, refund or fiscal change. This does not claim that all contention is resolved.

Synthetic hosted CI requested: compare original versus new statement for empty and populated results in a temporary PostgreSQL table, two stores, 12,000 history rows, foreign scope and negative cases. Verify plan and local pages. No production query plan tests. LAB NOT RUN. Before release, 01/05 must confirm the common isolated LAB build, exercise concurrent device poll and cash checkout on two synthetic scopes, preserve original evidence/locks and one-sale replay, and capture p95, queue and zero P2028/5xx. Stop on first anomaly. Deployment requires separate approval. Rollback candidate is the prior single SELECT on this branch.
