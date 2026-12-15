import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';

test('preparation bootstrap keeps installed triggers and columns usable during concurrent reads', {
  skip: !process.env.DATABASE_URL, timeout: 30000
}, async () => {
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));
  assert.match(url.pathname, /_test$/);
  const {PrismaClient} = await import('@prisma/client');
  const db = new PrismaClient();
  const schema = 'prep_test_' + randomUUID().replaceAll('-', '');
  const source = await readFile(new URL('../src/routes/store-preparation.js',import.meta.url),'utf8');
  const body = source.slice(source.indexOf('export async function ensurePreparationBatchTable'),source.indexOf('preparationBatchReady=true'));
  const commands = Array.from(body.matchAll(/prisma\.\$executeRawUnsafe\(`([^`]+)`\)/g), match => match[1]);
  assert.ok(commands.length > 10);
  const run = fn => db.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET LOCAL search_path TO "' + schema + '"');
    await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '500ms'");
    return fn(tx);
  }, {timeout: 10000});
  const bootstrap = () => run(async tx => {
    for (const sql of commands) await tx.$executeRawUnsafe(sql);
  });
  const trigger = () => run(tx => tx.$queryRawUnsafe(`
    SELECT oid::text AS id, tgenabled::text AS enabled, tgtype::int AS kind
    FROM pg_trigger WHERE tgrelid='"StoreOperatorAudit"'::regclass
      AND tgname='mws_consume_preparation_stock_after_pos_sale'`));
  const stockTrigger = () => run(tx => tx.$queryRawUnsafe(`
    SELECT oid::text AS id, tgenabled::text AS enabled, tgtype::int AS kind
    FROM pg_trigger WHERE tgrelid='"PreparationStockConsumption"'::regclass
      AND tgname='mws_record_preparation_stock_movement_after_insert'`));
  try {
    await db.$executeRawUnsafe('CREATE SCHEMA "' + schema + '"');
    await run(async tx => {
      await tx.$executeRawUnsafe('CREATE TABLE "Product" (id text, "companyId" text, unit text)');
      await tx.$executeRawUnsafe('CREATE TABLE "StoreOperatorAudit" (id text, "eventType" text, details jsonb)');
    });
    await bootstrap();
    // Reproduce the original two-request interleaving as separately committed
    // statements, with no timing assumptions. The second CREATE must fail.
    const drop = 'DROP TRIGGER IF EXISTS "mws_consume_preparation_stock_after_pos_sale" ON "StoreOperatorAudit"';
    const create = 'CREATE TRIGGER "mws_consume_preparation_stock_after_pos_sale" AFTER INSERT ON "StoreOperatorAudit" FOR EACH ROW EXECUTE FUNCTION mws_consume_preparation_stock_from_pos_audit()';
    const statement = sql => run(tx => tx.$executeRawUnsafe(sql));
    await statement(drop);
    await statement(drop);
    await statement(create);
    await assert.rejects(statement(create), e => e.meta?.code === '42710');

    const [original] = await trigger();
    const guard = commands.find(sql => sql.includes('DO $audit_trigger$'));
    assert.ok(guard);
    await run(async reader => {
      await reader.$queryRawUnsafe('SELECT id FROM "StoreOperatorAudit"');
      await Promise.all([statement(guard), statement(guard)]);
      assert.deepEqual(await trigger(), [original]);
    });
    const [stock] = await stockTrigger();
    assert.equal(stock.kind, 5);
    assert.equal(stock.enabled, 'O');
    assert.equal(original.kind, 5);
    assert.equal(original.enabled, 'O');
    // Isolate the observed audit DROP TRIGGER from earlier stock DDL.
    await run(async reader => {
      await reader.$queryRawUnsafe('SELECT id FROM "StoreOperatorAudit"');
      await bootstrap();
      assert.deepEqual(await trigger(), [original]);
    });
    await run(async reader => {
      await reader.$queryRawUnsafe('SELECT id FROM "StoreOperatorAudit"');
      await reader.$queryRawUnsafe('SELECT "saleId","tableOrderId","consumedAt","readyAt" FROM "StorePreparationBatch" LIMIT 1');
      await reader.$queryRawUnsafe('SELECT id FROM "PreparationStockConsumption" LIMIT 1');
      await bootstrap();
      await run(async tx => {
        await tx.$executeRawUnsafe(`INSERT INTO "StoreOperatorAudit" VALUES ('test','OTHER','{}')`);
        assert.deepEqual(await tx.$queryRawUnsafe('SELECT id FROM "StoreOperatorAudit" FOR UPDATE SKIP LOCKED'), [{id:'test'}]);
      });
    });
    assert.deepEqual(await trigger(), [original]);
    assert.deepEqual(await stockTrigger(), [stock]);
    await run(async tx => {
      await tx.$executeRawUnsafe('ALTER TABLE "PreparationStockConsumption" DISABLE TRIGGER mws_record_preparation_stock_movement_after_insert');
      await tx.$executeRawUnsafe('ALTER TABLE "StorePreparationBatch" DROP COLUMN "consumedAt", DROP COLUMN "tableOrderId"');
    });
    await bootstrap();
    assert.equal((await stockTrigger())[0].enabled, 'O');
    await run(tx => tx.$queryRawUnsafe('SELECT "saleId","tableOrderId","consumedAt","readyAt" FROM "StorePreparationBatch" LIMIT 1'));
    await run(tx => tx.$executeRawUnsafe('ALTER TABLE "StoreOperatorAudit" DISABLE TRIGGER mws_consume_preparation_stock_after_pos_sale'));
    await bootstrap();
    assert.equal((await trigger())[0].enabled, 'O');
  } finally {
    try { await db.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE'); }
    finally { await db.$disconnect(); }
  }
});

test('table orders and preparation share a cold start, propagate failure and retry once', async () => {
  const {prisma} = await import('../src/prisma.js');
  const {ensurePreparationBatchTable} = await import('../src/routes/store-preparation.js');
  const original = prisma.$executeRawUnsafe;
  const calls = [];
  const failure = new Error('synthetic initialization failure');
  try {
    prisma.$executeRawUnsafe = async sql => {
      calls.push(sql);
      if (calls.length === 1) throw failure;
      return 0;
    };
    const pair = () => [ensurePreparationBatchTable(), ensurePreparationBatchTable()];
    const failed = await Promise.allSettled(pair());
    assert.deepEqual(failed, [{status:'rejected',reason:failure},{status:'rejected',reason:failure}]);
    assert.equal(calls.length, 1);
    await Promise.all(pair());
    assert.equal(calls.filter(sql => sql.includes('DO $audit_trigger$')).length, 1);
    assert.equal(calls.filter(sql => sql.includes('DO $stock_trigger$')).length, 1);
    const count = calls.length;
    await ensurePreparationBatchTable();
    assert.equal(calls.length, count);
  } finally {
    prisma.$executeRawUnsafe = original;
  }
});
