import test from 'node:test';
import assert from 'node:assert/strict';
import {invoiceDbFixture,isolatedInvoiceDb,installPurchaseAlertFixture} from './helpers/invoice-common-draft-fixture.js';
import {applySupplierExpenseRules,listSupplierExpenseRules,setSupplierExpenseRule} from '../src/lib/supplier-expense-rule.js';

const req = (modules = ['INVENTORY', 'CASH_CONTROL']) => ({user: {id: 'owner', companyId: 'c', role: 'OWNER'}, license: {activeModules: modules}});
async function fixture() {
  const f = await invoiceDbFixture();
  await f.seed({pos: false, payment: false});
  await installPurchaseAlertFixture(f.db);
  for (const sql of [
    'ALTER TABLE "PurchaseOrder" ADD COLUMN IF NOT EXISTS "reopenVersion" int DEFAULT 0',
    'ALTER TABLE "PurchaseDocument" ADD COLUMN IF NOT EXISTS "createdByUserId" text',
    'ALTER TABLE "PurchaseDocument" ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT NOW()',
    'ALTER TABLE "MyDataInboundDocument" ADD COLUMN IF NOT EXISTS "totalNet" numeric',
    'ALTER TABLE "MyDataInboundDocument" ADD COLUMN IF NOT EXISTS "totalVat" numeric',
    `CREATE TABLE IF NOT EXISTS "PurchaseOrderPosting" ("id" text PRIMARY KEY,"orderId" text)`,
    `CREATE TABLE IF NOT EXISTS "InvoiceStockPosting" ("id" text PRIMARY KEY,"companyId" text,"sourceDocumentId" text)`,
    `CREATE TABLE IF NOT EXISTS "ManagementParameters" ("id" text PRIMARY KEY,"companyId" text NOT NULL UNIQUE,"settings" jsonb NOT NULL DEFAULT '{}'::jsonb,"updatedAt" timestamptz DEFAULT NOW())`,
    `INSERT INTO "ManagementParameters" ("id","companyId","settings") VALUES ('mp','c','{"pos":{"keep":true}}')`,
    `UPDATE "MyDataInboundDocument" SET "totalNet"=2.73,"totalVat"=0.66,"totalGross"=3.39,"issueDate"='2026-10-12'`,
  ]) await f.db.$executeRawUnsafe(sql);
  return f;
}
const state = async db => ({
  order: (await db.$queryRaw`SELECT "status" FROM "PurchaseOrder" WHERE "id"='mydata'`)[0]?.status,
  inbox: (await db.$queryRaw`SELECT "status" FROM "DocumentInbox" WHERE "id"='inbox'`)[0]?.status,
  expenses: await db.$queryRaw`SELECT d."documentNumber",d."status",d."totalNet"::text,d."totalVat"::text,d."totalGross"::text,d."documentDate"::date::text AS "date",l."description",l."productId",l."unit"
    FROM "PurchaseDocument" d JOIN "PurchaseDocumentLine" l ON l."purchaseDocumentId"=d."id" WHERE d."sourceType"='MANUAL_EXPENSE'`,
});

test('supplier expense rule: new myDATA draft of the supplier becomes one approved expense and the draft is archived, without stock', {skip: !isolatedInvoiceDb()}, async () => {
  const f = await fixture();
  try {
    const before = await f.snapshot();
    assert.equal(await applySupplierExpenseRules(f.db, req(), 's'), 0, 'no rule, nothing happens');
    assert.equal((await setSupplierExpenseRule(f.db, req(), {storeId: 's', supplierId: 'missing', category: 'TELECOM', reason: 'κάρτες'})).ok, false);
    const set = await setSupplierExpenseRule(f.db, req(), {storeId: 's', supplierId: 'sup', category: 'TELECOM', reason: 'Κάρτες PAYSAFE και χρόνος ομιλίας'});
    assert.equal(set.ok, true);
    assert.deepEqual((await listSupplierExpenseRules(f.db, 'c')).map(r => [r.supplierId, r.supplierName, r.category]), [['sup', 'Isolated supplier', 'TELECOM']]);
    assert.deepEqual((await f.db.$queryRaw`SELECT "settings"->'pos' AS pos FROM "ManagementParameters"`)[0].pos, {keep: true}, 'other parameters kept');
    assert.equal(await applySupplierExpenseRules(f.db, req(['INVENTORY']), 's'), 0, 'needs CASH_CONTROL');
    assert.equal(await applySupplierExpenseRules(f.db, req(), 's'), 1);
    const after = await state(f.db);
    assert.equal(after.order, 'ARCHIVED');
    assert.equal(after.inbox, 'ARCHIVED');
    assert.deepEqual(after.expenses, [{documentNumber: '21-ΤΔΑ 6836', status: 'APPROVED', totalNet: '2.73', totalVat: '0.66', totalGross: '3.39', date: '2026-10-12',
      description: 'Isolated supplier · Τηλεφωνία/Internet: Κάρτες PAYSAFE και χρόνος ομιλίας', productId: null, unit: 'SERVICE'}]);
    assert.equal(await f.snapshot(), before, 'no stock, payment or movement change');
    assert.equal(await applySupplierExpenseRules(f.db, req(), 's'), 0, 'idempotent');
    assert.equal((await state(f.db)).expenses.length, 1);
    const audits = await f.db.$queryRaw`SELECT "eventType" FROM "StoreOperatorAudit" ORDER BY "eventType"`;
    assert.deepEqual(audits.map(a => a.eventType), ['EXPENSE_DOCUMENT_APPROVED', 'EXPENSE_DOCUMENT_DRAFT_CREATED', 'PURCHASE_INVOICE_DRAFT_ARCHIVED', 'SUPPLIER_EXPENSE_RULE_SET']);
  } finally {await f.close();}
});

test('supplier expense rule leaves alone: other supplier, credit/2.x, self-billing, paid draft, existing expense number, VAT mismatch', {skip: !isolatedInvoiceDb()}, async () => {
  const cases = [
    ['other supplier VAT', `UPDATE "MyDataInboundDocument" SET "issuerVat"='011111111'`],
    ['credit note', `UPDATE "MyDataInboundDocument" SET "invoiceType"='5.1'`],
    ['self-billing type', `UPDATE "MyDataInboundDocument" SET "invoiceType"='2.1'`],
    ['self-pricing flag', `UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||'{"xml":"<invoiceHeader><selfPricing>true</selfPricing></invoiceHeader>"}'::jsonb`],
    ['paid draft', `UPDATE "PurchaseDocument" SET "paymentTransactionId"='pay' WHERE "id"='d-mydata'`],
    ['reopened', `UPDATE "PurchaseOrder" SET "reopenVersion"=1`],
    ['amounts do not add up', `UPDATE "MyDataInboundDocument" SET "totalVat"=0.65`],
    ['expense with same number exists', `INSERT INTO "PurchaseDocument"("id","companyId","storeId","documentNumber","documentDate","totalGross","status","sourceType") VALUES('old','c','s','21-ΤΔΑ 6836',NOW(),1,'APPROVED','MANUAL_EXPENSE')`],
  ];
  for (const [name, sql] of cases) {
    const f = await fixture();
    try {
      await f.db.$executeRawUnsafe(sql);
      await setSupplierExpenseRule(f.db, req(), {storeId: 's', supplierId: 'sup', category: 'TELECOM', reason: 'κάρτες'});
      const before = await f.snapshot();
      assert.equal(await applySupplierExpenseRules(f.db, req(), 's'), 0, name);
      const after = await state(f.db);
      assert.equal(after.order, 'NEW', name);
      assert.equal(after.inbox, 'IN_REVIEW', name);
      assert.equal(after.expenses.filter(e => e.documentNumber === '21-ΤΔΑ 6836' && e.totalGross === '3.39').length, 0, name);
      assert.equal(await f.snapshot(), before, name);
    } finally {await f.close();}
  }
});

test('removing the rule stops it', {skip: !isolatedInvoiceDb()}, async () => {
  const f = await fixture();
  try {
    await setSupplierExpenseRule(f.db, req(), {storeId: 's', supplierId: 'sup', category: 'TELECOM', reason: 'κάρτες'});
    assert.equal((await setSupplierExpenseRule(f.db, req(), {storeId: 's', supplierId: 'sup', remove: true})).removed, true);
    assert.deepEqual(await listSupplierExpenseRules(f.db, 'c'), []);
    assert.equal(await applySupplierExpenseRules(f.db, req(), 's'), 0);
    assert.equal((await state(f.db)).order, 'NEW');
  } finally {await f.close();}
});
