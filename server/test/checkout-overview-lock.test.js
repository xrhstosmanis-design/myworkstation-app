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
