## 14/12/2026 15:01 Athens · No. 1 · ASSIGNED /root · fix/cash-paper-verify-readers-20261214

Isolate concurrent StoreLifecycleFence readers during cash-paper VERIFY only. Preserve exclusion of writers, full installation lock, lifecycle checks and transaction retries. No production changes. See CHECKPOINTS/CHANGES/2026-12-14-cash-paper-verify-readers.md. Hosted LAB NOT TESTED.

At 14:41:41 Athens PostgreSQL logged a 1056 ms wait for RowShareLock on StoreLifecycleFence during deploy 29f90a8c. Three PIDs queued. The blocker disconnected when cash-paper startup reported ready. Correlation and a local reproduction, not proof of the blocker SQL or failed store sales.

Use SHARE ROW EXCLUSIVE NOWAIT on the fence only for explicit VERIFY. This allows generation FOR SHARE reads while blocking writers and competing verification. Keep the execution lock exclusive. Missing tables fail closed. No change to INSTALL, serializable isolation, advisory locking, enrollment, guard validation, manifests or backoff.

The new concurrent synthetic test reproduced 55P03 before the patch on PG18. With the patch the read completed under an open verifier on PG16/17/18. A writer, competing verifier lock and execution transition were denied. Before and after snapshots matched. No optional price checker tables in this new test. Unmodified PG16 local suite 20/21 because this embedded build adds pg_attver metadata to the legacy all-tables fixture. In a separate local copy normalizing only this synthetic metadata, 21/21 on PG16 and PG18. No adapter changes in this PR. Stock CI and hosted acceptance pending. No rollout or backup.

## 14/12/2026 16:07 Athens · #4704 CI follow-up

In run 49293187861 the concurrent reader regression passed. The build job reported eleven COMPANY failures. Reproduced the stale executor digest locally. Reviewed the change to installed VERIFY against the prior executor. Refreshed only that digest in the inactive COMPANY proposal. All 68 bound files match. Both executionEnabled and productionActivated remain false.

24 selected checks passed on each of isolated PostgreSQL 16 and 18, including the native COMPANY schema check and concurrent VERIFY. Excluded the recovery Docker image test and the legacy all-tables retry fixture. The latter still fails on local embedded PostgreSQL with extra pg_attver metadata and passed on stock CI before this digest update. No catalogue checks relaxed. Updated CI and hosted LAB acceptance pending. No production changes, backup or restore.
