# Company bootstrap lock during deployment

14/12/2026 23:06 Europe/Athens · No 1 · ASSIGNED - /root · fix/platform-company-startup-lock-20261214

At 22:49:59–22:50:06 the startup ALTER for Company.active waited 8.303 s. Seven Company readers queued for up to 8.252 s. All eight columns already exist. No evidence that this caused a failed checkout or was triggered by a backup.

- Resolve the same Company relation via pg_catalog and skip existing columns. Preserve all eight legacy definitions, defaults, order, IF NOT EXISTS race protection and error propagation. No changes to permissions, actions, payments or cron.
- Reproduced 55P03 at platform-bootstrap.js:19 in the original full ensurePlatformSchema on local PostgreSQL 18 with an active reader and 500 ms lock timeout.
- The same seeded startup passed with the reader open on PostgreSQL 17 and 18. The regression exercises missing and dropped columns, defaults, custom values, the original timeout and repeat startup. Focused suite including commercial plans, access, email, pilot and designer tests passed 22/22 per version with no skips.
- Pending CI, review, hosted LAB and separately approved rollout. Verify startup logs, POS and BackOffice on the affected environment before closing. No live changes, backup or restore. Rollback by reverting this isolated change restores the prior lock risk.
