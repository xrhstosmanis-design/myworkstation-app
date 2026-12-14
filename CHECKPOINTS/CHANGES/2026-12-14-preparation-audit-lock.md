# No. 1 · Preparation audit trigger · 14 Dec 2026 · /root · OPEN

Scope limited to lazy preparation bootstrap on fix/preparation-audit-lock-20261214 from 1806680be.
Separate from the backup worker guard and hidden-tab POS polling. Render maintenance
06:10–06:12 Athens, no source change. At 06:14:18 PostgreSQL logged a queued
DROP TRIGGER on StoreOperatorAudit (3.404 s total) and a later SELECT FOR UPDATE
SKIP LOCKED (3.195 s). Original holder not identified. No 5xx observed.
The canonical trigger is present. Replacing the function preserves its identity.
Avoid taking an AccessExclusiveLock for an already correct trigger. Keep repair
of a missing or mismatched trigger in a single atomic statement.

Isolated PostgreSQL 17.12 synthetic fixture, no real store calls. The old route
fails with 55P03 on DROP while another transaction reads the audit table.
New bootstrap passes the same test, preserves trigger OID, allows an insert
and locking read, and repairs disabled triggers. Preparation and ticket tests
43 passed, 0 failed, 0 skipped after including the missing sparse checkout UI
and matching the production DB time zone (UTC). Initial Athens DB configuration
failed the adjacent ticket boundary assertion, outside this change.
Pending CI, hosted LAB concurrent POS/BackOffice and full export, production verification.
No deployment, cron operation or restore. No change to stock arithmetic.
