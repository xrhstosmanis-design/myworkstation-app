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

function isolatedReceiptCI(){
  try{
    const url=new URL(process.env.DATABASE_URL);
    return process.env.CI==="true" && process.env.NODE_ENV==="test" &&
      ["localhost","127.0.0.1","postgres"].includes(url.hostname) &&
      url.pathname==="/myworkstation_test";
  }catch{return false;}
}

test("a delayed start or exit trap cannot erase a terminal backup receipt",{
  skip:!isolatedReceiptCI(),
},async()=>{
  const {PrismaClient}=await import("@prisma/client");
  const {recordBackupReceipt}=await import("../src/routes/backup-monitor.js");
  const client=new PrismaClient();
  const ddl=route.match(/CREATE TABLE IF NOT EXISTS "PlatformBackupRun" [^\x60]+/)[0];
  try{
    await client.$transaction(async tx=>{
      await tx.$executeRawUnsafe(ddl.replace("CREATE TABLE IF NOT EXISTS","CREATE TEMP TABLE")+" ON COMMIT DROP");
      const start={runId:"ci-run-1",status:"STARTED",startedAt:new Date("2020-01-01T10:00:00Z"),
        completedAt:null,checksum:null,sizeBytes:0,objectKey:"test/fixture",appRevision:"ci",dryRunStatus:"NOT_RUN",errorCode:null};
      const completedAt=new Date("2020-01-01T10:01:00Z");
      const success={...start,status:"SUCCEEDED",completedAt,checksum:"a".repeat(64),sizeBytes:3147483648,dryRunStatus:"PASSED"};
      const failure={...start,status:"FAILED",completedAt,errorCode:"MONITOR_SUCCESS_NOTIFY_FAILED"};
      const put=async(event,count)=>assert.equal(await recordBackupReceipt(tx,event),count);
      await put(start,1);
      await put(start,1);
      await put({...success,startedAt:completedAt},0);
      await put(success,1);
      await put(success,1);
      await put(start,0);
      await put(failure,0);
      await put({...success,checksum:"b".repeat(64)},0);
      await put({...success,objectKey:"test/other"},0);
      const second=event=>({...event,runId:"ci-run-2",objectKey:"test/second"});
      await put(second(start),1);
      await put(second(failure),1);
      await put(second(failure),1);
      await put(second(start),0);
      await put(second(success),0);
      await put(second({...failure,errorCode:"OTHER"}),0);
      assert.deepEqual(await tx.$queryRaw`SELECT status,checksum,"sizeBytes","errorCode" FROM pg_temp."PlatformBackupRun" ORDER BY "runId"`,[
        {status:"SUCCEEDED",checksum:success.checksum,sizeBytes:3147483648n,errorCode:null},
        {status:"FAILED",checksum:null,sizeBytes:0n,errorCode:failure.errorCode}
      ]);
      await put({...failure,runId:"ci-run-3"},1);
    });
  }finally{await client.$disconnect();}
});

test("monitor retains the last success outside the 20 most recent attempts",{
  skip:!isolatedReceiptCI(),
},async()=>{
  const {PrismaClient}=await import("@prisma/client");
  const {readBackupMonitorSummary}=await import("../src/routes/backup-monitor.js");
  const client=new PrismaClient();
  const ddl=route.match(/CREATE TABLE IF NOT EXISTS "PlatformBackupRun" [^\x60]+/)[0];
  try{
    await client.$transaction(async tx=>{
      await tx.$executeRawUnsafe(ddl.replace("CREATE TABLE IF NOT EXISTS","CREATE TEMP TABLE")+" ON COMMIT DROP");
      const empty=await readBackupMonitorSummary(tx);
      assert.equal(empty.lastSuccess,null);
      assert.equal(empty.overdue,true);
      await tx.$executeRaw`
        INSERT INTO "PlatformBackupRun" ("runId","status","startedAt")
        SELECT 'attempt-'||lpad(i::text,2,'0'),'FAILED',now()-interval '5 minutes'
        FROM generate_series(1,20) AS series(i)`;
      const noSuccess=await readBackupMonitorSummary(tx);
      assert.equal(noSuccess.lastSuccess,null);
      assert.equal(noSuccess.runs.length,20);
      await tx.$executeRaw`
        INSERT INTO "PlatformBackupRun" ("runId","status","startedAt","completedAt","checksum","sizeBytes","dryRunStatus")
        VALUES ('older-ok','SUCCEEDED',now()-interval '2 hours',now()-interval '110 minutes',repeat('c',64),3147483648,'PASSED'),
               ('last-ok','SUCCEEDED',now()-interval '1 hour',now()-interval '50 minutes',repeat('b',64),3147483649,'PASSED')`;
      const result=await readBackupMonitorSummary(tx);
      assert.deepEqual(result.runs,noSuccess.runs);
      assert.equal(result.latest.runId,"attempt-20");
      assert.equal(result.status,"FAILED");
      assert.equal(result.overdue,false);
      assert.equal(result.lastSuccess.runId,"last-ok");
      assert.equal(result.lastSuccess.checksum,"b".repeat(64));
      assert.equal(result.lastSuccess.sizeBytes,3147483649);
      await tx.$executeRaw`DELETE FROM pg_temp."PlatformBackupRun" WHERE "runId"='attempt-01'`;
      const boundary=await readBackupMonitorSummary(tx);
      assert.equal(boundary.runs.length,20);
      assert.deepEqual(boundary.runs[19],result.lastSuccess);
      assert.deepEqual(boundary.lastSuccess,result.lastSuccess);
    });
  }finally{await client.$disconnect();}
});
