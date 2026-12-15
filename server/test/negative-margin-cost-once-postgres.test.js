import test from 'node:test';
import assert from 'node:assert/strict';
import {Prisma, PrismaClient} from '@prisma/client';
import {readNegativeMarginWarnings} from '../src/services/negative-margin-warnings.js';

const input = {companyId: 'c', storeId: 's'};
async function warningQuery() {
  let query;
  await readNegativeMarginWarnings({
    $queryRaw(parts, ...values) {
      query = Prisma.sql(parts, ...values);
      return [];
    }
  }, input);
  return query;
}

test('margin filters and output share the priced rows and search is applied before materialization', async () => {
  const {text} = await warningQuery();
  assert.match(text, /priced AS MATERIALIZED\s*\([\s\S]*strpos\(lower\(p\."name"\)[\s\S]*netted AS/i);
});

function isolatedDatabase() {
  try {
    const url = new URL(process.env.DATABASE_URL);
    return process.env.NODE_ENV === 'test' && ['localhost','127.0.0.1','postgres'].includes(url.hostname)
      && /test/i.test(url.pathname);
  } catch { return false; }
}

const schema = [
  'CREATE TEMP TABLE "StoreOperatorAudit" (id text, "storeId" text, "companyId" text, "eventType" text, details jsonb, "createdAt" timestamp)',
  'CREATE TEMP TABLE "Product" (id text PRIMARY KEY, "companyId" text, sku text, name text, active boolean, "salePrice" numeric, "vatRate" numeric)',
  'CREATE TEMP TABLE "StoreProduct" ("storeId" text, "productId" text, active boolean, "salePrice" numeric, "vatDepartmentIdOverride" text, PRIMARY KEY ("storeId","productId"))',
  'CREATE TEMP TABLE "PurchaseDocument" (id text PRIMARY KEY, "companyId" text, "storeId" text, status text, "documentType" text, "sourceType" text, "documentNumber" text, "documentDate" timestamp, "createdAt" timestamp, "supplierId" text)',
  'CREATE TEMP TABLE "PurchaseDocumentLine" (id text PRIMARY KEY, "purchaseDocumentId" text, "productId" text, quantity numeric, unit text, "unitsPerPackage" numeric, "netAmount" numeric)',
  'CREATE TEMP TABLE "PurchaseOrder" (id text PRIMARY KEY, "companyId" text, "storeId" text)',
  'CREATE TEMP TABLE "PurchaseOrderLine" ("orderId" text, "productId" text, quantity numeric, "netAmount" numeric, "exciseTotal" numeric, "invoiceUnit" text, "stockUnitsPerInvoiceUnit" numeric)',
  'CREATE TEMP TABLE "StockMovement" (id text, "storeId" text, "productId" text, "sourceType" text, "sourceId" text, "movementType" text, "unitCost" numeric, "createdAt" timestamp)',
  'CREATE TEMP TABLE "Supplier" (id text PRIMARY KEY, "companyId" text, name text)',
  'CREATE TEMP TABLE "ManagementVatDepartment" (id text PRIMARY KEY, "companyId" text, "vatRate" numeric)'
];

test('Postgres plans one cost lookup chain and preserves scoped POS results', {skip: !isolatedDatabase()}, async () => {
  const db = new PrismaClient();
  try {
    await db.$transaction(async tx => {
      for (const sql of schema) await tx.$executeRawUnsafe(sql + ' ON COMMIT DROP');
      await tx.$executeRaw`INSERT INTO "Product" SELECT i::text,'c','SKU'||i,'Item '||i,true,1.24,24 FROM generate_series(1,6) i`;
      await tx.$executeRaw`INSERT INTO "StoreProduct" SELECT 's',id,true,NULL,NULL FROM "Product"`;
      await tx.$executeRaw`INSERT INTO "PurchaseDocument" VALUES
        ('a','c','s','APPROVED','INVOICE','PURCHASE_ORDER','A','2026-01-01',now(),NULL),
        ('b','c','s','APPROVED','CREDIT_NOTE',NULL,'B','2026-01-02',now(),NULL),
        ('c','c','other','APPROVED','INVOICE',NULL,'C','2026-01-03',now(),NULL),
        ('d','c','s','DRAFT','INVOICE',NULL,'D','2026-01-04',now(),NULL)`;
      await tx.$executeRaw`INSERT INTO "PurchaseDocumentLine"
        SELECT d.id||p.id,d.id,p.id,1,'UNIT',NULL,CASE WHEN d.id='a' AND p.id='4' THEN 1.1 ELSE 0.9 END
        FROM "Product" p CROSS JOIN "PurchaseDocument" d`;
      await tx.$executeRaw`INSERT INTO "StockMovement" VALUES
        ('m','s','1','PURCHASE_ORDER','a','PURCHASE_PACK_CORRECTION',0.8,now()),
        ('n','s','2','PURCHASE_ORDER','a','PURCHASE_PACK_CORRECTION',1.1,now())`;
      await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" VALUES
        ('x','s','c','PURCHASE_HISTORICAL_COST_CORRECTED','{"purchaseDocumentId":"a","corrections":[{"productId":"1","unitCost":1.1}]}',now())`;
      await tx.$executeRaw`INSERT INTO "PurchaseOrder" VALUES ('a','c','s')`;
      await tx.$executeRaw`INSERT INTO "PurchaseOrderLine" VALUES ('a','3',1,5.9,0.7,'PACKAGE',6)`;

      const all = await readNegativeMarginWarnings(tx, input);
      assert.deepEqual(all.items.map(r => r.productId), ['1','2','3','4']);
      assert.deepEqual(Object.keys(all.items[0]).sort(), ['name','productId','sku']);
      const page = await readNegativeMarginWarnings(tx, {...input, page: 2, pageSize: 2});
      assert.equal(page.total, 4);
      assert.deepEqual(page.items, all.items.slice(2));
      for (const search of ['sku3',' ITEM 3 ']) {
        const filtered = await readNegativeMarginWarnings(tx, {...input, search});
        assert.deepEqual(filtered.items, [all.items[2]]);
      }
      const plan = await tx.$queryRaw(Prisma.sql`EXPLAIN (FORMAT JSON) ${await warningQuery()}`);
      assert.equal(JSON.stringify(plan).match(/"CTE Name":"margin_cost_audits"/g)?.length, 1);
    }, {timeout: 15000});
  } finally { await db.$disconnect(); }
});
