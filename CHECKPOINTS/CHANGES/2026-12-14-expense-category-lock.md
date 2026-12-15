# No. 1 · StoreTransaction / expense categories · 14 Dec 2026

Assigned /root on fix/expense-category-lock-20261214. Only the expense category bootstrap is in scope. Independent of backup worker #4679 and preparation #4678.

At 08:59:30 Athens PostgreSQL logged a 1425 ms wait on the expenseCategoryId ALTER and a subsequent 1035 ms ledger read wait. Both cleared. No dump attribution. The ledger route already uses executeHotTableBootstrap, while the expense category route issued the same ALTER unconditionally.

Use the existing checked definition on the same client. Preserve missing-column creation, indexes, permissions and tenant filters. The local PostgreSQL 17.12 fixture reproduced both blocked readers and failed the route assertion before the change. Afterward the 84-statement regression and 11 focused tests passed. A separate local Express test with synthetic owner data returned 200 both with the column initially absent and after a cold import with a reader open. A third connection read the retained row under a 400 ms lock timeout.

Await CI and hosted acceptance. No production writes, job start, deployment or restore.
