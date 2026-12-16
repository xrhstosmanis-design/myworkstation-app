# Avoid redundant Netlink startup ALTER locks on installed paid issuance schema

No 1 · ASSIGNED /root · fix/netlink-startup-column-locks-20261214 · 14/12/2026 21:10 Athens

At 20:29:39 Athens the production NetlinkTransaction ADD COLUMN IF NOT EXISTS issuanceIntentEnc TEXT acquired AccessExclusiveLock after 1862.505 ms. No checkout failure or backup causation established. Read-only catalogue probe confirmed the paid schema is installed. A separate Store NOWAIT collision at 20:29:40 is outside this scope.

The Render startup script now checks all eight columns, the sequence and the valid, ready index on the resolved current-schema table before skipping redundant paid bootstrap. Missing objects go through the original initializer. Cancellation storage stays independently initialized. No change to owner SQL, weekly manifest hashes, payment, dispatch, recovery or fiscal gates.

Before fix, the exact startup script reproduced SQLSTATE 55P03 on PostgreSQL 18 with an active reader and the installed issuanceIntentEnc column. The same test now passes and covers repair after separate column, index and sequence removal in a synthetic schema. Local PostgreSQL 17 and 18 each passed 11/11 across netlink-startup-lock-postgres, netlink-paid-issuance-postgres, netlink-rbs-postgres, netlink-reports-cancellation, weekly-stock-alarm-profile and weekly-stock-alarm-installation-postgres. No external provider contacted.

Pending CI and isolated hosted startup under an existing reader. No rollout, backup, restore or production mutation. Approval required before any release. Verify startup logs and real traffic after authorized installation. Discard branch before release to roll back.

## 15/12/2026 — Invalid, unready named index startup false-ready follow-up

A real failed CREATE UNIQUE INDEX CONCURRENTLY on duplicate synthetic rows in isolated PostgreSQL 16.16 single-user mode created the actual target index name with indisvalid=false, indisready=false. The exact original startup module + exact owner module, executed through a narrowly scoped test adapter to native PostgreSQL (no Prisma service or network), incorrectly logged storage ready and retained both flags false. The revised exact startup fails closed before any DDL, rather than issuing CREATE INDEX IF NOT EXISTS against an unusable name. The same fixture confirmed that a missing fiscalEvidence column stays missing during the blocked attempt, the invalid index is untouched, and after fixture-only removal the owner repair installs the missing column and valid/ready index; on the installed schema only the original cancellation DDL is run. Native adapter assertions PASS. Extended the existing PostgreSQL/Prisma regression test; hosted CI pending. No automatic destructive repair, no owner DDL changes, no provider calls, no production mutation.

DBA-owned index diagnosis/repair and isolated hosted LAB startup remain required; no release or production restart approved. The prior CI result does not cover this commit.
