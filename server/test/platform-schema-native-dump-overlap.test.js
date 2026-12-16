// BACKUP-01 / #4722. Synthetic GitHub CI only. No application, credentials
// from external services, production objects, or hosted LAB resources.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as pause } from 'node:timers/promises';
import { ensurePlatformSchemaOnly } from '../src/platform-schema-only.js';

const ci = process.env.GITHUB_ACTIONS === 'true' && process.env.CI === 'true' &&
  process.env.NODE_ENV === 'test' &&
  process.env.DATABASE_URL === 'postgresql://postgres:postgres@localhost:5432/myworkstation_test';

function nativeCI(title, exercise) {
 test(title, { skip: !ci, timeout: 90000 }, async t => {
  const { PrismaClient } = await import('@prisma/client');
  const id = randomUUID().replaceAll('-', '');
  const source = 'ci09_src_' + id, target = 'ci09_dst_' + id;
  const app = 'ci09_dump_' + id;
  const run = promisify(execFile);
  // Fixed CI loopback endpoint. Do not inherit PGHOST, service, startup files or URLs.
  const cli = (bin, db, args, extra = {}) => {
    assert.ok([source, target, 'myworkstation_test'].includes(db));
    return run('/usr/lib/postgresql/16/bin/' + bin, ['-w','-h','127.0.0.1','-p','5432',
      '-U','postgres','-d',db,...args], {
      env:{PGPASSWORD:'postgres',PGCONNECT_TIMEOUT:'4',LC_ALL:'C',...extra},
      timeout:25000, maxBuffer:4*1024*1024, encoding:'buffer'
    });
  };
  const sql = async (db, statement) => (await cli('psql',db,
    ['-X','-A','-t','-v','ON_ERROR_STOP=1','-c',statement])).stdout.toString().trim();
  assert.equal(await sql('myworkstation_test',
    "SELECT current_database() || ':' || (current_setting('server_version_num')::int/10000)::text"),
    'myworkstation_test:16');
  const client = db => new PrismaClient({datasourceUrl:
    'postgresql://postgres:postgres@127.0.0.1:5432/' + db + '?connection_limit=1'});
  const gate = client(source), startup = client(source);
  const created = [];
  const { mkdtemp, rm } = await import('node:fs/promises');
  const dir = await mkdtemp('/tmp/ci09-');
  const archive = dir + '/fixture.dump';
  let pending;
  try {
    for (const name of [source,target]) {
      await sql('myworkstation_test','CREATE DATABASE "' + name + '" TEMPLATE template0');
      created.push(name);
    }
    await sql(source,`
      CREATE TYPE "UserRole" AS ENUM ('OWNER','SUPER_ADMIN');
      CREATE TABLE "Company" (id text PRIMARY KEY);
      CREATE TABLE "Store" (id text PRIMARY KEY);
      CREATE TABLE "User" (id text PRIMARY KEY);
      INSERT INTO "Company" VALUES ('synthetic');
      INSERT INTO "Store" VALUES ('synthetic');
      INSERT INTO "User" VALUES ('synthetic');`);
    const bootstrap = () => startup.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout='750ms'");
      await ensurePlatformSchemaOnly(tx);
    }, {timeout:10000});
    await bootstrap();
    await sql(source,`
      INSERT INTO "PilotStoreProfile" ("storeId","companyId") VALUES ('synthetic','synthetic');
      UPDATE "User" SET "sessionVersion"=7;
      UPDATE "Company" SET plan='BEFORE';
      CREATE TABLE zz_ci09_barrier (id integer PRIMARY KEY);
      INSERT INTO zz_ci09_barrier VALUES (1);`);
    function startDump() {
      assert.equal(pending, undefined, 'one archive per disposable fixture');
      pending = cli('pg_dump', source, ['-Fc','--no-owner','--no-acl','--file',archive],
        {PGAPPNAME:app}).then(()=>({ok:true}), error=>({ok:false,error}));
      return pending;
    }
    await exercise({t, source, target, gate, startup, bootstrap, cli, sql, app, archive, startDump});
  } finally {
    await pending;
    await Promise.all([startup.$disconnect(),gate.$disconnect()]);
    await rm(dir,{recursive:true,force:true});
    for(const name of created.reverse())await sql('myworkstation_test','DROP DATABASE "'+name+'"');
  }
});
}

nativeCI('BACKUP-01: PG16 dump holds all four readers through startup and restores the pre-write cut atomically',
  async ({t, source, target, gate, startup, bootstrap, cli, sql, app, archive, startDump}) => {
    const { readFile } = await import('node:fs/promises');
    let pending;
    const digest = b => createHash('sha256').update(b).digest('hex');
    const snapshot = `SELECT c.plan,u."sessionVersion",s.id,p."storeId"
      FROM "Company" c CROSS JOIN "Store" s CROSS JOIN "User" u CROSS JOIN "PilotStoreProfile" p`;
    assert.equal(await sql(source,snapshot),'BEFORE|7|synthetic|synthetic');
    const start = Date.now();
    // Only the last disposable table is deliberately held. The four application
    // tables must be granted to the actual pg_dump backend throughout.
    await gate.$transaction(async tx => {
      await tx.$executeRawUnsafe('LOCK TABLE zz_ci09_barrier IN ACCESS EXCLUSIVE MODE');
      const [{pid:holder}] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
      pending = startDump();
      const observed = async () => startup.$queryRaw`
        SELECT a.pid, count(DISTINCT r.relname) FILTER (WHERE l.granted AND
          r.relname IN ('Company','Store','User','PilotStoreProfile'))::int AS readers,
          bool_or(NOT l.granted AND r.relname='zz_ci09_barrier') AS at_barrier
        FROM pg_stat_activity a JOIN pg_locks l ON a.pid=l.pid
        JOIN pg_class r ON r.oid=l.relation
        WHERE a.datname=current_database() AND a.application_name=${app}
          AND l.mode='AccessShareLock' AND ${holder}::int=ANY(pg_blocking_pids(a.pid))
        GROUP BY a.pid`;
      let row;
      const limit = Date.now()+8000;
      do {
        [row] = await observed();
        if (row?.at_barrier) break;
        await pause(30);
      } while(Date.now()<limit);
      assert.ok(row?.at_barrier,'native pg_dump did not reach isolated barrier');
      assert.equal(row.readers,4);
      // The former redundant ALTER must actually collide with the archive reader.
      await assert.rejects(startup.$transaction(async x=>{
        await x.$executeRawUnsafe("SET LOCAL lock_timeout='350ms'");
        await x.$executeRawUnsafe('ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS active boolean');
      }),e=>e.meta?.code==='55P03');
      await bootstrap();
      await startup.$executeRawUnsafe(`UPDATE "Company" SET plan='AFTER'`);
      assert.deepEqual(await observed(),[row]);
      t.diagnostic('native pg_dump readers=4, old ALTER=55P03, repeat startup and post-cut write completed');
    },{timeout:18000});
    const result = await pending;
    if(!result.ok)throw result.error;
    const elapsed=Date.now()-start;
    const bytes=await readFile(archive),sha=digest(bytes);
    assert.equal(bytes.subarray(0,5).toString(),'PGDMP');
    assert.equal(await sql(source,snapshot),'AFTER|7|synthetic|synthetic');
    const restore=()=>cli('pg_restore',target,['--single-transaction','--exit-on-error',
      '--no-owner','--no-privileges',archive]);
    // Force a late table collision in the disposable target; earlier objects
    // must roll back, and the original sentinel must be untouched.
    await sql(target,'CREATE TABLE zz_ci09_barrier(id integer); INSERT INTO zz_ci09_barrier VALUES(99)');
    await assert.rejects(restore(),e=>/relation "zz_ci09_barrier" already exists/.test(String(e.stderr)));
    assert.equal(await sql(target,`SELECT to_regclass('public."Company"') IS NULL,
      to_regtype('public."UserRole"') IS NULL, id FROM zz_ci09_barrier`),'t|t|99');
    await sql(target,'DROP TABLE zz_ci09_barrier');
    assert.equal(digest(await readFile(archive)),sha);
    await restore();
    assert.equal(await sql(target,snapshot),'BEFORE|7|synthetic|synthetic');
    assert.equal(await sql(target,'SELECT id FROM zz_ci09_barrier'),'1');
    assert.equal(await sql(target,`SELECT count(*) FROM pg_index WHERE NOT indisvalid`),'0');
    assert.equal(await sql(target,`SELECT count(*) FROM pg_constraint WHERE contype='f' AND NOT convalidated`),'0');
    assert.equal(digest(await readFile(archive)),sha);
    t.diagnostic('synthetic PG16 bytes='+bytes.length+' sha256='+sha+' dumpMs='+elapsed+
      ' forced failure rolled back, restore=BEFORE, source=AFTER');
});

nativeCI('BACKUP-01: uninterrupted PG16 export overlaps 100 synthetic SQL reads and repeat startup without a queued reader',
  async ({t, source, target, gate, startup, bootstrap, cli, sql, app, archive, startDump}) => {
    // Independent of the deliberately blocked case. No sleeps, sentinel lock,
    // rate limit, HTTP calls or production data in the measurement windows.
    const { createReadStream } = await import('node:fs');
    const { performance } = await import('node:perf_hooks');
    const round = x => Math.round(x*1000)/1000;
    const hashFile = async () => {
      const hash = createHash('sha256');
      let bytes=0;
      for await (const chunk of createReadStream(archive)) {
        hash.update(chunk);
        bytes += chunk.length;
      }
      return {bytes,sha256:hash.digest('hex')};
    };
    // Incompressible history keeps a normal pg_dump busy while the small
    // operational tables remain readable. Only this test's new CI database.
    await sql(source,`
      CREATE TABLE ci09_history(id integer PRIMARY KEY, payload text NOT NULL);
      INSERT INTO ci09_history
        SELECT i,md5(i::text)||md5('a'||i)||md5('b'||i)||md5('c'||i)
        FROM generate_series(1,320000) i;
      ANALYZE ci09_history`);
    const checksumSql = `SELECT count(*),sum(id),md5(string_agg(md5(payload),'' ORDER BY id))
      FROM ci09_history`;
    const expected = await sql(source,checksumSql);
    // Exactly one result row even for an empty or duplicated cross join.
    const query=`SELECT count(*),min(c.plan),min(u."sessionVersion"),min(s.id),min(p."companyId")
      FROM "Company" c CROSS JOIN "Store" s CROSS JOIN "User" u CROSS JOIN "PilotStoreProfile" p;\n`;
    // The aggregate emits one row regardless of the join estimate. Inspect
    // its child, before and after collecting the four tiny fixture statistics.
    const plan = async stage => {
      const [info]=JSON.parse(await sql(source,'EXPLAIN (ANALYZE, FORMAT JSON) '+query));
      const join=info.Plan.Plans[0];
      const sample={stage,estimatedRows:join['Plan Rows'],actualRows:join['Actual Rows'],
        cost:info.Plan['Total Cost'],jit:Boolean(info.JIT),jitMs:info.JIT?.Timing?.Total??0,
        executionMs:info['Execution Time']};
      t.diagnostic('CI09 plan '+JSON.stringify(sample));
      assert.equal(sample.actualRows,1);
      return sample;
    };
    await plan('fresh');
    const statsSql='ANALYZE "Company", "Store", "User", "PilotStoreProfile"';
    await sql(source,statsSql);
    const prepared=await plan('analyzed');
    assert.equal(prepared.estimatedRows,1,'unexpected analyzed join estimate');
    // Measure PostgreSQL round trips, not per-query client model validation.
    // The full application schema bootstrap still uses its own Prisma client.
    // Keep a single loopback PG16 session and await every answer, no batching.
    const { spawn } = await import('node:child_process');
    const { createInterface } = await import('node:readline');
    assert.match(source,/^ci09_src_[a-f0-9]{32}$/);
    const proc=spawn('/usr/lib/postgresql/16/bin/psql',[
      '-X','-q','-w','-A','-t','-v','ON_ERROR_STOP=1','-h','127.0.0.1',
      '-p','5432','-U','postgres','-d',source],{
      env:{PGPASSWORD:'postgres',PGCONNECT_TIMEOUT:'4',LC_ALL:'C',
        PGOPTIONS:'-c default_transaction_read_only=on -c statement_timeout=4000'},
      timeout:60000
    });
    let trouble='';
    proc.stderr.on('data',chunk=>{trouble=(trouble+chunk).slice(-600)});
    proc.stdin.on('error',err=>{trouble=err.message});
    const closed=new Promise(resolve=>{
      proc.once('error',err=>{trouble=err.message});
      proc.once('close',code=>resolve(code));
    });
    const output=createInterface({input:proc.stdout,crlfDelay:Infinity});
    const lines=output[Symbol.asyncIterator]();
    const read = async () => {
      const started=performance.now();
      proc.stdin.write(query);
      const {value,done}=await lines.next();
      const ms=performance.now()-started;
      assert.equal(done,false,'PG16 reader stopped '+trouble);
      assert.equal(value,'1|BEFORE|7|synthetic|synthetic');
      return ms;
    };
    assert.match(app,/^ci09_dump_[a-f0-9]{32}$/);
    const observe = async () => {
      proc.stdin.write(`
        WITH relevant AS (
          SELECT a.pid,a.application_name,l.relation,l.granted,l.mode
          FROM pg_stat_activity a JOIN pg_locks l ON a.pid=l.pid
          WHERE a.datname=current_database() AND l.relation IN (
            '"Company"'::regclass,'"Store"'::regclass,'"User"'::regclass,'"PilotStoreProfile"'::regclass
          )
        ) SELECT json_build_object(
            'queue',count(*) FILTER(WHERE NOT granted)::int,
            'tables',count(DISTINCT relation) FILTER(WHERE application_name='${app}'
              AND mode='AccessShareLock' AND granted)::int,
            'pid',max(pid) FILTER(WHERE application_name='${app}' AND granted)::int)
          FROM relevant;\n`);
      const {value,done}=await lines.next();
      assert.equal(done,false,'PG16 observer stopped '+trouble);
      return JSON.parse(value);
    };
    let dumpMs;
    try {
      await read();
      const phase = async (label,pid) => {
        const samples=[];
        let observations=0;
        const check = async () => {
          const row=await observe();
          assert.equal(row.queue,0,label+' unexpected waiter');
          assert.equal(row.tables,pid===null?0:4,label+' incomplete overlap');
          assert.equal(row.pid,pid,label+' different dump PID');
          observations++;
        };
        await check();
        const begin=performance.now();
        let startupMs;
        for(let i=0;i<100;i++){
          if(i===50){
            const at=performance.now();
            const [ms]=await Promise.all([read(),bootstrap()]);
            startupMs=performance.now()-at;
            samples.push(ms);
          }else samples.push(await read());
          if(i%10===9)await check();
        }
        samples.sort((a,b)=>a-b);
        const duration=round(performance.now()-begin);
        const stats={client:'psql16-loopback',label,n:samples.length,observations,queueMaxObserved:0,pid,
          p50Ms:round(samples[49]),p95Ms:round(samples[94]),maxMs:round(samples[99]),
          startupAndReadMs:round(startupMs),windowMs:duration};
        t.diagnostic('CI09 SQL '+JSON.stringify(stats));
      };
      await phase('before',null);
      const began=performance.now(),pending=startDump();
      let seen;
      do{
        seen=await observe();
        assert.equal(seen.queue,0);
        if(seen.tables===4)break;
        await pause(5);
      }while(performance.now()-began<6000);
      assert.ok(seen.pid>0 && seen.tables===4,'no complete pg_dump lock set');
      await phase('during',seen.pid);
      const r=await pending;
      if(!r.ok)throw r.error;
      dumpMs=round(performance.now()-began);
      await phase('after',null);
    } finally {
      proc.stdin.end();
      const exit=await closed;
      output.close();
      assert.equal(exit,0,'PG16 reader exit '+trouble);
    }
    const archiveInfo=await hashFile();
    assert.ok(archiveInfo.bytes>0);
    const restoreStart=performance.now();
    await cli('pg_restore',target,['--single-transaction','--exit-on-error',
      '--no-owner','--no-privileges',archive]);
    const restoreMs=round(performance.now()-restoreStart);
    assert.deepEqual(await hashFile(),archiveInfo);
    assert.equal(await sql(target,checksumSql),expected);
    await sql(target,statsSql);
    assert.equal(await sql(target,`SELECT c.plan,u."sessionVersion",s.id,p."companyId"
      FROM "Company" c CROSS JOIN "Store" s CROSS JOIN "User" u CROSS JOIN "PilotStoreProfile" p`),
      'BEFORE|7|synthetic|synthetic');
    const sizes=JSON.parse(await sql(target,`SELECT json_build_object(
      'targetBytes',pg_database_size(current_database()),
      'historyHeapToast',pg_table_size('ci09_history'),
      'historyIndexes',pg_indexes_size('ci09_history'))`));
    t.diagnostic('CI09 roundtrip '+JSON.stringify({...archiveInfo,dumpMs,restoreMs,...sizes,rows:320000}));
});
