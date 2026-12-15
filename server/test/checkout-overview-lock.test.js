import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {executeHotTableBootstrap} from '../src/hot-table-schema.js';

const route = name => readFile(new URL('../src/routes/' + name + '.js', import.meta.url), 'utf8');
const ledger = await route('store-transactions');
const pos = await route('store-pos');
const columns = [...(ledger + '\n' + pos).matchAll(/`(ALTER TABLE "(?:CashShiftSession|BankLedgerEntry|Sale)" ADD COLUMN IF NOT EXISTS "(?:openedByName|closedByName|terminalPos|proofAmount|operationChannel|audience)" [^`]+)`/g)].map(m => m[1]);

test('checkout and overview probe only the six audited definitions', async () => {
  assert.equal(new Set(columns).size, 6);
  assert.match(ledger, /for\s*\(const sql of tableStatements\)\s*await executeHotTableBootstrap\(prisma,\s*sql\)/);
  for (const sql of columns) {
    if (sql.startsWith('ALTER TABLE "Sale"')) assert.ok(pos.includes('executeHotTableBootstrap(prisma,`' + sql + '`)'));
    const calls = [];
    const client = {
      $queryRaw: async () => [{present:true}],
      $executeRawUnsafe: async statement => calls.push(statement)
    };
    await executeHotTableBootstrap(client, sql);
    assert.deepEqual(calls, []);
    const changed = sql + ', ADD COLUMN "other" text';
    await executeHotTableBootstrap(client, changed);
    assert.deepEqual(calls, [changed]);
  }
});

test('installed checkout columns do not queue behind a reader, missing columns still install', {
  skip: !process.env.DATABASE_URL, timeout: 30000
}, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
  assert.match(url.pathname, /_test$/);
  const {PrismaClient} = await import('@prisma/client');
  const db = new PrismaClient();
  const schema = 'checkout_test_' + randomUUID().replaceAll('-', '');
  const run = fn => db.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET LOCAL search_path TO "' + schema + '"');
    await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '500ms'");
    return fn(tx);
  }, {timeout: 10000});
  const bootstrap = () => run(async tx => {
    for (const sql of columns) await executeHotTableBootstrap(tx, sql);
  });
  const read = async tx => {
    await tx.$queryRawUnsafe('SELECT "openedByName","closedByName","terminalPos" FROM "CashShiftSession"');
    await tx.$queryRawUnsafe('SELECT "proofAmount" FROM "BankLedgerEntry"');
    await tx.$queryRawUnsafe('SELECT "operationChannel","audience" FROM "Sale"');
  };
  try {
    await db.$executeRawUnsafe('CREATE SCHEMA "' + schema + '"');
    await run(async tx => {
      for (const table of ['CashShiftSession','BankLedgerEntry','Sale']) {
        await tx.$executeRawUnsafe('CREATE TABLE "' + table + '" (id text)');
      }
    });
    await bootstrap();
    // Isolate the observed Sale ALTER from the shift and ledger probes.
    await run(async reader => {
      await reader.$queryRawUnsafe('SELECT "operationChannel" FROM "Sale"');
      await bootstrap();
      await run(read);
    });
    await run(async reader => {
      await read(reader);
      await bootstrap();
      await run(read);
    });
    await run(tx => tx.$executeRawUnsafe('ALTER TABLE "Sale" DROP COLUMN "audience"'));
    await bootstrap();
    await run(read);
  } finally {
    try { await db.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE'); }
    finally { await db.$disconnect(); }
  }
});

test('Sale startup leaves a concurrent update free to finish while its reader stays open', {
  skip: process.env.GITHUB_ACTIONS !== 'true' || process.env.NODE_ENV !== 'test' ||
    process.env.DATABASE_URL !== 'postgresql://postgres:postgres@localhost:5432/myworkstation_test',
  timeout: 35000
}, async () => {
  const {PrismaClient} = await import('@prisma/client');
  const schema = 'checkout_queue_' + randomUUID().replaceAll('-', '');
  const [reader, startup, writer] = Array.from({length:3}, () => new PrismaClient());
  const alter = columns.find(sql => sql.startsWith('ALTER TABLE "Sale" ADD COLUMN IF NOT EXISTS "operationChannel"'));
  assert.ok(alter);
  const run = (db, fn) => db.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET LOCAL search_path TO "' + schema + '"');
    await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '8s'");
    return fn(tx);
  }, {timeout: 15000});
  const read = tx => tx.$queryRaw`SELECT "operationChannel", posted FROM "Sale" WHERE id=1`;
  const update = tx => tx.$executeRaw`UPDATE "Sale" SET posted=posted+1 WHERE id=1`;
  async function waitFor(tx, mode) {
    const until = Date.now()+3000;
    do {
      const [row] = await tx.$queryRaw`SELECT EXISTS (
        SELECT 1 FROM pg_locks WHERE relation='"Sale"'::regclass
          AND database=(SELECT oid FROM pg_database WHERE datname=current_database())
          AND mode=${mode} AND NOT granted
      ) AS waiting`;
      if (row.waiting) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    } while (Date.now() < until);
    assert.fail('Expected a queued ' + mode);
  }
  const pending = [];
  function start(db, fn) {
    // Capture early failures until the reader has released the control lock.
    pending.push(run(db,fn).then(value => ({value}),error => ({error})));
  }
  try {
    await reader.$executeRawUnsafe('CREATE SCHEMA "' + schema + '"');
    await run(reader, async tx => {
      await tx.$executeRawUnsafe('CREATE TABLE "Sale" (id integer PRIMARY KEY, posted integer NOT NULL)');
      await tx.$executeRawUnsafe(alter);
      await tx.$executeRawUnsafe('INSERT INTO "Sale" (id,posted) VALUES (1,0)');
    });
    await Promise.all([startup.$connect(), writer.$connect()]);
    // Control. The existing column does not prevent the original ALTER from
    // queuing first and a compatible writer from queuing behind it.
    await run(reader, async tx => {
      await read(tx);
      start(startup, db => db.$executeRawUnsafe(alter));
      await waitFor(tx,'AccessExclusiveLock');
      start(writer, update);
      await waitFor(tx,'RowExclusiveLock');
      assert.equal((await read(tx))[0].posted, 0);
    });
    const results = await Promise.all(pending);
    for (const result of results) if (result.error) throw result.error;
    assert.equal(results[1].value, 1);
    // Candidate. Keep both the reader and startup transaction open during
    // the update. A redundant ALTER here would conflict with the reader.
    await run(reader, async tx => {
      assert.equal((await read(tx))[0].posted, 1);
      await run(startup, async db => {
        await db.$executeRawUnsafe("SET LOCAL lock_timeout = '500ms'");
        await executeHotTableBootstrap(db, alter);
        assert.equal(await run(writer, update), 1);
      });
      assert.deepEqual(await read(tx), [{operationChannel:'COUNTER',posted:2}]);
    });
  } finally {
    await Promise.all(pending);
    try { await reader.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE'); }
    finally { await Promise.all([reader, startup, writer].map(db => db.$disconnect())); }
  }
});
