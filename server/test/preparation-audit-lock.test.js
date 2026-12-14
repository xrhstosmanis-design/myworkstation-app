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
    const [original] = await trigger();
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
