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

## 14 Dec 2026 11:10 Athens · #4678 · OPEN

The previous 8c2c6fce passed all five CI jobs. Broadening the local reader to
the other preparation tables reproduced two additional 55P03 failures in
the same cold POS modifiers route. An ALTER on StorePreparationBatch.saleId
waited even though the column existed. After guarding the four columns,
the redundant DROP TRIGGER on PreparationStockConsumption waited instead.
Both waits were reproduced only in isolation. No production attribution.

Check live attributes before adding missing columns and preserve an exact
enabled movement trigger. The native regression checks both trigger OIDs,
disabled trigger repair and partial column repair. It passes independently.
Combined with #4689 and #4677 on 4915d36f, 52 tests passed on PostgreSQL 18.7
and the 84-statement regression passed. With four concurrent table reads,
the cold POS modifiers and expense categories GETs both returned HTTP 200 on
17.12 and 18.7. With AccessShareLock held on all 179 synthetic public tables
on 18.7, both GETs returned 200 within 50 ms total, zero waits in 15 samples.
Only the requests ran under the held locks, after startup. No dump, external
store write, restore or production action. Full export overlap and checkout
at the hosted LAB and actual store confirmation remain untested.

## 14/12/2026 22:06 Athens · No 1 · /root · #4678

At 21:22:18 Athens, StoreOperatorAudit DROP TRIGGER acquired its lock after 4222 ms. Both observed statements waited on the same backend. One checkout took 5375 ms during that minute and succeeded. Temporal overlap alone does not establish cause. No link to a backup established.

Synced main 9a3f2448 into this branch and preserved the runtime patch and concurrent tracker edits. Added a targeted reader on StoreOperatorAudit alone before the wider test. The actual old statement reproduced 55P03 on isolated PostgreSQL 18. The two updated suites passed together (3/3 on each of PostgreSQL 17 and 18). A separate combined local fixture with #4678, #4689, #4694, #4699, #4714 and #4715 under reads on 185 tables returned checkout 201, POS and BackOffice 200, one synthetic 3 EUR sale, matching ledger and zero queued exclusive locks across 37 samples on each version. No provider, production change or backup run. Await new CI, hosted LAB and approved rollout before store verification.
