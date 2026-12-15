# POS order suggestions · hidden tabs after denial

14 Dec 2026, 04:03 Athens. Owner /root, server monitoring No. 1. Existing #4193 acceptance stays open. Production revision 58640758 and main 1806680be have identical proposal component and authorization route. Logs show 80 permission denials during each of 02:45–02:55 and 03:45–03:55. Logs do not identify hidden tabs or prove a store outage. The change addresses unnecessary periodic retries in hidden denied tabs only.

The client still checks initially, on focus and every 15 seconds when visible. Only a POS permission HTTP 403 can pause a hidden tab's periodic retries. Returning to visible triggers a fresh check. Granted POS access still gets checked even while hidden. BackOffice timers, tenant boundaries, server enforcement, transaction flows and backup settings are unchanged.

Local baseline failed the new React regression with 40 hidden calls expected to be zero over 40 simulated ticks. Candidate passed. Node 20.20.2 and isolated loopback PostgreSQL 17.12 with synthetic records, no physical terminal, payment, stock operation or external email. All 28 checks passed with zero skips using node --test server/test/pos-order-proposal*.test.js, including native HTTP grant/revocation and tenant tests. The test clock models ticks, not actual browser background throttling. Test cluster stopped.

Hosted LAB NOT TESTED. Before release verify denied tab background traffic and foreground recovery, grant then revoke in a second session, verify supplier access clears and another store is unaffected. No deployment, no production writes, no export or restore. The concurrent backup lock acceptance is separate.
