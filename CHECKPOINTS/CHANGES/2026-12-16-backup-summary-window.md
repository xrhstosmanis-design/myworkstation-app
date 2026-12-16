# BACKUP-01 · 16/12/2026 06:01 Europe/Athens · #4722

Owner 09/DBA /root · fix/platform-company-startup-lock-20261214 · AWAITING LAB
Coordination 01 with #4735. One joint run by 05 after approval.

## Problem and change

The Super Admin monitor lost lastSuccess and could falsely report OVERDUE after 20 later non-successful attempts. This was reproduced in synthetic CI. It does not explain the two known incomplete jobs. Keep the most recent 20 attempts and look up the latest successful receipt only when absent from those rows, in the same SQL snapshot. Keep startedAt ordering with a deterministic runId tie-break. An actual latest failure still takes priority. No schema, job, retention, access, routing or schedule changes.

## Verification

Parent d8781793e19a6e0ec31f5f296325edc6c28706ce. In a network-disabled synthetic harness, run the summary function and its SQL in disposable PostgreSQL 17.12 and 18.7 single-user clusters using a query adapter. 4/11 before, 11/11 after per engine. Includes empty history, no success, 20th/21st/100th positions, ties, multiple successes, in-flight, old and exact four-hour boundary. Existing static contracts 5/5 after supplying the missing run-jobs.sh fixture from the same head. Both Prisma tests require the isolated CI database. New test uses a transaction-local temporary table. Check hosted CI on the exact new head.

## Acceptance and rollback

LAB pending. Confirm UI last success, failure and overdue indicators on an approved synthetic build. No activation, deployment, merge or real backup. Revert this code and test delta on the isolated branch if needed and rerun CI. No data migration.
