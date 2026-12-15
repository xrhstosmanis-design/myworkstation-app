# CloudAudit overview · Νο 1 · 09

## 15/12/2026 14:10 Athens · Νο 1 · CLOUD-AUDIT-OVERVIEW-09 · ASSIGNED - 09 /root · perf/cloud-audit-company-overview-20261215

Limit the overview audit read to the verified store's company and store, preserving the newest 20 records, existing role checks and response. Use the existing company/time index without DDL. CI with synthetic data only. Hosted LAB NOT TESTED. 01 confirms build, isolation, scope and existing fixture, 05 owns the shared session. No rollout or backup. [Checkpoint](https://github.com/xrhstosmanis-design/myworkstation-app/blob/perf/cloud-audit-company-overview-20261215/CHECKPOINTS/CHANGES/2026-12-15-cloud-audit-company-overview.md).

Prior evidence in #3827 and shared report No 1 shows a store-only sequential scan. The existing LAB has one approved event. Do not generate any new hosted device or audit records. Preserve ownership lookup, parallel reads, JSON and order. The current service is pinned to f1460868, which does not include this change. Separate explicit authorization is required for installation.

## Isolated CI and pending hosted acceptance

The query uses companyId from the active store verified against the authenticated user. No new index, schema change, role, payload change or extra database round trip. Ordering remains createdAt descending with unspecified order within timestamp ties.

The PostgreSQL 16 CI check compares full rows and order with the previous SQL on synthetic timestamps, captures both plans, and covers an empty result, another store, an unbound event and an event with a mismatched company. Only a temporary table inside the isolated CI database is used. Report CI separately. No production tests.

After 01 and DBA confirm isolation, stable roles, private database, correct build, scope and approval, use the same device, store and existing events as 05. Compare permitted overview results, ordering, out-of-scope denial, SQL plan and HTTP latency separately. If the existing single event is still the only sample, record that limitation and do not infer a production speedup. No seed, new events or rollout. Hosted functional acceptance BLOCKED.

## 15/12 14:28 Athens · CI 49537039400

The new synthetic PostgreSQL case 1991 passed. Both queries returned the same 20 records in order before the intentionally mismatched company event. Local buffer hits 257 to 3, execution 1.194 to 0.024 ms in one CI sample. No hosted performance inference. The sole failure (1235) was the frozen passive SQL inventory counting 27 inline statements after moving one into the helper. Include the helper, pin its single use with the verified store and fingerprint all 28 statements including the new company predicate. Keep every other SQL digest unchanged. CI recheck pending.
