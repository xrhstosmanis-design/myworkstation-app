# Persistent pr4636 LAB — 15/12/2026

Owner: /root coordination. Branch `fix/persistent-pr4636-lab-startup-20261215`. User approved preparation in isolated branch and CI only; **NO deployment, Render config change, new service/database/account, actual backup/restore or production write**. The production scheduled backup stays suspended. This separates LAB readiness from the real backup recovery.

## Observed blockers (read-only inventory)

- Existing Render service `srv-dcd5fi49v7es7392ru60` (myworkstation-pr4636-lab), autoDeploy no, previews off. Current start is pinned to f1460868, evaluates TURNOVER_LAB_FIXTURE, rotates JWT and initial admin password, then imports the normal index. Do not execute it for another build.
- Existing isolated database resource `dpg-dcd5ejh42hec7396pga0-a`; metadata database name and user are dedicated to pr4636 LAB. The DB is a free PG16 instance with a recorded expiry of 09/01/2027 (maintenance/renewal decision separately). No connection-string or secret was retrieved; exact internal host and DB binding still need independent confirmation before execution.
- Platform bootstrap currently writes tenant settings, module entitlements, creates/updates users and revokes sessions after DDL; it is not a schema-only operation. The normal server index also executes KAT/Daily Bite business repairs, and starts external/background workers. No full application boot is certified safe yet.

## Implemented preparatory change

- Extract the exact existing platform DDL sequence into `server/src/platform-schema-only.js`, keeping the normal platform initialization order and data phase intact. Nothing auto-executes in the new module. The isolated runner can invoke the schema-only function with an explicitly passed transaction, not the normal platform bootstrap.
- `node server/src/persistent-lab-start.js inspect|verify|platform-schema-only` is a new bounded launcher. It fails closed unless the exact service ID, internal DB host/name/user and approved revision match, and rejects connection string option overrides. Never calls npm start, loads fixture, imports production index, starts jobs, creates/updates accounts or generates auth credentials. The normal application launch is deliberately not exposed by this runner.
- `inspect`: identity + bounded projections in a read-only transaction; prints only counts/digest. `verify`: requires an independently approved synthetic-scope digest and a configured stable JWT secret (presence/length only; secret manager stability must still be verified). `platform-schema-only`: also needs explicit action approval tied to exact revision; checks scope immediately before and after the schema-only DDL in one transaction with lock/statement limits, rolls back on mismatch or failure. It does NOT run the rest of the app bootstrap. DDL itself is a LAB change and is NOT authorized for hosted execution by this PR.
- Fingerprint includes company/store/user IDs + user role and non-secret security flags, product/sale/order IDs; it is a bounded baseline, not a proof of preservation of every table or credential. Operator must independently corroborate that all existing rows are synthetic before approving digest. Missing roles or excess rows fail closed. No URL/secret/identity row logged. The URL allowlist intentionally accepts only the confirmed internal-host shape, postgres port 5432, schema public, and narrowly permitted TLS options; recheck actual binding before use.

## Test scope and next action

Regression file `server/test/persistent-lab-guard.test.js` uses only synthetic mock transactions: wrong service/revision/database/options, failed identity, read-only snapshot, scope/digest approval, existing roles, preserved schema-only DDL, rollback on scope mismatch. Full PR CI is the only requested automated execution, no hosted LAB invocation. CI is not evidence of full LAB acceptance.

## Stage 2 — #4722 guarded DDL integration (source-only)

- Bring the exact catalog-based column guards from #4722 into the extracted schema module: resolve the relation using `pg_catalog.to_regclass`, query existing columns with `pg_attribute`, and execute `ADD COLUMN IF NOT EXISTS` only when absent. Other DDL is unchanged; the full missing-column path emits the original 37 statements, in the same order and with identical SQL.
- Synthetic tests: 8/8 pass locally. Installed schema emits all 18 non-column DDL statements and no column ALTER; a partial schema emits exactly 4 missing-column ALTERs, preserving order and definitions. No PostgreSQL or hosted application contacted. Full CI and actual LAB functional acceptance remain separate; this is not a claim that every possible schema lock has been eliminated.

Next after CI: confirm DB binding, stable existing LAB auth (no credentials disclosed), existing synthetic IDs and exact approved baseline in a separately authorized read-only preflight. Independently review and isolate remaining app bootstrap/route provider calls and background workers; The #4722 guarded DDL is now reconciled with the extracted schema module; its real PostgreSQL concurrency behavior and any other necessary DDL lock remediation still require isolated acceptance. Only then request separate approval for one LAB-only runtime/deploy. No production changes or backup dependency. Live LAB, full app startup and actual backup restore: **NOT TESTED**.
