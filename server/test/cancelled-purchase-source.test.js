import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {assertPurchasesNotCancelled,cancelledPurchaseSource} from '../src/lib/cancelled-purchase-source.js';

const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8');
const local=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('the open list and every payment writer refuse a cancelled purchase',()=>{
 const ledger=read('../src/routes/store-transactions.js');
 assert.ok(ledger.includes('${openInvoiceEligible()} AND NOT ${cancelledPurchaseSource()}'));
 assert.ok(ledger.includes('await assertPurchasesNotCancelled(tx,req.user.companyId,documentIds);'));
 for(const path of ['../src/lib/supplier-advance.js','../src/lib/supplier-adjustment-settlement.js'])assert.match(read(path),/await assertPurchasesNotCancelled\(tx,/);
});

test('only a draft whose every purchase is cancelled stops being payable',{skip:!local(),timeout:60000},async()=>{
 const {PrismaClient}=await import('@prisma/client');
 const schema='cancelled_source_'+crypto.randomBytes(6).toString('hex'),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
 const admin=new PrismaClient();await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
 const db=new PrismaClient({datasourceUrl:url.toString()});
 try{
  await db.$executeRawUnsafe('CREATE TABLE "PurchaseDocument" ("id" text primary key,"companyId" text,"storeId" text,"documentNumber" text)');
  await db.$executeRawUnsafe(`INSERT INTO "PurchaseDocument" VALUES ('gone','c','st','2533'),('active','c','st','1'),('again','c','st','2'),('plain','c','st','3'),('foreign','c','st','4')`);
  await assertPurchasesNotCancelled(db,'c',['gone']); // no purchase orders yet on this database
  await db.$executeRawUnsafe('CREATE TABLE "PurchaseOrder" ("id" text,"companyId" text,"storeId" text,"sourceDocumentId" text,"status" text)');
  await db.$executeRawUnsafe(`INSERT INTO "PurchaseOrder" VALUES ('1','c','st','gone','CANCELLED'),('2','c','st','active','INVOICED'),('3','c','st','again','CANCELLED'),('4','c','st','again','INVOICED'),('5','z','st','foreign','CANCELLED')`);
  const open=await db.$queryRaw`SELECT d."id" FROM "PurchaseDocument" d WHERE NOT ${cancelledPurchaseSource()} ORDER BY d."id"`;
  assert.deepEqual(open.map(row=>row.id),['active','again','foreign','plain']);
  await assert.rejects(assertPurchasesNotCancelled(db,'c',['active','gone']),error=>error.status===409&&/2533/.test(error.message));
  await assertPurchasesNotCancelled(db,'c',['active','again','plain','foreign']);
  await assertPurchasesNotCancelled(db,'c',[]);
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);await admin.$disconnect();}
});
