# Company bootstrap lock during deployment

14/12/2026 23:06 Europe/Athens · No 1 · ASSIGNED - /root · fix/platform-company-startup-lock-20261214

At 22:49:59–22:50:06 the startup ALTER for Company.active waited 8.303 s. Seven Company readers queued for up to 8.252 s. All eight columns already exist. No evidence that this caused a failed checkout or was triggered by a backup.

- Resolve the same Company relation via pg_catalog and skip existing columns. Preserve all eight legacy definitions, defaults, order, IF NOT EXISTS race protection and error propagation. No changes to permissions, actions, payments or cron.
- Reproduced 55P03 at platform-bootstrap.js:19 in the original full ensurePlatformSchema on local PostgreSQL 18 with an active reader and 500 ms lock timeout.
- The same seeded startup passed with the reader open on PostgreSQL 17 and 18. The regression exercises missing and dropped columns, defaults, custom values, the original timeout and repeat startup. Focused suite including commercial plans, access, email, pilot and designer tests passed 22/22 per version with no skips.
- Pending CI, review, hosted LAB and separately approved rollout. Verify startup logs, POS and BackOffice on the affected environment before closing. No live changes, backup or restore. Rollback by reverting this isolated change restores the prior lock risk.

## 15/12/2026 04:02 Athens · #4722 follow-up · No 1 · ASSIGNED /root

Same platform-bootstrap.js startup path. Original 73c0f824 CI passed but the next ALTERs still waited on readers. On standalone local PG17 and PG18 the full seeded ensurePlatformSchema passed with a Company reader but hit 55P03 after 500 ms with each separate reader of Store, User or PilotStoreProfile (lines 45, 49, 98). Production catalog read found all 19 columns present (8, 2, 5, 4 respectively by Company, Store, User, PilotStoreProfile). No new production failure attributed to these statements.

Guard the 11 remaining column additions by catalog lookup on the same connection context. Preserve SQL order, types, defaults, IF NOT EXISTS, missing-column repair and failure propagation. Access rules, pilot values, MFA and seed logic unchanged. No deployment, cron operation or restore. Reverting this PR brings back the old lock risk.

Local verification on each PostgreSQL version passed 31/31, including repeat startup with each reader held, the checked-in concurrent schema regression and commercial, pilot, email, designer and access tests. Local harness uses synthetic data. Hosted LAB NOT TESTED. Await new CI, review, hosted LAB with concurrent POS and BackOffice reads and separate authorization before rollout. Verify exact revision and store flows before closure.
