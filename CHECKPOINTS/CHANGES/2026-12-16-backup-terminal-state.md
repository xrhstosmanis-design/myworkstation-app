# BACKUP-01 · 16/12/2026 04:08 Europe/Athens · #4722

Owner 09/DBA /root · fix/platform-company-startup-lock-20261214 · AWAITING LAB
Coordinator 01 owns integration with #4735. Single joint run reserved for 05 after isolation approval.

## Change and scope

With the previous upsert, late STARTED callbacks cleared completed evidence. If all successful acknowledgments were lost, the sender exit trap could overwrite success with MONITOR_SUCCESS_NOTIFY_FAILED. These are synthetic reproductions. They do not establish the cause of earlier interrupted jobs.

Make the decision in the existing PostgreSQL ON CONFLICT statement under the row lock. Bind run ID to start time, object key and app revision. Permit an initial receipt, normal completion and identical terminal retries. Conflicting callbacks return HTTP 409 and leave the existing receipt intact. An earlier failure stays recorded even if a different terminal result arrives later. Such conflicts need separate reconciliation against object evidence. No schema, schedule, sender, signing or permissions changes.

## Evidence and remaining gates

- Parent 93bf8d76268bb8b0dd67b2addfbc209c223a49de. The synthetic single-user PostgreSQL 17.12 and 18.7 SQL regression ran against the extracted DDL and upsert in disposable clusters without network access. Each went from 8/18 to 18/18. Covers missing start, independent runs, late and contradictory callbacks, error, digest and bigint preservation.
- Existing monitoring contract 5/5. New Prisma integration test uses a transaction-local temporary table on isolated CI only. Skipped in the offline harness. Check the hosted CI on this exact head.
- Functional LAB acceptance pending. Verify HTTP responses and the ledger after lost acknowledgments, delayed start and failure retry on the admitted synthetic build. No inference of actual restore, store availability or production readiness. No production operation, deployment or cron change.

## Rollback

Revert this code and test delta on the isolated branch if needed, then repeat isolated CI and review. No database rollback or rewriting of historical receipts. No merge or activation.
