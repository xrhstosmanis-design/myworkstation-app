# POS-FTEXT-POLL-09

## 15/12/2026 16:04 EET — POS-FTEXT-POLL-09 · ASSIGNED /root 09 DBA
Branch `fix/ftext-error-poll-pending-index-20261215`. Independent checkout P2028 after the authenticated error-evidence reader held the device row. Limit scope to its existing pending index and synthetic PostgreSQL regression. Keep connector, fiscal, return and authentication behavior unchanged. LAB BLOCKED, no production action.

Passive evidence on 1cdae789 at 15:39:28 EET: 8407.938 ms error lookup, 7010.893 ms CloudDevice FOR UPDATE wait and expired 5000 ms checkout transaction. No personal data in this record. No full LAB acceptance or deployment. Next step: retain the exact selection and prove equivalence and index use with synthetic CI.
