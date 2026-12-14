# Backup lock guard · 14/12/2026 · ASSIGNED /root

Baseline 1806680be, web revision 5864075 includes #4656 and #4659. POS session and purchase-order ALTER fixes are present. No general restart safety PASS. A queued exclusive change can still block later store traffic behind a long dump. Real scheduler suspended, no production export, changes or restore authorized here. Last verified full archive 12/12 17:19 Athens, 2.51 GB. Keep streaming + encryption, full archive readback, signed status, no retries of dump and no schedule changes. This independent worker control aborts its own local processes rather than changing POS schema or database sessions.

## Local evidence and limits

A dedicated psql observer checks the randomized dump tag and pg_blocking_pids every 250 ms. Its SQL reads PostgreSQL metadata. DUMP_YIELDED_TO_LOCK and LOCK_GUARD_UNAVAILABLE fail the run without a second dump. The worker stops only local dump and uploader children. No server cancellation, schedule, application, database schema, storage policy or credential change.

19 passed, zero failed/skipped with Node 20.20.2 and the following suites

- ops/backup/test/monitor-delivery-retry.test.mjs
- server/test/platform-backup-monitoring-task18.test.js
- server/test/store-lifecycle-scheduler.test.js

The standalone isolated-lock-guard.py passed against PostgreSQL 17.12 with a real pg_dump and exclusive lock request. An independent synthetic session test on PostgreSQL 18.7 used a throttled COPY holding AccessShareLock and the same observer. It ignored an unrelated lock and yielded in all 8 conflicts (16–265 ms including client startup). No claim of full PG18 dump coverage.

Separate isolated PostgreSQL 17.12 exercise using the application's Node entry point, synthetic operator and a local slow stream sink instead of S3. Both dump locks on StoreOperatorSession and PurchaseOrder were observed. During a normal dump the POS login and purchase report both succeeded in 234 ms combined. The 3,036,020 byte archive matched SHA-256 ab59264547c0a92d6dbea123303eb848e0e0ad801fa49252c7ed986d6fd44390, decoded and restored to a fresh local database (182 public tables, 95,000 filler records). During a second dump login and report took 246 ms together. A concurrent cold app startup queued an ALTER on Company.active. The dump yielded with code 13, the wait ended after 116 ms, health responded after 1,515 ms, no pending locks remained and a further login and report succeeded. A smaller preliminary sample finished dumping before restart and was excluded from conflict evidence.

At 07:07 Athens two recent production monitoring records still showed STARTED without completion. Zero pending locks and no active pg_dump observed. No production changes. The observer limits lock exposure, not resource exhaustion, network partitions or unrelated DDL. It adds one connection. Measure database overhead and confirm any failed multipart upload handling in the target environment.

## Remaining

Local branch only. Require review, full CI, verification of the guarded backup image, a coordinated isolated PG18 LAB exercise with POS login, orders and restart, signed failure and success, encrypted readback, and restore on a confirmed isolated destination. No hosted acceptance or authorization to resume. Keep production suspended pending separate decision.
