import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {allocateSupplierAdvance} from '../src/lib/supplier-advance.js';

const source=fs.readFileSync(new URL('../src/routes/store-transactions.js',import.meta.url),'utf8');
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('the advance route offers the invoices of the open list through the same myDATA check',()=>{
 const helper=source.slice(source.indexOf('async function openMyDataInvoicesForAdvance'),source.indexOf('router.post("/stores/:storeId/supplier-settlements"'));
 assert.match(helper,/AND \$\{unsettledMyDataInvoice\(\)\}/);assert.match(helper,/d\."companyId"=\$\{companyId\} AND d\."storeId"=\$\{storeId\}/);assert.match(helper,/FOR UPDATE OF d/);
 assert.match(helper,/openMyDataInvoices:\(tx,ids\)=>openMyDataInvoicesForAdvance/);
});

test('an advance settles an unpaid myDATA-only invoice once, inside its balance and supplier',{skip:!isolated(),timeout:60000},async()=>{
 const {PrismaClient,Prisma}=await import('@prisma/client');
 const openMyDataInvoices=new Function('Prisma',source.slice(source.indexOf('const openInvoiceEligible='),source.indexOf('// The operator sees only the still allocatable balance'))
  +source.slice(source.indexOf('async function openMyDataInvoicesForAdvance'),source.indexOf('router.post("/stores/:storeId/supplier-advances/'))+';return openMyDataInvoicesForAdvance')(Prisma);
 const schema='advance_mydata_'+crypto.randomBytes(6).toString('hex'),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
 const admin=new PrismaClient();await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
 const db=new PrismaClient({datasourceUrl:url.toString()});
 try{
  for(const sql of [
   'CREATE TABLE "PurchaseDocument" ("id" text primary key,"companyId" text,"storeId" text,"supplierId" text,"status" text,"documentType" text,"settlementMode" text,"paymentTransactionId" text,"documentNumber" text,"totalGross" numeric(14,4))',
   'CREATE TABLE "PurchaseOrder" ("id" text,"companyId" text,"storeId" text,"sourceDocumentId" text,"status" text)',
   'CREATE TABLE "PurchaseOrderPosting" ("orderId" text,"companyId" text,"purchaseDocumentId" text)',
   'CREATE TABLE "MyDataInboundDocument" ("id" text,"companyId" text,"storeId" text,"rawPayload" jsonb)',
   'CREATE TABLE "StoreTransaction" ("id" text primary key,"companyId" text,"storeId" text,"supplierId" text,"type" text,"amount" numeric(14,2),"reversedAt" timestamptz,"invoiceDocumentNumber" text)',
   'CREATE TABLE "SupplierPaymentSettlement" ("id" text primary key,"companyId" text,"storeId" text,"transactionId" text,"supplierId" text,"status" text)',
   'CREATE TABLE "SupplierPaymentAllocation" ("id" text primary key,"companyId" text,"settlementId" text,"purchaseDocumentId" text,"amount" numeric(14,2),UNIQUE("settlementId","purchaseDocumentId"))',
   'CREATE TABLE "SupplierTurnoverCreditAllocation" ("creditDocumentId" text,"purchaseDocumentId" text,"companyId" text,"amount" numeric)',
   'CREATE TABLE "SupplierAdjustmentSettlement" ("adjustmentId" text,"purchaseDocumentId" text,"companyId" text,"amount" numeric)',
   'CREATE TABLE "StoreOperatorAudit" ("id" text primary key,"companyId" text,"storeId" text,"operatorId" text,"actorId" text,"eventType" text,"details" jsonb)',
   `INSERT INTO "PurchaseDocument" VALUES ('src','c','st','s','DRAFT','INVOICE',NULL,NULL,'Γ 1432',30.02),('posted','c','st','s','APPROVED','INVOICE',NULL,NULL,'Γ 1432',30.02),
     ('manual','c','st','s','APPROVED','INVOICE',NULL,NULL,'9',50),('credit','c','st','s','DRAFT','INVOICE','CREDIT',NULL,'8',5)`,
   `INSERT INTO "PurchaseOrder" VALUES ('o','c','st','src','INVOICED')`,`INSERT INTO "PurchaseOrderPosting" VALUES ('o','c','posted')`,
   `INSERT INTO "MyDataInboundDocument" VALUES ('m','c','st','{"mydataDraftDocumentId":"src"}')`,
   `INSERT INTO "StoreTransaction" VALUES ('t','c','st','s','SUPPLIER_PAYMENT',30,NULL,NULL)`,
   `INSERT INTO "SupplierPaymentSettlement" VALUES ('ss','c','st','t','s','CONFIRMED')`,
   `INSERT INTO "StoreOperatorAudit" VALUES ('a','c','st',NULL,'u','SUPPLIER_SETTLEMENT_CONFIRMED','{"transactionId":"t","advanceAcknowledged":true}')`
  ])await db.$executeRawUnsafe(sql);
  const user={id:'u',companyId:'c',role:'OWNER'},scope={companyId:'c',storeId:'st',settlementId:'ss',user,openMyDataInvoices:(tx,ids)=>openMyDataInvoices(tx,{companyId:'c',storeId:'st',ids})};
  const body=(id,amount)=>({expectedAvailable:30,allocations:[{purchaseDocumentId:id,amount}],idempotencyKey:crypto.randomUUID()}),refused=e=>e.status===409;
  // Not a myDATA purchase, the source draft itself, and more than the invoice stay refused.
  for(const id of ['manual','src'])await assert.rejects(allocateSupplierAdvance(db,scope,body(id,10)),refused,id);
  await assert.rejects(allocateSupplierAdvance(db,{...scope,openMyDataInvoices:undefined},body('posted',30)),refused);
  await db.$executeRawUnsafe(`UPDATE "PurchaseDocument" SET "supplierId"='x' WHERE "id"='posted'`);await assert.rejects(allocateSupplierAdvance(db,scope,body('posted',30)),refused);await db.$executeRawUnsafe(`UPDATE "PurchaseDocument" SET "supplierId"='s' WHERE "id"='posted'`);
  await db.$executeRawUnsafe(`UPDATE "PurchaseOrder" SET "status"='CANCELLED'`);await assert.rejects(allocateSupplierAdvance(db,scope,body('posted',30)),refused);await db.$executeRawUnsafe(`UPDATE "PurchaseOrder" SET "status"='INVOICED'`);
  const both={expectedAvailable:30,allocations:[{purchaseDocumentId:'posted',amount:25},{purchaseDocumentId:'credit',amount:5}],idempotencyKey:crypto.randomUUID()};
  assert.deepEqual(await allocateSupplierAdvance(db,scope,both),{ok:true,settlementId:'ss',allocatedAmount:30,advanceAmount:0,cashDelta:0});
  assert.equal((await allocateSupplierAdvance(db,scope,both)).duplicate,true);
  await assert.rejects(allocateSupplierAdvance(db,scope,body('posted',5)),refused);
  const rows=await db.$queryRaw`SELECT "purchaseDocumentId" AS id,"amount" FROM "SupplierPaymentAllocation" ORDER BY 1`;
  assert.deepEqual(rows.map(r=>[r.id,Number(r.amount)]),[['credit',5],['posted',25]]);
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);await admin.$disconnect();}
});
