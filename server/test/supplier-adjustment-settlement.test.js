import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {settleInvoicesWithAdjustment,listAdjustmentSettlements,unlinkAdjustmentInvoice,adjustmentSettledCents,supplierAdjustmentSettlementTable,supplierAdjustmentSettlementIndex} from '../src/lib/supplier-adjustment-settlement.js';

const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8');
const local=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('the payment ledger creates exactly the same settlement table and index',()=>{
 const flat=value=>value.replace(/\s+/g,' ').trim();
 const statements=[...read('../src/routes/store-transactions.js').matchAll(/`(CREATE (?:TABLE|INDEX) IF NOT EXISTS "SupplierAdjustmentSettlement[^`]+)`/g)].map(match=>flat(match[1]));
 assert.deepEqual(statements,[flat(supplierAdjustmentSettlementTable),flat(supplierAdjustmentSettlementIndex)]);
});

test('open invoices, payment, credit and myDATA checks all respect a settled invoice',()=>{
 const source=read('../src/routes/store-transactions.js');
 assert.match(source,/payment\."amount"\+credit\."amount"\+adjusted\."amount"/);
 assert.match(source,/-Number\(row\.adjustmentAmount\|\|0\)\)\.toFixed\(2\)/);
 assert.match(source,/-Number\(credited\[0\]\.amount\)-Number\(adjusted\[0\]\?\.amount\|\|0\)/);
 assert.match(source,/NOT EXISTS\(SELECT 1 FROM "SupplierAdjustmentSettlement" a WHERE a\."purchaseDocumentId"=src\."id"\)/);
});

test('an adjustment closes whole invoices once, inside its amount and supplier',{skip:!local(),timeout:60000},async()=>{
 const {PrismaClient}=await import('@prisma/client');
 const {listManualAllocationDocuments}=await import('../src/services/manual-payment-allocation.js');
 const schema='adjust_settle_'+crypto.randomBytes(6).toString('hex'),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
 const admin=new PrismaClient();await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
 const db=new PrismaClient({datasourceUrl:url.toString()});
 const scope={companyId:'c',supplierId:'s'},settle=(adjustmentId,documentIds,extra={})=>db.$transaction(tx=>settleInvoicesWithAdjustment(tx,{...scope,adjustmentId,documentIds,actorId:'u',...extra}));
 try{
  for(const sql of [
   'CREATE TABLE "PurchaseDocument" ("id" text primary key,"companyId" text,"storeId" text,"supplierId" text,"status" text,"documentType" text,"settlementMode" text,"paymentTransactionId" text,"documentNumber" text,"totalGross" numeric(14,4),"documentDate" timestamp DEFAULT NOW())',
   'CREATE TABLE "SupplierBalanceAdjustment" ("id" text primary key,"companyId" text,"supplierId" text,"amount" numeric(14,4),"note" text,"occurredAt" timestamptz DEFAULT NOW())',
   'CREATE TABLE "StoreTransaction" ("id" text primary key,"companyId" text,"reversedAt" timestamptz)',
   'CREATE TABLE "SupplierPaymentSettlement" ("id" text primary key,"companyId" text,"transactionId" text,"status" text)',
   'CREATE TABLE "SupplierPaymentAllocation" ("id" text primary key,"companyId" text,"settlementId" text,"purchaseDocumentId" text,"amount" numeric(14,2))',
   'CREATE TABLE "PurchaseOrderPosting" ("orderId" text,"companyId" text,"purchaseDocumentId" text)',
   'CREATE TABLE "InvoiceStockPosting" ("orderId" text,"companyId" text,"storeId" text,"sourceDocumentId" text,"postedDocumentId" text)',
   'CREATE TABLE "PurchaseOrder" ("id" text,"companyId" text,"storeId" text,"sourceDocumentId" text,"status" text)',
   `INSERT INTO "PurchaseDocument" ("id","companyId","storeId","supplierId","status","documentType","settlementMode","paymentTransactionId","documentNumber","totalGross") VALUES
     ('a','c','st','s','DRAFT','INVOICE','CREDIT',NULL,'17616',106.4399),('b','c','st','s','DRAFT','INVOICE','CREDIT',NULL,'1432',30.02),
     ('a-posted','c','st','s','APPROVED','INVOICE',NULL,NULL,'17616',106.4399),
     ('paid','c','st','s','DRAFT','INVOICE','PAID','tx','9',10),('credit','c','st','s','APPROVED','CREDIT_NOTE','CREDIT',NULL,'384',39.86),
     ('other','c','st','x','DRAFT','INVOICE','CREDIT',NULL,'7',5),('foreign','z','st','s','DRAFT','INVOICE','CREDIT',NULL,'8',5)`,
   `INSERT INTO "PurchaseOrder" VALUES ('o','c','st','a','INVOICED')`,
   `INSERT INTO "PurchaseOrderPosting" VALUES ('o','c','a-posted')`,
   `INSERT INTO "InvoiceStockPosting" VALUES ('o','c','st','a','a-posted')`,
   `INSERT INTO "StoreTransaction" VALUES ('t','c',NULL)`,
   `INSERT INTO "SupplierPaymentSettlement" VALUES ('ps','c','t','CONFIRMED')`,
   `INSERT INTO "SupplierPaymentAllocation" VALUES ('pa','c','ps','b',10.01)`,
   `INSERT INTO "SupplierBalanceAdjustment" ("id","companyId","supplierId","amount","note") VALUES ('adj','c','s',-106.44,'old'),('small','c','s',-20,'partial'),('plus','c','s',50,'plus')`
  ])await db.$executeRawUnsafe(sql);
  // Before the table exists nothing is settled and no reader fails.
  assert.equal(await adjustmentSettledCents(db,'c','a'),0);
  assert.deepEqual((await listManualAllocationDocuments(db,'c','st','s')).map(d=>d.id),['a-posted']);
  await db.$executeRawUnsafe(supplierAdjustmentSettlementTable);await db.$executeRawUnsafe(supplierAdjustmentSettlementIndex);
  const status=code=>error=>error.status===code;
  for(const id of ['paid','credit','other','foreign','missing'])await assert.rejects(settle('adj',[id]),status(409),id);
  await assert.rejects(settle('adj',['a'],{supplierId:'x'}),status(409));
  await assert.rejects(settle('plus',['a']),status(400));
  await assert.rejects(settle('unknown',['a']),status(404));
  await assert.rejects(settle('adj',['a','b']),status(409));
  assert.equal((await db.$queryRawUnsafe('SELECT count(*)::int n FROM "SupplierAdjustmentSettlement"'))[0].n,0);
  assert.deepEqual(await settle('adj',['a']),{settled:[{id:'a',documentNumber:'17616',amount:106.44}],remaining:0});
  await assert.rejects(settle('adj',['a']),status(409));
  // The posted twin of a settled draft is not payable either.
  assert.deepEqual(await listManualAllocationDocuments(db,'c','st','s'),[]);
  // Only the unpaid part of a partly paid invoice is closed, one cent of rounding included.
  assert.deepEqual(await settle('small',['b']),{settled:[{id:'b',documentNumber:'1432',amount:20.01}],remaining:0});
  const rows=await listAdjustmentSettlements(db,scope);
  assert.deepEqual(rows.map(r=>[r.id,r.remaining,r.invoices.map(d=>d.id)]).sort(),[['adj',0,['a']],['small',0,['b']]]);
  await assert.rejects(unlinkAdjustmentInvoice(db,{...scope,companyId:'z',adjustmentId:'adj',documentId:'a'}),status(404));
  await unlinkAdjustmentInvoice(db,{...scope,adjustmentId:'adj',documentId:'a'});
  assert.equal(await adjustmentSettledCents(db,'c','a'),0);
  assert.equal(Number((await db.$queryRawUnsafe(`SELECT "amount" FROM "SupplierBalanceAdjustment" WHERE "id"='adj'`))[0].amount),-106.44);
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);await admin.$disconnect()}
});
