import test from 'node:test';
import assert from 'node:assert/strict';
import {invoiceDbFixture,isolatedInvoiceDb} from './helpers/invoice-common-draft-fixture.js';
import {setupPaymentMethodCorrection} from './helpers/payment-method-correction-scenario.js';
import {assertAdvanceNotDuplicate,cancelDuplicatePayment,duplicatePaymentCandidates} from '../src/lib/duplicate-payment-cancel.js';

const owner={id:'owner',role:'OWNER',companyId:'c',fullName:'Ιδιοκτήτης'};
const scope=(transactionId,user=owner)=>({companyId:'c',storeId:'s',transactionId,user});

async function setup(db){
 await setupPaymentMethodCorrection(db);
 for(const sql of [
  ...['reversedBy','reversedByName','reversalReason','attachmentData'].map(c=>`ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "${c}" text`),
  'ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "reversedAt" timestamptz',
  ...['reviewedBy','reviewNote'].map(c=>`ALTER TABLE "SupplierPaymentSettlement" ADD COLUMN IF NOT EXISTS "${c}" text`),
  'ALTER TABLE "SupplierPaymentSettlement" ADD COLUMN IF NOT EXISTS "reviewedAt" timestamptz',
  'CREATE TABLE IF NOT EXISTS "SupplierPaymentAllocation"("id" text,"companyId" text,"settlementId" text,"purchaseDocumentId" text,"amount" numeric)'
 ])await db.$executeRawUnsafe(sql);
 // Shape of the 02/12/2026 Διαδόχου case, relative to now so it stays in the window.
 await db.$executeRawUnsafe(`INSERT INTO "CashShiftSession"("id","companyId","storeId","status","terminalPos","openedAt","openedByName","closedAt","expenses","expectedOperational","actualOperational","variance") VALUES
  ('morning','c','s','CLOSED','POS','${iso(-10)}','Λεωνίδας','${iso(-2)}',609.44,285.15,332,46.85),
  ('live','c','s','OPEN','POS','${iso(-1)}','Τώρα',NULL,NULL,NULL,NULL,NULL)`);
 const pay=(id,amount,hours,invoice,session,supplier='alfa')=>db.$executeRawUnsafe(`INSERT INTO "StoreTransaction"("id","companyId","storeId","supplierId","type","amount","occurredAt","invoiceDocumentNumber","sessionId","subtractFromShift","paymentMethod","supplierName","actorId","actorName")
  VALUES('${id}','c','s','${supplier}','SUPPLIER_PAYMENT',${amount},'${iso(hours)}',${invoice?`'${invoice}'`:'NULL'},'${session}',true,'CASH_SHIFT','ΑΛΦΑ','op','Λεωνίδας')`);
 await pay('original',44.18,-11,'7301ΛΝ 69640','night');
 await pay('second',44.18,-9,null,'morning');
 await pay('other-amount',44.19,-9,null,'morning');
 await pay('other-supplier',44.18,-9,null,'morning','beta');
 await pay('linked',44.18,-8,null,'morning');
 await pay('open-shift',44.18,-0.5,null,'live');
 for(const id of ['second','other-amount','other-supplier','linked','open-shift'])await db.$executeRawUnsafe(`INSERT INTO "SupplierPaymentSettlement"("id","companyId","storeId","transactionId","status") VALUES('ss-${id}','c','s','${id}','CONFIRMED')`);
 await db.$executeRawUnsafe(`INSERT INTO "SupplierPaymentAllocation" VALUES('al','c','ss-linked','inv',44.18)`);
}
const iso=hours=>new Date(Date.now()+hours*3600000).toISOString();

test('a payment recorded twice is voided in the closed shift, once, without touching the counted cash',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await invoiceDbFixture();
 try{
  const db=f.db;await setup(db);
  const {items}=await duplicatePaymentCandidates(db,scope());
  assert.deepEqual(items.map(i=>i.transactionId),['second'],'only the unlinked advance equal to an invoiced payment of the same supplier, in a closed shift');
  assert.equal(items[0].original.invoiceNumber,'7301ΛΝ 69640');assert.equal(items[0].shift.varianceAfter,2.67);assert.equal(items[0].warning,null);
  const input={originalTransactionId:'original',expectedAmount:44.18,expectedVariance:46.85,reason:'Ίδιο τιμολόγιο, μία πληρωμή',idempotencyKey:'dup-key-0001'};
  for(const user of [{...owner,role:'MANAGER'},{...owner,staffAccess:true,closedShiftCorrection:true},{...owner,tokenType:'STORE_OPERATOR'}])
   await assert.rejects(cancelDuplicatePayment(db,scope('second',user),input),e=>e.status===403);
  await assert.rejects(cancelDuplicatePayment(db,scope('second'),{...input,expectedVariance:0}),e=>e.status===409);
  await assert.rejects(cancelDuplicatePayment(db,scope('original'),{...input,originalTransactionId:'second'}),e=>e.status===409,'the payment with the invoice is never voided');
  for(const id of ['linked','open-shift','other-amount','other-supplier'])await assert.rejects(cancelDuplicatePayment(db,scope(id),input),e=>e.status===409);
  await assert.rejects(cancelDuplicatePayment(db,{...scope('second'),storeId:'x'},input),e=>e.status===404);

  const done=await cancelDuplicatePayment(db,scope('second'),input);
  assert.deepEqual(done.closedShift.after,{expenses:565.26,expectedOperational:329.33,actualOperational:332,variance:2.67});
  const again=await cancelDuplicatePayment(db,scope('second'),input);
  assert.equal(again.duplicate,true);assert.equal(again.correctionId,done.correctionId);
  await assert.rejects(cancelDuplicatePayment(db,scope('second'),{...input,idempotencyKey:'dup-key-0002'}),e=>e.status===409);
  const [shift]=await db.$queryRaw`SELECT * FROM "CashShiftSession" WHERE "id"='morning'`;
  assert.deepEqual([shift.expenses,shift.expectedOperational,shift.actualOperational,shift.variance].map(Number),[565.26,329.33,332,2.67]);assert.equal(shift.status,'CLOSED');
  const rows=await db.$queryRaw`SELECT "id" FROM "StoreTransaction" WHERE "reversedAt" IS NOT NULL`;assert.deepEqual(rows.map(r=>r.id),['second']);
  const [st]=await db.$queryRaw`SELECT "status" FROM "SupplierPaymentSettlement" WHERE "id"='ss-second'`;assert.equal(st.status,'CANCELLED');
  assert.equal((await duplicatePaymentCandidates(db,scope())).items.length,0);
 }finally{await f.close()}
});

test('a new advance equal to a payment just made with its invoice needs an explicit confirmation',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await invoiceDbFixture();
 try{
  const db=f.db;await setup(db);
  const base={companyId:'c',storeId:'s',supplierId:'alfa',amount:44.18,paidAt:new Date()};
  await assert.rejects(assertAdvanceNotDuplicate(db,base),e=>e.status===409&&e.message.startsWith('Πιθανή διπλή πληρωμή: το 7301ΛΝ 69640'));
  await assertAdvanceNotDuplicate(db,{...base,amount:44.2});
  await assertAdvanceNotDuplicate(db,{...base,supplierId:'beta'});
  await assertAdvanceNotDuplicate(db,{...base,paidAt:new Date(Date.now()+5*86400000)});
 }finally{await f.close()}
});
