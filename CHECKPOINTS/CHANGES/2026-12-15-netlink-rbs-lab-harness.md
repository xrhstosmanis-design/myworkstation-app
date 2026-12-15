# Isolated Netlink RBS/ftext actual POS LAB harness — FTEXT HTTP PENDING

15/12/2026, #4640/#4746 retained /root. Test-only branch from exact candidate 06778a4f18e98743b9d132c80b6dde5d18e5aa5e; no production release. Source fixtures execute only on NODE_ENV=test, loopback database with test name and loopback HTTP; require proof=true and provider MOCK. Synthetic companies, stores, terminals, operators/shifts and control stores only.

RBS actual full-app HTTP PASS is retained from run 49644606498: checkout without proof rejected, exactly one PREPARED request after successful mock limit check, same-request replay retained after proof removal, with zero sales, payments, control requests, cash confirmations and stock changes. No writer poll followed preparation.

The added ftext full-app HTTP fixture uses the real installation, pairing, readiness/status, POS checkout and Netlink limit-check routes against the same isolated PostgreSQL service. It must prove the same negative/positive/replay boundary with exactly one PREPARED FtextCashRequest and zero dispatch, sales, payments, cash confirmations, control-store writes or stock changes. It never calls work-poll/cash-poll/result, never supplies real credentials and never contacts a provider or physical connector. Status remains PENDING until the exact hosted runner output is observed.

Namespace is exclusively for isolated experiment; never merge this workflow into production by default. Hosted physical UI/device and actual provider balance semantics remain independent gates.
