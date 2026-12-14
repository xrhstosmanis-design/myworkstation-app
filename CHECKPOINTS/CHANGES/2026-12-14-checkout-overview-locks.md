# No. 1 · Cold checkout and shift overview · 14 Dec 2026

Assigned /root on fix/checkout-overview-locks-20261214. Independent of backup worker #4679. No evidence attributing live incidents to this test.

Reproduction on synthetic PostgreSQL 18 with main 0ddaed31 and #4677, #4678, #4689. Install the existing schema, open a shift and restart the local app. Hold ACCESS SHARE on 185 public tables. In parallel request a cash checkout, ledger overview, modifiers and expense categories. The checkout exceeded its 3.5 s deadline. PostgreSQL reported a 3459 ms wait for the redundant CashShiftSession.openedByName ALTER and 3457 ms for a read behind it.

Use the current client's catalog check for six exact definitions on CashShiftSession, BankLedgerEntry and Sale. Keep original creation for missing columns, unknown SQL, indexes, duplicate-sale controls, fiscal and tenant checks. A genuinely missing column still needs DDL and can wait.

With this patch in that combined fixture on PG17 and PG18 the checkout returned 201, reads succeeded and one sale of 3 matched the ledger. No pending AccessExclusiveLock sampled. A separate duplicate attempt correctly returned 409. The focused regression covers installation, concurrent reads, dropped-column repair and unrecognized SQL. Combined local checks passed 59/59 plus the existing 84-statement schema test.

Await CI and hosted verification. This test simulates reader locks only. No backup, restore, production write, release or change of service state.

## 14/12/2026 22:06 Athens · No 1 · /root · #4694

At 21:22:18 Athens, Sale.operationChannel ADD COLUMN acquired its lock after 4771 ms. Both observed statements waited on the same backend. One checkout took 5375 ms during that minute and succeeded. Temporal overlap alone does not establish cause. No link to a backup established.

Synced main 9a3f2448 into this branch and preserved the runtime patch and concurrent tracker edits. Added a targeted reader on Sale alone before the wider test. The actual old statement reproduced 55P03 on isolated PostgreSQL 18. The two updated suites passed together (3/3 on each of PostgreSQL 17 and 18). A separate combined local fixture with #4678, #4689, #4694, #4699, #4714 and #4715 under reads on 185 tables returned checkout 201, POS and BackOffice 200, one synthetic 3 EUR sale, matching ledger and zero queued exclusive locks across 37 samples on each version. No provider, production change or backup run. Await new CI, hosted LAB and approved rollout before store verification.
