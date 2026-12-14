# Avoid redundant Netlink startup ALTER locks on installed paid issuance schema

No 1 · ASSIGNED /root · fix/netlink-startup-column-locks-20261214 · 14/12/2026 21:10 Athens

At 20:29:39 Athens the production NetlinkTransaction ADD COLUMN IF NOT EXISTS issuanceIntentEnc TEXT acquired AccessExclusiveLock after 1862.505 ms. No checkout failure or backup causation established. Read-only catalogue probe confirmed the paid schema is installed. A separate Store NOWAIT collision at 20:29:40 is outside this scope.

The Render startup script now checks all eight columns, the sequence and the valid, ready index on the resolved current-schema table before skipping redundant paid bootstrap. Missing objects go through the original initializer. Cancellation storage stays independently initialized. No change to owner SQL, weekly manifest hashes, payment, dispatch, recovery or fiscal gates.

Before fix, the exact startup script reproduced SQLSTATE 55P03 on PostgreSQL 18 with an active reader and the installed issuanceIntentEnc column. The same test now passes and covers repair after separate column, index and sequence removal in a synthetic schema. Local PostgreSQL 17 and 18 each passed 11/11 across netlink-startup-lock-postgres, netlink-paid-issuance-postgres, netlink-rbs-postgres, netlink-reports-cancellation, weekly-stock-alarm-profile and weekly-stock-alarm-installation-postgres. No external provider contacted.

Pending CI and isolated hosted startup under an existing reader. No rollout, backup, restore or production mutation. Approval required before any release. Verify startup logs and real traffic after authorized installation. Discard branch before release to roll back.
