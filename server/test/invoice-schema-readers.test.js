import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {isolatedInvoiceDb} from './helpers/invoice-common-draft-fixture.js';
import {ensureInvoiceCommonDraftSchema} from '../src/lib/invoice-common-draft.js';
import {createInvoiceStockExclusionEmailScheduler} from '../src/services/invoice-stock-exclusion-email.js';

// Observe the actual sweep promise, including a rejected schema query.
async function sweep(db) {
  let tick, result;
  const original = globalThis.setInterval;
  try {
    globalThis.setInterval = fn => { tick = fn; return {unref() {}}; };
    createInvoiceStockExclusionEmailScheduler({
      db,
      send: () => assert.fail('empty LAB queue must not send'),
      work: {stopping: false, onStop() {}, track(p) { result = p; return p; }}
    }).start();
  } finally { globalThis.setInterval = original; }
  tick();
  assert.ok(result);
  await result;
}

test('schema guard skips only installed columns and retries after a catalog error', async () => {
  const calls = [];
  let available = false;
  const db = {
    $queryRaw() {
      if (!available) throw new Error('test catalog unavailable');
      return [{present: true, ready: true, installed: true}];
    },
    $executeRawUnsafe(sql) { calls.push(sql); },
    $executeRaw([sql]) { calls.push(sql); },
    $transaction(fn) { return fn({$queryRaw: () => []}); }
  };
  await assert.rejects(ensureInvoiceCommonDraftSchema(db), /test catalog unavailable/);
  assert.deepEqual(calls, []);
  available = true;
  await ensureInvoiceCommonDraftSchema(db);
  await sweep(db);
  assert.ok(calls.some(sql => sql.includes('InvoiceDraftAlias')));
  assert.ok(!calls.some(sql => sql.includes('ALTER TABLE')));
});

test('Postgres repairs partial invoice schemas and avoids exclusive locks behind readers',
  {skip: !isolatedInvoiceDb(), timeout: 30000}, async () => {
    const schema = 'invoice_readers_' + randomUUID().replaceAll('-', '');
    const admin = new PrismaClient();
    const url = new URL(process.env.DATABASE_URL);
    url.searchParams.set('schema', schema);
    url.searchParams.set('connection_limit', '1');
    const setup = new PrismaClient({datasourceUrl: url.href});
    const candidate = new PrismaClient({datasourceUrl: url.href});
    let created = false;
    try {
      await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
      created = true;
      await setup.$executeRaw`CREATE TABLE "PurchaseOrder" (id text)`;
      await setup.$executeRaw`INSERT INTO "PurchaseOrder" (id) VALUES ('test')`;
      await setup.$executeRaw`CREATE TABLE "AutomaticReportDispatchPolicy" ("companyId" text, "storeId" text, "reportType" text)`;
      await setup.$executeRaw`CREATE TABLE "InvoiceStockExclusionEmail" (
        "sentAt" timestamptz, "nextAttemptAt" timestamptz, "companyId" text, "storeId" text,
        "orderId" text, "reopenVersion" integer)`;
      await ensureInvoiceCommonDraftSchema(setup);
      assert.equal((await setup.$queryRaw`SELECT "reopenVersion" FROM "PurchaseOrder"`)[0].reopenVersion, 0);
      await sweep(setup);
      await setup.$executeRaw`ALTER TABLE "InvoiceStockExclusionEmail" DROP COLUMN "lastFailure"`;
      await sweep(setup);
      await setup.$queryRaw`SELECT "messageId", "lastFailure" FROM "InvoiceStockExclusionEmail" LIMIT 0`;
      await candidate.$executeRawUnsafe("SET lock_timeout = '500ms'");
      await setup.$transaction(async hold => {
        await hold.$queryRaw`SELECT id FROM "PurchaseOrder" LIMIT 1`;
        await hold.$queryRaw`SELECT "messageId" FROM "InvoiceStockExclusionEmail" LIMIT 1`;
        const blocked = e => e.meta?.code === '55P03';
        await assert.rejects(candidate.$executeRawUnsafe('ALTER TABLE IF EXISTS "PurchaseOrder" ADD COLUMN IF NOT EXISTS "reopenVersion" INTEGER NOT NULL DEFAULT 0'), blocked);
        await assert.rejects(candidate.$executeRawUnsafe('ALTER TABLE "InvoiceStockExclusionEmail" ADD COLUMN IF NOT EXISTS "messageId" TEXT, ADD COLUMN IF NOT EXISTS "lastFailure" TEXT'), blocked);
        await ensureInvoiceCommonDraftSchema(candidate);
        await sweep(candidate);
      }, {timeout: 15000});
    } finally {
      await Promise.all([setup.$disconnect(), candidate.$disconnect()]);
      try {
        if (created) await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
      } finally { await admin.$disconnect(); }
    }
  });
