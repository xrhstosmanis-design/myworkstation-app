import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';

test('video bootstrap preserves installed triggers under load and repairs missing or changed definitions', {
  skip: !process.env.DATABASE_URL, timeout: 30000
}, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
  assert.match(url.pathname, /_test$/);
  const {PrismaClient} = await import('@prisma/client');
  const db = new PrismaClient();
  const schema = 'video_test_' + randomUUID().replaceAll('-', '');
  const source = await readFile(new URL('../src/video-events-bootstrap.js',import.meta.url),'utf8');
  const commands = Array.from(source.matchAll(/prisma\.\$executeRawUnsafe\(`([^`]+)`\)/g), m=>m[1])
    .filter(sql=>sql.includes('_video_event"'));
  assert.ok(commands.length >= 3);
  const run = fn => db.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET LOCAL search_path TO "' + schema + '"');
    await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '500ms'");
    return fn(tx);
  }, {timeout: 10000});
  const bootstrap = () => run(async tx => {
    for (const sql of commands) await tx.$executeRawUnsafe(sql);
  });
  const snapshot = () => run(tx => tx.$queryRawUnsafe(`
    SELECT t.oid::text id,t.tgname::text name,t.tgenabled::text enabled,pg_get_triggerdef(t.oid) def
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    WHERE c.relnamespace=current_schema()::regnamespace AND NOT t.tgisinternal ORDER BY t.tgname`));
  try {
    await db.$executeRawUnsafe('CREATE SCHEMA "' + schema + '"');
    await run(async tx => {
      await tx.$executeRawUnsafe('CREATE TABLE "StoreTransaction" (id text, "reversedAt" timestamptz)');
      await tx.$executeRawUnsafe('CREATE TABLE "CashShiftSession" (id text, status text)');
      await tx.$executeRawUnsafe('CREATE TABLE "PosSaleActionAudit" (id text)');
      await tx.$executeRawUnsafe('CREATE TABLE events (src text, op text)');
      await tx.$executeRawUnsafe(`CREATE FUNCTION "captureVideoOperationalEvent"() RETURNS trigger AS $$
        BEGIN INSERT INTO events VALUES (TG_TABLE_NAME,TG_OP); RETURN NEW; END $$ LANGUAGE plpgsql`);
    });
    await bootstrap();
    const before = await snapshot();
    assert.equal(before.length,3);
    await run(async reader => {
      await reader.$executeRawUnsafe('LOCK TABLE "StoreTransaction","CashShiftSession","PosSaleActionAudit" IN ACCESS SHARE MODE');
      await assert.rejects(run(tx=>tx.$executeRawUnsafe('DROP TRIGGER "StoreTransaction_video_event" ON "StoreTransaction"')),e=>e.meta?.code==='55P03');
      await bootstrap();
      await run(async tx=>{
        await tx.$executeRawUnsafe("INSERT INTO \"StoreTransaction\" VALUES ('a',NULL)");
        await tx.$executeRawUnsafe('UPDATE "StoreTransaction" SET "reversedAt"=now()');
        await tx.$executeRawUnsafe("INSERT INTO \"CashShiftSession\" VALUES ('s','OPEN')");
        await tx.$executeRawUnsafe("UPDATE \"CashShiftSession\" SET status='CLOSED'");
        await tx.$executeRawUnsafe("INSERT INTO \"PosSaleActionAudit\" VALUES ('p')");
        await tx.$executeRawUnsafe('UPDATE "StoreTransaction" SET id=id');
        assert.equal((await tx.$queryRawUnsafe('SELECT * FROM events')).length,5);
      });
    });
    assert.deepEqual(await snapshot(),before);
    await run(async tx=>{
      await tx.$executeRawUnsafe('ALTER TABLE "StoreTransaction" DISABLE TRIGGER "StoreTransaction_video_event"');
      await tx.$executeRawUnsafe('DROP TRIGGER "PosSaleActionAudit_video_event" ON "PosSaleActionAudit"');
      await tx.$executeRawUnsafe('DROP TRIGGER "CashShiftSession_video_event" ON "CashShiftSession"');
      await tx.$executeRawUnsafe('CREATE TRIGGER "CashShiftSession_video_event" AFTER INSERT OR UPDATE OF id ON "CashShiftSession" FOR EACH ROW EXECUTE FUNCTION "captureVideoOperationalEvent"()');
    });
    await bootstrap();
    const definition = ({name,enabled,def})=>({name,enabled,def});
    assert.deepEqual((await snapshot()).map(definition),before.map(definition));
  } finally {
    try { await db.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE'); }
    finally { await db.$disconnect(); }
  }
});

test('video columns upgrade legacy rows and then tolerate concurrent readers on both tables', {
  skip: !process.env.DATABASE_URL, timeout: 30000
}, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
  assert.match(url.pathname, /_test$/);
  const {PrismaClient} = await import('@prisma/client');
  const db = new PrismaClient();
  const schema = 'video_test_' + randomUUID().replaceAll('-', '');
  const source = await readFile(new URL('../src/video-events-bootstrap.js',import.meta.url),'utf8');
  const commands = Array.from(source.matchAll(/prisma\.\$executeRawUnsafe\(`([^`]+)`\)/g), m=>m[1])
    .filter(sql=>/ALTER TABLE "(StoreVideoConnection|VideoOperationalEvent)" (ADD COLUMN|ALTER COLUMN)|^UPDATE "VideoOperationalEvent"/.test(sql));
  const run = fn => db.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET LOCAL search_path TO "' + schema + '"');
    await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '500ms'");
    return fn(tx);
  }, {timeout: 10000});
  const bootstrap = () => run(async tx => {
    for (const sql of commands) await tx.$executeRawUnsafe(sql);
  });
  try {
    await db.$executeRawUnsafe('CREATE SCHEMA "' + schema + '"');
    await run(async tx=>{
      await tx.$executeRawUnsafe('CREATE TABLE "StoreVideoConnection" ("companyId" text, "storeId" text, "retentionDays" integer)');
      await tx.$executeRawUnsafe('CREATE TABLE "VideoOperationalEvent" ("companyId" text, "storeId" text, "eventAt" timestamptz, "nvrEventAt" timestamptz)');
      await tx.$executeRawUnsafe(`INSERT INTO "StoreVideoConnection" VALUES ('c','s',7)`);
      await tx.$executeRawUnsafe(`INSERT INTO "VideoOperationalEvent" VALUES ('c','s',now(),now())`);
    });
    await bootstrap();
    await run(async tx=>{
      assert.deepEqual(await tx.$queryRawUnsafe(`SELECT "timeSyncStatus","audioEnabled","privacyMode" FROM "StoreVideoConnection"`),
        [{timeSyncStatus:'NOT_CHECKED',audioEnabled:false,privacyMode:'EVENT_ONLY'}]);
      assert.deepEqual(await tx.$queryRawUnsafe(`SELECT "expiresAt"="eventAt"+interval '7 days' AS retained,
        "clipEndAt"-"clipStartAt"=interval '90 seconds' AS bounds, "clipStatus" FROM "VideoOperationalEvent"`),
        [{retained:true,bounds:true,clipStatus:'NOT_REQUESTED'}]);
      await tx.$executeRawUnsafe('ALTER TABLE "VideoOperationalEvent" ALTER COLUMN "expiresAt" DROP NOT NULL');
    });
    await bootstrap();
    await run(async reader=>{
      assert.deepEqual(await reader.$queryRawUnsafe(`SELECT attnotnull FROM pg_attribute WHERE attrelid='"VideoOperationalEvent"'::regclass AND attname='expiresAt'`),[{attnotnull:true}]);
      await reader.$executeRawUnsafe('LOCK TABLE "StoreVideoConnection","VideoOperationalEvent" IN ACCESS SHARE MODE');
      await bootstrap();
    });
  } finally {
    try { await db.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE'); }
    finally { await db.$disconnect(); }
  }
});
