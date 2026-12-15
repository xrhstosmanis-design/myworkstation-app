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

test('BACKUP-01: PG16 dump holds all four readers through startup and restores the pre-write cut atomically',
  { skip: !ci, timeout: 90000 }, async t => {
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
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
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
      pending = cli('pg_dump', source, ['-Fc','--no-owner','--no-acl','--file',archive],
        {PGAPPNAME:app}).then(()=>({ok:true}), error=>({ok:false,error}));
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
  } finally {
    await pending;
    await Promise.all([startup.$disconnect(),gate.$disconnect()]);
    await rm(dir,{recursive:true,force:true});
    for(const name of created.reverse())await sql('myworkstation_test','DROP DATABASE "'+name+'"');
  }
});
