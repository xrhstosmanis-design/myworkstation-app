import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {findEnteredPurchases} from '../src/lib/mydata-entered-purchases.js';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('no undrafted documents means no query',async()=>{
  assert.equal((await findEnteredPurchases({$queryRaw(){throw new Error('unexpected')}},{companyId:'c',storeId:'s',inboxIds:[]})).size,0);
});

test('a purchase entered at the POS is found by number or amount; a different one is not',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client');
  const schema='entered_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await run('CREATE TABLE "Supplier" ("id" text PRIMARY KEY,"taxId" text)');
    await run('CREATE TABLE "PurchaseDocument" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"documentType" text,"documentDate" timestamp,"totalGross" numeric(14,2))');
    await run('CREATE TABLE "PurchaseOrder" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"supplierId" text,"status" text,"invoiceNumber" text,"sourceDocumentId" text,"createdAt" timestamp)');
    await run('CREATE TABLE "PurchaseOrderLine" ("orderId" text,"grossAmount" numeric(14,4))');
    await run('CREATE TABLE "MyDataInboundDocument" ("inboxId" text PRIMARY KEY,"companyId" text,"storeId" text,"issuerVat" text,"documentNumber" text,"invoiceType" text,"issueDate" timestamp,"totalGross" numeric(14,4),"rawPayload" jsonb NOT NULL DEFAULT \'{}\'::jsonb,"mark" text,"series" text)');
    await run(`INSERT INTO "Supplier" VALUES('v1','EL 111111111'),('v2','222222222')`);
    await run(`INSERT INTO "MyDataInboundDocument" VALUES
      ('number','c','s','111111111','727','1.1','2026-12-10',21.46),
      ('amount','c','s','222222222','35842','1.1','2026-12-10',40.34),
      ('credit','c','s','111111111','900','5.2','2026-12-10',55),
      ('cancelled','c','s','111111111','1242','5.2','2026-11-17',134.06),
      ('missing','c','s','111111111','14714','1.1','2026-12-10',1028.93),
      ('twin','c','s','222222222','35900','1.1','2026-12-11',88.10),
      ('twin-drafted','c','s','222222222','35901','1.1','2026-12-11',88.10),
      ('other-store','c','s2','111111111','727','1.1','2026-12-10',21.46)`);
    await run(`UPDATE "MyDataInboundDocument" SET "rawPayload"='{"mydataDraftOrderId":"p5"}' WHERE "inboxId"='twin-drafted'`);
    // Same final digits: another series with its own MARK is another invoice; the same full number is a correction to review.
    await run(`INSERT INTO "MyDataInboundDocument"("inboxId","companyId","storeId","issuerVat","series","documentNumber","invoiceType","issueDate","totalGross","mark","rawPayload") VALUES
      ('series','c','s','111111111','144140993','20269','2.1','2026-09-30',487.95,'1','{}'),('series-drafted','c','s','111111111','143254530','20269','2.1','2026-09-30',20.09,'2','{"mydataDraftOrderId":"p6"}'),
      ('fixed','c','s','111111111','ΤΔΑ','6144','1.1','2026-10-12',160.03,'4','{}'),('fixed-drafted','c','s','111111111','ΤΔΑ','6144','1.1','2026-10-12',194.67,'3','{"mydataDraftOrderId":"p7"}')`);
    await run(`INSERT INTO "PurchaseDocument" VALUES('d900','c','s','INVOICE','2026-12-10',55),('d1242','c','s','CREDIT_NOTE','2026-11-17',134.06)`);
    await run(`INSERT INTO "PurchaseOrder" VALUES
      ('p1','c','s','v1','INVOICED','Χ1 727',NULL,'2026-12-11'),
      ('p2','c','s','v2','INVOICED','35802',NULL,'2026-12-12'),
      ('p3','c','s','v1','NEW','900','d900','2026-12-10'),
      ('p5','c','s','v2','NEW','35901',NULL,'2026-12-11'),
      ('p6','c','s','v1','ARCHIVED','143254530 20269',NULL,'2026-10-01'),
      ('p7','c','s','v1','NEW','ΤΔΑ 6144',NULL,'2026-10-12'),
      ('p4','c','s','v1','CANCELLED','1242','d1242','2026-11-25')`);
    await run(`INSERT INTO "PurchaseOrderLine" VALUES('p1',20),('p1',1.46),('p2',40.34),('p5',88.10)`);
    const found=await findEnteredPurchases(db,{companyId:'c',storeId:'s',inboxIds:['number','amount','credit','cancelled','missing','twin','other-store','series','fixed']});
    assert.deepEqual([...found.keys()].sort(),['amount','fixed','number'],'a credit note never matches an invoice; a cancelled purchase can be entered again; the draft of another myDATA document with the same amount is a different purchase');
    assert.deepEqual(found.get('number'),{orderId:'p1',status:'INVOICED',invoiceNumber:'Χ1 727',gross:21.46});
    assert.equal(found.get('amount').orderId,'p2');
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
