# Netlink paid replacement after failed recovery — 01/12/2026

Retained owner /root; scope approved in #4421. Require confirmation for the latest dispatched provider attempt after an uncertain recovery. The POS completes the same linked paid sale and receipt once per approved attempt, with independent dispatch audit records. Wrong or stale confirmation cannot reopen a failed recovery.

Local contract tests 28 passed. Added an isolated SQL/HTTP regression for failed recovery, wrong request rejection, successful replacement by a cashier and unchanged sale and payment counts. The local execution skipped this regression because an isolated PostgreSQL instance was unavailable. CI and release pending. No third request sent for the Acharnon incident.
