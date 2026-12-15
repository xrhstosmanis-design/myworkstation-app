## 15/12/2026 12:06 EET — Backup No 1 · ASSIGNED - /root · codex/backup-invoice-schema-readers-20261215

Independent invoice schema lock follow-up from the 11:33 LAB handoff. Scope limited to skipping installed PurchaseOrder.reopenVersion and InvoiceStockExclusionEmail.messageId/lastFailure ALTERs. No change to dispatch, checkout, posting or backup jobs. Separate from #4694, #4714 and #4722. Checkpoint CHECKPOINTS/CHANGES/2026-12-15-invoice-schema-readers.md. Local PG17.12 and PG18.7 PASS for the two invoice guards with concurrent readers, empty queue and partial schemas. Production, combined hosted LAB and private restore NOT TESTED. Await CI and review. Use invoice-only.patch once alongside #4694 and #4714, never apply the older overlapping patch as well.

## Scope and evidence

Based on 23092641, assigned in f5906c3b. The two service blobs match the reviewed 11:33 invoice-only.patch (47f8d1b3 and ae737cad). The older 2.52 GB synthetic Render LAB restore used a different composition. No claim that these two statements alone explain the production incident.

ADD COLUMN IF NOT EXISTS still requests an exclusive lock when the column exists. The draft initializer and the email sweep check pg_attribute on the visible relation. Ignore dropped attributes. Preserve original DDL when any required column is missing. Existing tables with installed fields avoid these ALTERs. This does not change delivery, payments or cron behavior.

## Verification

Run node --test server/test/invoice-schema-readers.test.js with NODE_ENV=test and a disposable localhost test database. Two tests failed before the patch on PG17 including 55P03. Both passed on PG17 and PG18 with no skips. With ACCESS SHARE held, each original ALTER times out after 500 ms and both guarded paths proceed. Additional handoff test ran both original functions and both revised functions on fresh PG17 and PG18 with 450 ms lock_timeout, verified missing columns, dropped lastFailure and zero sends. No live actions or dump.

## Next steps

Review CI and check the unified candidate in an isolated hosted environment before requesting production approval. Check installed columns and concurrent POS/BackOffice reads. Verify private storage and isolated restore separately. Keep the production cron suspended. Rollback through an approved revert of the two guard changes. No migration.

## 15/12/2026 12:25 EET · CI follow-up

Run 49515371085 on 06ab2cce failed five myDATA tests. Their mock query handlers treated the new PurchaseOrder.reopenVersion catalogue probe as a document query or an unexpected statement. Reproduced 15/20 before. Both fixtures now assert the inspected table, column, live attribute and empty parameters, then model an installed column. Existing business assertions retained. 20/20 myDATA plus 2/2 database schema checks per isolated PostgreSQL 17 and 18, no skips. No runtime change in this follow-up. Await full CI on the new head and hosted acceptance.
