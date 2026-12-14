# No. 1 · Cold checkout and shift overview · 14 Dec 2026

Assigned /root on fix/checkout-overview-locks-20261214. Independent of backup worker #4679. No evidence attributing live incidents to this test.

Reproduction on synthetic PostgreSQL 18 with main 0ddaed31 and #4677, #4678, #4689. Install the existing schema, open a shift and restart the local app. Hold ACCESS SHARE on 185 public tables. In parallel request a cash checkout, ledger overview, modifiers and expense categories. The checkout exceeded its 3.5 s deadline. PostgreSQL reported a 3459 ms wait for the redundant CashShiftSession.openedByName ALTER and 3457 ms for a read behind it.

Use the current client's catalog check for six exact definitions on CashShiftSession, BankLedgerEntry and Sale. Keep original creation for missing columns, unknown SQL, indexes, duplicate-sale controls, fiscal and tenant checks. A genuinely missing column still needs DDL and can wait.

With this patch in that combined fixture on PG17 and PG18 the checkout returned 201, reads succeeded and one sale of 3 matched the ledger. No pending AccessExclusiveLock sampled. A separate duplicate attempt correctly returned 409. The focused regression covers installation, concurrent reads, dropped-column repair and unrecognized SQL. Combined local checks passed 59/59 plus the existing 84-statement schema test.

Await CI and hosted verification. This test simulates reader locks only. No backup, restore, production write, release or change of service state.
