import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const route=await readFile(new URL("../src/routes/backup-monitor.js",import.meta.url),"utf8");
const index=await readFile(new URL("../src/index.js",import.meta.url),"utf8");
const platform=await readFile(new URL("../src/routes/platform-admin.js",import.meta.url),"utf8");
const job=await readFile(new URL("../../ops/backup/run-backup.sh",import.meta.url),"utf8");
const transfer=await readFile(new URL("../../ops/backup/backup-transfer.py",import.meta.url),"utf8");
const schedule=await readFile(new URL("../../ops/backup/run-jobs.sh",import.meta.url),"utf8");
const render=await readFile(new URL("../../render.yaml",import.meta.url),"utf8");
const ui=await readFile(new URL("../../client/src/components/platform/PlatformAdminApp.jsx",import.meta.url),"utf8");

test("task 18 schedules one off-site encrypted backup every three hours",()=>{
  assert.match(render,/name: myworkstation-db-backup/);
  assert.match(render,/schedule: "\*\/5 \* \* \* \*"/);
  assert.match(render,/dockerCommand: \/backup\/run-jobs\.sh/);
  assert.match(render,/S3_BUCKET_NAME/);
  assert.match(render,/S3_ENDPOINT_URL/);
  assert.deepEqual([...schedule.matchAll(/(\d{2}):0\[0-4\]/g)].map(match=>match[1]),
    ["00","03","06","09","12","15","18","21"]);
  assert.match(transfer,/"pg_dump", "--format=custom"/);
  assert.match(transfer,/"s3", "cp", "-", uri/);
  assert.match(transfer,/"--sse", "AES256"/);
  assert.match(transfer,/"--endpoint-url", os\.environ\["S3_ENDPOINT_URL"\]/);
  assert.match(job,/get-bucket-versioning/);
  assert.match(job,/get-bucket-encryption/);
});

test("restore dry-run inspects the archive without connecting pg_restore to a database",()=>{
  assert.match(transfer,/"pg_restore", "--exit-on-error", "--file=\/dev\/null"/);
  assert.doesNotMatch(transfer,/pg_restore[^\n]*(?:DATABASE_URL|--dbname|--host)/);
  assert.match(transfer,/actual != expected/);
  // Match SQL keywords, not ordinary prose such as "truncated response".
  const forbiddenMutation=/(?:\bDROP\s+DATABASE\b|\bTRUNCATE\b|psql[^\n]*DATABASE_URL)/i;
  assert.doesNotMatch("truncated response",forbiddenMutation);
  assert.match("TRUNCATE TABLE synthetic_only",forbiddenMutation);
  assert.match("DROP DATABASE synthetic_only",forbiddenMutation);
  assert.match("psql -d DATABASE_URL",forbiddenMutation);
  assert.doesNotMatch(job+transfer,forbiddenMutation);
  assert.doesNotMatch(job+transfer,/\/tmp\/.*\.dump/);
});

test("backup monitor is signed, replay-bounded and exposes only Super Admin status",()=>{
  assert.match(route,/createHmac\("sha256",secret\)/);
  assert.match(route,/5\*60\*1000/);
  assert.match(route,/timingSafeEqual/);
  assert.match(route,/PlatformBackupRun/);
  assert.match(index,/app\.use\("\/api\/system\/backup-monitor",backupMonitorRoutes\)/);
  assert.match(platform,/router\.get\("\/backup-monitoring"/);
  assert.match(ui,/data-backup-monitoring="true"/);
  assert.match(ui,/Απαιτείται εξωτερική ρύθμιση/);
});

test("successful monitoring requires checksum size and passed archive dry-run",()=>{
  assert.match(route,/status==="SUCCEEDED"&&\(!checksum\|\|sizeBytes<1\|\|dryRunStatus!=="PASSED"\)/);
  assert.match(route,/status:failed\?"FAILED":overdue\?"OVERDUE":"OK"/);
  assert.doesNotMatch(route,/password|AWS_SECRET_ACCESS_KEY|DATABASE_URL/);
});


test("backup upload verification retries transient HeadObject misses and reports exact failure stage",()=>{
  assert.match(job,/failure_stage="UPLOAD_FAILED"/);
  assert.match(job,/failure_stage="HEAD_VERIFY_FAILED"/);
  assert.match(transfer,/for attempt in range\(1, 6\)/);
  // The linear retry delay must fit inside the shared HeadObject time budget.
  assert.match(transfer,/backoff = attempt \* 2\n\s+if deadline - time\.monotonic\(\) <= backoff:\n\s+raise RuntimeError\("[^"\n]+"\)\n\s+time\.sleep\(backoff\)/);
  assert.match(job,/notify FAILED "" 0 "\$failure_stage"/);
  assert.match(job,/failure_stage="PG_DUMP_FAILED"/);
  assert.match(job,/failure_stage="ARCHIVE_DRY_RUN_FAILED"/);
});
