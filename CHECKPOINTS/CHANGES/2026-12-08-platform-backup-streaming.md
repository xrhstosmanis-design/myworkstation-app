# 08/12/2026 — Platform backup temporary storage exhaustion

Existing platform backup incident scope. Render evicted the 14:00 and 17:00 Athens
backup attempts after the cron's 2 GB temporary storage limit was exceeded.
The separate production database export created at 19:05 Athens was available
in Render Recovery before the cron repair.

Stream the PostgreSQL archive to the existing private, encrypted object storage.
Read it back to verify SHA-256, byte count and full pg_restore decoding before
sending the signed success status. Keep the three-hour slots and allow the
scheduled job to start within the first five minutes of a slot. The monitor
keeps the digest and size in its signed record. A real restore must be performed on
an isolated database. Production execution and Super Admin verification remain pending.
