# No 1 · #4678 · fix/preparation-audit-lock-20261214 · /root

15/12 13:33 Athens · #4678 · ASSIGNED /root · cold table-order requests hit 42710. Single-flight initialization and isolated CI regressions for the old interleaving, paired readers and failure recovery. LAB acceptance pending. See CHECKPOINTS/CHANGES/2026-12-15-preparation-cold-start.md.

13:31:13 Athens, 15/12/2026, following 536ff63b. Two sessions issued DROP TRIGGER against StoreOperatorAudit, waiting 4687.830 ms and 1186.910 ms. Separate CREATE failed with 42710 in ensurePreparationBatchTable via store-table-orders middleware. One application 500 in the interval. No attributable store, failed sale or inventory discrepancy established. The trigger was enabled on subsequent catalog read. Production backup paused.

Reuse #4678's existing atomic guard for an installed trigger across processes. Concurrent callers within one process now share the same initialization outcome. Failure clears the pending promise for a later request. No swallowing of database errors or automatic retries. The synthetic PostgreSQL regression uses the old DROP/DROP/CREATE/CREATE order, expects 42710, then runs the guarded statements with an overlapping reader and checks trigger identity. A separate mock exercises rejection, retry and warm access. No store requests.

Acceptance pending with 01/05 on the approved isolated LAB build. Check simultaneous cold table service and preparation reads, one enabled trigger, no 42710, 55P03, 5xx or queued DDL and unchanged inventory for reads. No production deploy, backup or restore. Reverting this follow-up leaves only the existing trigger guards.
