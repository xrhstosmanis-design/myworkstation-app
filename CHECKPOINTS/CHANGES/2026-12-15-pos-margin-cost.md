## 15/12/2026 — NEGATIVE-MARGIN-WARNINGS-01 · POS statement timeout · ASSIGNED - /root · hosted LAB NOT TESTED

Branch `codex/pos-margin-cost-once-20261215` from 23092641. On 15 Dec at 10:50:47 EET the POS margin warnings read reached PostgreSQL 57014. Materialize the filtered prices once and retain the existing cost rules, response and timeout. Local synthetic PG17/18 checks passed. Await CI, hosted LAB and separately authorized deployment with read-only confirmation in the affected environment. No live changes. See CHECKPOINTS/CHANGES/2026-12-15-pos-margin-cost.md.

## Evidence and limits

Prisma P2010 with SQLSTATE 57014 at readNegativeMarginWarnings in the POS catalog. No store attribution or evidence this blocked checkout. The representative read-only EXPLAIN shows five correlated cost chains after inlining. The incident plan and exact load are unknown. This is separate from the backup lock investigation and the purchase foreign key incident.

## Reproduction and verification

Two new assertions fail on the original code, including 5 instead of 1 audit scans in PostgreSQL EXPLAIN. Run NODE_ENV=test with a disposable local test DATABASE_URL and node --test server/test/negative-margin*.test.js. 7/7 passed on each PG17 and PG18. Check the DB test ran without skips. It creates temporary tables in a transaction.

Additional isolated benchmark, no customer data. Generate 1,100 active items with 1.24 gross at 24% VAT and 4 approved purchases each for 1.10 net. Include 64,000 unrelated audit records and 86,000 unrelated movements plus one matching pack correction per item. Index movements by store and product, ANALYZE temporary tables. EXPLAIN ANALYZE showed 5,500 → 1,100 movement lookups. Two trials per engine took 190–207 ms before and 60–65 ms after. Same total and first page at fixed time. To simulate a slow dependency, use a temporary view over matching corrections with a STABLE unitCost identity function calling pg_sleep(0.0005). Original readNegativeMarginSnapshot hit P2010/57014 on both engines. Candidate returned the same page and 1,100 total in 2.86 s and 2.58 s within the original 5 s limit. The delay is synthetic. No assertion about production response times.

## Next

Review CI on the PR head. Verify the warnings list, pagination, search, store isolation and financial permissions in the hosted LAB. Require explicit production approval. Confirm the affected request in existing production logs before declaring it resolved. Rollback by reverting the service change through the normal approved release process. No migration, no backup action.
