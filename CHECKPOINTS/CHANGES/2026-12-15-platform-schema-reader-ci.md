# No 1 · #4722 · Persistent LAB schema reader regression

15/12 13:10 Europe/Athens · No 1 · ASSIGNED /root · #4722 · fix/platform-company-startup-lock-20261214 · Verify the same schema-only entry point as #4735 dc4ac84f under open readers in isolated PostgreSQL CI. Hosted acceptance pending.

The 01 coordinator owns the runner and the persistent LAB preflight in #4735. This change only reuses its two source files at dc4ac84fce1934feaa97fdf7055000cf90cf341b (schema module blob 079039bae484c25583d445e350f997429b47d199, bootstrap blob 6039585571ca2a305307cd3096e05502a17b97a8). No runner, auth, service setting, provider or data-phase change. Compare blob IDs before reusing this result.

The prior #4722 CI 49443421128 passed the individual helpers. The extended PostgreSQL 16 CI regression runs the complete extracted DDL with a test-only search path and a random synthetic schema. It requires the obsolete ALTER to raise 55P03, then all four reads to remain open while the whole schema-only function returns without an exclusive lock on any of them. Existing nondefault values must be preserved. No server, worker, hosted DB, device, backup or production operation.

The earlier synthetic backup LAB deploy dep-dcgh46gu01pc73dpkgrg exercised the earlier composition only. Full application acceptance for this build remains blocked on the 01-confirmed persistent LAB binding, approved scope, existing roles and deployment approval. The production cron remains suspended. Revert this CI integration commit to restore the previous standalone helper test and inline implementation.
