import test from 'node:test';
import assert from 'node:assert/strict';
import {invoiceDbFixture,isolatedInvoiceDb} from './helpers/invoice-common-draft-fixture.js';
import {closedShiftCreditCandidates,applyCreditToClosedShift,closedShiftCreditSchema} from '../src/lib/supplier-credit-closed-shift.js';

// Shape of the 24/12/2026 Ριζαρείου case: invoice 235,74 − empties 3,20 = 232,54
// recorded, credit 12,5364 not applied, salesman took 220,00, shift closed.
const owner={id:'owner',role:'OWNER',companyId:'c',fullName:'Ιδιοκτήτης'};
const scope=(user=owner,storeId='s')=>({companyId:'c',storeId,user,terminalPos:null});
async function fixture({empties=3.20,paid=232.54}={}){
 const f=await invoiceDbFixture();await f.seed({pos:true,mydata:false,payment:true,posLines:1});
 for(const sql of [
  'CREATE TABLE "CashShiftSession"("id" text PRIMARY KEY,"companyId" text,"storeId" text,"status" text,"terminalPos" text,"openedAt" timestamptz,"closedAt" timestamptz,"openedByName" text,"expenses" numeric,"expectedOperational" numeric,"actualOperational" numeric,"variance" numeric,"updatedAt" timestamptz)',
  'CREATE TABLE "StoreOperatorAudit"("id" text PRIMARY KEY,"companyId" text,"storeId" text,"operatorId" text,"actorId" text,"eventType" text,"details" jsonb,"createdAt" timestamptz DEFAULT NOW())',
  'CREATE TABLE "SupplierPaymentSettlement"("id" text PRIMARY KEY,"companyId" text,"storeId" text,"transactionId" text,"supplierId" text,"status" text)',
  'CREATE TABLE "SupplierPaymentAllocation"("id" text PRIMARY KEY,"companyId" text,"settlementId" text,"purchaseDocumentId" text,"amount" numeric)',
  'CREATE TABLE "SupplierTurnoverCreditAllocation"("creditDocumentId" text PRIMARY KEY,"purchaseDocumentId" text,"companyId" text,"amount" numeric)',
  'ALTER TABLE "StoreTransaction" ADD COLUMN "sessionId" text,ADD COLUMN "subtractFromShift" boolean,ADD COLUMN "paymentMethod" text,ADD COLUMN "actorId" text,ADD COLUMN "actorName" text,ADD COLUMN "supplierName" text,ADD COLUMN "attachmentMimeType" text,ADD COLUMN "returnablePackagingOffset" numeric(12,2)',
  'CREATE UNIQUE INDEX closed_credit_key ON "StoreTransaction"("companyId","invoicePaymentKey") WHERE "reversedAt" IS NULL AND "invoicePaymentKey" IS NOT NULL',
  `INSERT INTO "CashShiftSession" VALUES('nikos','c','s','CLOSED','POS-01',NOW()-INTERVAL '9 hours',NOW()-INTERVAL '1 hour','Νίκος',1870.27,6540.33,6563.60,23.27,NOW()),('open','c','s','OPEN','POS-01',NOW()-INTERVAL '1 hour',NULL,'Άλλος',NULL,NULL,NULL,NULL,NOW())`,
  `UPDATE "PurchaseDocument" SET "totalGross"=235.74 WHERE "id"='d-pos'`
 ])await f.db.$executeRawUnsafe(sql);
 await f.db.$executeRaw`UPDATE "StoreTransaction" SET "amount"=${paid},"returnablePackagingOffset"=${empties},"sessionId"='nikos',"subtractFromShift"=true,"paymentMethod"='CASH_SHIFT',"actorId"='op',"actorName"='Νίκος',"occurredAt"=NOW()-INTERVAL '3 hours' WHERE "id"='payment'`;
 await f.db.$executeRawUnsafe(`INSERT INTO "PurchaseDocument"("id","companyId","storeId","supplierId","documentType","documentNumber","documentDate","totalGross","status","sourceType") VALUES('credit','c','s','sup','CREDIT_NOTE','ΔΠ1- 44199',NOW()-INTERVAL '8 hours',12.5364,'APPROVED','POS_OCR_DRAFT')`);
 await f.db.$executeRawUnsafe(`INSERT INTO "AiReaderJob"("id","companyId","storeId","purchaseDocumentId","attachmentId","status") VALUES('job-credit','c','s','credit','pdf','AWAITING_APPROVAL')`);
 return f;
}
const input=(x,extra={})=>JSON.parse(JSON.stringify({supplierId:x.supplierId,creditDocumentId:x.creditDocumentId,invoicePaymentId:x.invoicePaymentId,sessionId:x.shift.sessionId,expectedCreditAmount:x.creditAmount,expectedCreditUpdatedAt:x.creditUpdatedAt,expectedCreditVersion:x.creditVersion,expectedPaymentAmount:x.paymentAmount,expectedAppliedAmount:x.appliedAmount,expectedVariance:x.shift.varianceBefore,reason:'Ο πωλητής πήρε 220,00',idempotencyKey:'closed-key-0001',...extra}));
async function state(f){
 const r={};for(const t of ['StoreTransaction','PurchaseDocument','StoreOperatorAudit','CashShiftSession','StockMovement','StoreProduct'])r[t]=await f.db.$queryRawUnsafe(`SELECT row_to_json(t) AS row FROM "${t}" t ORDER BY row_to_json(t)::text`);return r;
}
test('closed shift credit input is strict',()=>{
 assert.equal(closedShiftCreditSchema.safeParse({}).success,false);
});
test('a credit left out of a closed shift is offset once on its original payment and the close difference is recomputed',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture();try{
  const {items}=await closedShiftCreditCandidates(f.db,scope());assert.equal(items.length,1);const x=items[0];
  assert.equal(x.creditAmount,12.54);assert.equal(x.netCash,220);assert.equal(x.shift.varianceBefore,23.27);assert.equal(x.shift.varianceAfter,10.73);assert.equal(x.warning,null);
  const before=await state(f);
  const results=await Promise.all([0,1,2].map(()=>applyCreditToClosedShift(f.db,scope(),input(x))));
  assert.equal(results.filter(r=>!r.duplicate).length,1);assert.ok(results.every(r=>r.netCashAmount===220&&r.closedShift.after.variance===10.73));
  const [s]=await f.db.$queryRaw`SELECT * FROM "CashShiftSession" WHERE "id"='nikos'`;
  assert.deepEqual([s.expenses,s.expectedOperational,s.actualOperational,s.variance].map(Number),[1857.73,6552.87,6563.6,10.73]);assert.equal(s.status,'CLOSED');
  const after=await state(f),row=(st,t,id)=>st[t].find(r=>r.row.id===id)?.row;
  assert.deepEqual(row(after,'StoreTransaction','payment'),row(before,'StoreTransaction','payment'),'the original payment is untouched');
  assert.deepEqual(row(after,'CashShiftSession','open'),row(before,'CashShiftSession','open'),'the running shift is untouched');
  assert.equal(after.StoreTransaction.length,2);const added=after.StoreTransaction.find(r=>r.row.id!=='payment').row;
  assert.equal(added.amount,-12.54);assert.equal(added.sessionId,'nikos');assert.equal(added.occurredAt,row(before,'StoreTransaction','payment').occurredAt);
  assert.equal(row(after,'PurchaseDocument','credit').paymentTransactionId,added.id);assert.equal(row(after,'PurchaseDocument','credit').status,'APPROVED');
  for(const t of ['StockMovement','StoreProduct'])assert.deepEqual(after[t],before[t]);
  assert.equal(after.StoreOperatorAudit.length,1);assert.equal(after.StoreOperatorAudit[0].row.details.closedShift.before.variance,23.27);
  assert.equal((await closedShiftCreditCandidates(f.db,scope())).items.length,0);
  await assert.rejects(applyCreditToClosedShift(f.db,scope(),input(x,{idempotencyKey:'closed-key-0002'})),e=>e.status===409);
  assert.deepEqual(await state(f),after);
 }finally{await f.close()}
});
test('closed shift credit refuses wrong users, open shifts, changed figures and foreign stores without any write',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture();try{
  const x=(await closedShiftCreditCandidates(f.db,scope())).items[0],before=await state(f);
  for(const user of [{...owner,role:'MANAGER'},{...owner,role:'EMPLOYEE',tokenType:'STORE_OPERATOR',storeId:'s',permissions:['SUPPLIER_PAYMENT','SAME_SHIFT_PAYMENTS']},{...owner,staffAccess:true,closedShiftCorrection:true,paymentCorrectionCapability:'payments.correct-method'}]){
   await assert.rejects(closedShiftCreditCandidates(f.db,scope(user)),e=>e.status===403);
   await assert.rejects(applyCreditToClosedShift(f.db,scope(user),input(x)),e=>e.status===403);
  }
  await assert.rejects(applyCreditToClosedShift(f.db,scope({...owner,companyId:'other'}),input(x)),e=>e.status===403);
  for(const change of [{sessionId:'open'},{sessionId:'missing'},{expectedVariance:10.73},{expectedCreditAmount:12},{expectedPaymentAmount:220},{expectedCreditVersion:'a'.repeat(32)}])
   await assert.rejects(applyCreditToClosedShift(f.db,scope(),input(x,change)),e=>e.status===409);
  await assert.rejects(applyCreditToClosedShift(f.db,scope(owner,'control'),input(x)),e=>e.status===409);
  assert.deepEqual(await state(f),before);
  await f.db.$executeRawUnsafe(`UPDATE "PurchaseDocument" SET "documentDate"=NOW()-INTERVAL '60 days' WHERE "id"='credit'`);
  assert.equal((await closedShiftCreditCandidates(f.db,scope())).items.length,0,'a credit far from the payment is not offered');
  await f.db.$executeRawUnsafe(`UPDATE "PurchaseDocument" SET "documentDate"=NOW()+INTERVAL '1 day' WHERE "id"='credit'`);
  assert.equal((await closedShiftCreditCandidates(f.db,scope())).items.length,0,'a payment before the credit was issued is not offered');
 }finally{await f.close()}
});
test('a credit already typed as empties is never deducted a second time',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture({empties:12.54,paid:223.20});try{
  assert.equal((await closedShiftCreditCandidates(f.db,scope())).items.length,0);
  const [d]=await f.db.$queryRaw`SELECT "updatedAt",md5(row_to_json(p)::text) AS v FROM "PurchaseDocument" p WHERE "id"='credit'`,before=await state(f);
  await assert.rejects(applyCreditToClosedShift(f.db,scope(),{supplierId:'sup',creditDocumentId:'credit',invoicePaymentId:'payment',sessionId:'nikos',expectedCreditAmount:12.54,expectedCreditUpdatedAt:d.updatedAt.toISOString(),expectedCreditVersion:d.v,expectedPaymentAmount:223.20,expectedAppliedAmount:0,expectedVariance:23.27,reason:'Δοκιμή διπλής αφαίρεσης',idempotencyKey:'closed-key-0003'}),e=>e.status===409&&e.message.includes('κενά'));
  assert.deepEqual(await state(f),before);
 }finally{await f.close()}
});
test('a shift without a matching surplus is offered with a shortage warning',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture();try{
  await f.db.$executeRawUnsafe(`UPDATE "CashShiftSession" SET "actualOperational"=6540.33,"variance"=0 WHERE "id"='nikos'`);
  const x=(await closedShiftCreditCandidates(f.db,scope())).items[0];assert.equal(x.shift.varianceAfter,-12.54);assert.match(x.warning,/έλλειμμα/);
 }finally{await f.close()}
});
