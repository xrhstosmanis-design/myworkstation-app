import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {schemaNoopProbe,schemaStatementIsNoop} from "../src/schema-noop.js";
import {withDdlLockTimeout} from "../src/ddl-lock-timeout.js";
import {runSchemaBootstrap} from "../src/hot-table-schema.js";

const column=(name,notNull=null)=>({name,notNull});

test("recognises only statements that are fully understood",()=>{
  assert.deepEqual(schemaNoopProbe('ALTER TABLE "Sale" ADD COLUMN IF NOT EXISTS "audience" TEXT'),{kind:"columns",relation:'"Sale"',columns:[column("audience")]});
  assert.deepEqual(schemaNoopProbe('\n ALTER TABLE IF EXISTS public."Sale"\n ADD COLUMN IF NOT EXISTS "a" DECIMAL(12,2) NOT NULL DEFAULT 0,\n ADD COLUMN IF NOT EXISTS plainName TEXT DEFAULT \'x, y; z\';').columns,[column("a"),column("plainname")]);
  assert.deepEqual(schemaNoopProbe('ALTER TABLE "CashShiftCloseReport" ALTER COLUMN "eftposTotal" DROP NOT NULL, ALTER COLUMN "cardVariance" SET NOT NULL').columns,[column("eftposTotal",false),column("cardVariance",true)]);
  assert.deepEqual(schemaNoopProbe('CREATE UNIQUE INDEX IF NOT EXISTS "i" ON "T"("a",COALESCE("b",\'\')) WHERE "c" IS NOT NULL'),{kind:"index",relation:'"T"',index:"i"});
  for(const sql of [
    'ALTER TABLE "T" ADD COLUMN "a" TEXT',
    'ALTER TABLE "T" ADD COLUMN IF NOT EXISTS "a" TEXT, ADD COLUMN "b" TEXT',
    'ALTER TABLE "T" ADD COLUMN IF NOT EXISTS "a" TEXT, DROP COLUMN "b"',
    'ALTER TABLE "T" ADD COLUMN IF NOT EXISTS "a" TEXT; UPDATE "T" SET "a"=1',
    'ALTER TABLE "T" ADD COLUMN IF NOT EXISTS "a" TEXT -- note',
    'ALTER TABLE "T" ALTER COLUMN "a" TYPE NUMERIC(12,8)',
    'ALTER TABLE "T" ALTER COLUMN "a" SET DEFAULT 0',
    'CREATE INDEX "i" ON "T"("a")',
    'CREATE INDEX CONCURRENTLY IF NOT EXISTS "i" ON "T"("a")',
    'DROP TRIGGER IF EXISTS t ON "T"',
    'DO $$ BEGIN ALTER TABLE "T" ADD COLUMN IF NOT EXISTS "a" TEXT; END $$',
    'UPDATE "T" SET "a"=1',''])assert.equal(schemaNoopProbe(sql),null,sql);
});

test("a failed catalogue read or a parameterised statement runs exactly as before",async()=>{
  const calls=[],tx={$executeRawUnsafe:async sql=>{calls.push(sql);return 5},$executeRaw:async()=>{calls.push("template");return 5}};
  let probes=0;
  const db=withDdlLockTimeout({$queryRawUnsafe:async()=>{probes++;throw new Error("down")},$transaction:work=>work(tx)});
  const sql='ALTER TABLE "T" ADD COLUMN IF NOT EXISTS "a" TEXT';
  assert.equal(await db.$executeRawUnsafe(sql),5);assert.equal(calls.at(-1),sql);assert.equal(probes,1);
  assert.equal(await db.$executeRaw`ALTER TABLE "T" ADD COLUMN IF NOT EXISTS "a" TEXT DEFAULT ${"x"}`,5);assert.equal(probes,1);
});

const isolated=()=>{try{const url=new URL(process.env.DATABASE_URL);return ["localhost","127.0.0.1","postgres"].includes(url.hostname)&&/test/i.test(url.pathname)}catch{return false}};

test("applied statements never wait for a busy table on PostgreSQL",{skip:!isolated()},async t=>{
  const {PrismaClient}=await import("@prisma/client"),admin=new PrismaClient(),schema="schema_noop_"+crypto.randomUUID().replaceAll("-","");
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  const url=new URL(process.env.DATABASE_URL);url.searchParams.set("schema",schema);
  const raw=new PrismaClient({datasources:{db:{url:url.toString()}}}),reader=new PrismaClient({datasources:{db:{url:url.toString()}}});
  t.after(async()=>{await raw.$disconnect();await reader.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);await admin.$disconnect()});
  await raw.$executeRawUnsafe('CREATE TABLE "BusyTable"("id" TEXT PRIMARY KEY,"optional" TEXT)');
  const applied=[
    'ALTER TABLE "BusyTable" ADD COLUMN IF NOT EXISTS "one" TEXT',
    'ALTER TABLE "BusyTable" ADD COLUMN IF NOT EXISTS "two" DECIMAL(12,2) NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS three BOOLEAN NOT NULL DEFAULT FALSE',
    'ALTER TABLE "BusyTable" ADD COLUMN IF NOT EXISTS "checked" INTEGER CHECK ("checked">=0), ADD COLUMN IF NOT EXISTS "parent" TEXT REFERENCES "BusyTable"("id")',
    'ALTER TABLE "BusyTable" ALTER COLUMN "optional" DROP NOT NULL',
    'ALTER TABLE "BusyTable" ALTER COLUMN "two" SET NOT NULL',
    'CREATE INDEX IF NOT EXISTS "BusyTable_one_idx" ON "BusyTable"("one")',
    'CREATE UNIQUE INDEX IF NOT EXISTS "BusyTable_two_uq" ON "BusyTable"("two") WHERE "one" IS NOT NULL'
  ];
  const logs=[],db=withDdlLockTimeout(raw,{timeoutMs:300,attempts:1,log:(...args)=>logs.push(args)});
  // First start: nothing is applied yet, so the real statements run.
  for(const sql of applied.slice(0,3))assert.equal(await schemaStatementIsNoop(raw,sql),false);
  for(const sql of applied)await db.$executeRawUnsafe(sql);
  for(const sql of applied)assert.equal(await schemaStatementIsNoop(raw,sql),true,sql);
  // Repeating the originals on the server changes nothing either: same columns, constraints and indexes.
  const catalogue=()=>raw.$queryRawUnsafe(`SELECT (SELECT array_agg(attname::text||format_type(atttypid,atttypmod)||attnotnull ORDER BY attnum) FROM pg_attribute WHERE attrelid='"BusyTable"'::regclass AND attnum>0) AS columns,(SELECT array_agg(conname::text ORDER BY conname) FROM pg_constraint WHERE conrelid='"BusyTable"'::regclass) AS constraints,(SELECT array_agg(indexrelid::regclass::text ORDER BY 1) FROM pg_index WHERE indrelid='"BusyTable"'::regclass) AS indexes`);
  const before=await catalogue();for(const sql of applied)await raw.$executeRawUnsafe(sql);assert.deepEqual(await catalogue(),before);
  assert.equal(await schemaStatementIsNoop(raw,'ALTER TABLE "Absent" ADD COLUMN IF NOT EXISTS "one" TEXT'),false);
  assert.equal(await schemaStatementIsNoop(raw,'ALTER TABLE "BusyTable" ADD COLUMN IF NOT EXISTS "one" TEXT, ADD COLUMN IF NOT EXISTS "new" TEXT'),false);
  assert.equal(await schemaStatementIsNoop(raw,'ALTER TABLE "BusyTable" ALTER COLUMN "two" DROP NOT NULL'),false);
  // Next start while another connection holds the table, as an open sale does.
  await reader.$transaction(async tx=>{
    await tx.$executeRawUnsafe('INSERT INTO "BusyTable"("id") VALUES(\'sale\')');
    for(const sql of applied)assert.equal(await db.$executeRawUnsafe(sql),0);
    await runSchemaBootstrap(raw,applied,{lockTimeout:"300ms"});
    // A genuinely new column still needs the lock and still gives way.
    await assert.rejects(db.$executeRawUnsafe('ALTER TABLE "BusyTable" ADD COLUMN IF NOT EXISTS "new" TEXT'),/lock timeout/);
    // The unguarded client shows that PostgreSQL would have waited.
    await assert.rejects(raw.$transaction(async inner=>{await inner.$executeRawUnsafe("SET LOCAL lock_timeout='300ms'");await inner.$executeRawUnsafe(applied[0])}),/lock timeout/);
  },{timeout:30000});
  assert.equal(logs.length,0);
  await db.$executeRawUnsafe('ALTER TABLE "BusyTable" ADD COLUMN IF NOT EXISTS "new" TEXT');
  assert.equal(await schemaStatementIsNoop(raw,'ALTER TABLE "BusyTable" ADD COLUMN IF NOT EXISTS "new" TEXT'),true);
});
