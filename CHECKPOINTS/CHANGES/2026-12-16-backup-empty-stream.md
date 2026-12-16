# BACKUP-01 · #4722 · Empty archive guard

Owner 09/DBA, same draft. Base eedfe6db3a2b9ca5ba48ab2e800dffd2ff34526f. LAB NOT TESTED.

A successful process exit with no payload previously allowed a normal uploader EOF before the size check reported failure. The synthetic sink recorded a zero-byte object. Refuse it as PG_DUMP_FAILED before closing the pipe normally. Keep the existing observer join, lock precedence, post-upload check and version-bound readback.

Isolated CI, no network or database. The new case failed on the base and passed with the patch. All 64 tests passed. One synthetic dump, no committed empty object, no HEAD or GET, one failure notification and no success. The nonempty control commits exactly 13 synthetic bytes.

Pending hosted CI, isolated LAB admission, single shared run with 05, coverage of concurrent reads and the exact private restore destination. No evidence of a zero-byte production upload. No production changes, real data, credentials, deployment, cron operation or restore. Rollback by reverting this draft delta before integration.
