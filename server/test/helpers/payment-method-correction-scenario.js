import assert from 'node:assert/strict';
import {paymentMethodCorrectionContext,correctPaymentMethod,paymentMethodCorrectionCandidates} from '../../src/lib/payment-method-correction.js';

// Shape of the 21/12/2026 Ριζαρείου case: 230 € + 2,41 € τελάρα paid in cash
// but recorded as BANK_TRANSFER, no shift, linked to the purchase document.
export async function setupPaymentMethodCorrection(db){
 for(const sql of [
  'ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "sessionId" text',
  'ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "subtractFromShift" boolean DEFAULT false',
  'ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "paymentMethod" text',
  'ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "returnablePackagingOffset" numeric',
  'ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "supplierName" text',
  'ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "actorId" text',
  'ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "actorName" text',
  'CREATE TABLE IF NOT EXISTS "CashShiftSession"("id" text PRIMARY KEY,"companyId" text,"storeId" text,"status" text,"terminalPos" text,"openedAt" timestamptz,"openedByName" text,"closedAt" timestamptz,"expenses" numeric,"expectedOperational" numeric,"actualOperational" numeric,"variance" numeric,"updatedAt" timestamptz)',
  'CREATE TABLE IF NOT EXISTS "StoreOperatorAudit"("id" text PRIMARY KEY,"companyId" text,"storeId" text,"operatorId" text,"actorId" text,"eventType" text,"details" jsonb,"createdAt" timestamptz DEFAULT NOW())',
  'CREATE TABLE IF NOT EXISTS "SupplierPaymentSettlement"("id" text,"companyId" text,"storeId" text,"transactionId" text,"status" text)',
  'CREATE TABLE IF NOT EXISTS "BankLedgerEntry"("id" text PRIMARY KEY,"companyId" text,"storeId" text,"sourceTransactionId" text,"status" text,"reviewedBy" text,"reviewedAt" timestamptz,"reviewNote" text)'
 ])await db.$executeRawUnsafe(sql);
 await db.$executeRawUnsafe(`INSERT INTO "CashShiftSession"("id","companyId","storeId","status","terminalPos","openedAt","openedByName","closedAt","expenses","expectedOperational","actualOperational","variance") VALUES
  ('shift','c','s','OPEN','MAIN','2026-12-21T05:00:00Z','Νίκος',NULL,NULL,NULL,NULL,NULL),
  ('closed','c','s','CLOSED','MAIN','2026-12-20T05:00:00Z','Άλλος','2026-12-20T13:00:00Z',0,100,100,0),
  ('late','c','s','OPEN','POS2','2026-12-21T14:00:00Z','Αργά',NULL,NULL,NULL,NULL,NULL),
  ('nikos','c','s','CLOSED','RIZAREIO-POS-01','2026-12-22T04:44:21Z','Νίκος','2026-12-22T13:13:16Z',120,5726.84,5497.30,-229.54)`);
 await db.$executeRawUnsafe(`INSERT INTO "StoreTransaction"("id","companyId","storeId","supplierId","type","amount","occurredAt","invoiceDocumentNumber","attachmentFilename","sessionId","subtractFromShift","paymentMethod","returnablePackagingOffset","supplierName","actorId","actorName")
  VALUES('pay','c','s','sup','SUPPLIER_PAYMENT',230,'2026-12-21T12:53:34Z','1Μ00ΤΔΑ- 113766','doc',NULL,false,'BANK_TRANSFER',2.41,'COSMOS DBS','op','Νίκος'),
        ('cash','c','s','sup','SUPPLIER_PAYMENT',10,'2026-12-21T12:00:00Z','X 1','doc2','shift',true,'CASH_SHIFT',NULL,'COSMOS DBS','op','Νίκος'),
        ('settled','c','s','sup','SUPPLIER_PAYMENT',50,'2026-12-21T12:00:00Z','X 2','doc3',NULL,false,'BANK_TRANSFER',NULL,'COSMOS DBS','op','Νίκος'),
        ('pay-closed','c','s','sup','SUPPLIER_PAYMENT',230,'2026-12-22T12:53:34Z','1Μ00ΤΔΑ- 113767','doc4',NULL,false,'BANK_TRANSFER',2.41,'COSMOS DBS','op','Νίκος')`);
 await db.$executeRawUnsafe(`INSERT INTO "SupplierPaymentSettlement" VALUES('st','c','s','settled','PENDING_REVIEW')`);
}

const owner={id:'owner',role:'OWNER',companyId:'c',fullName:'Ιδιοκτήτης'};
const scope=(transactionId,user=owner)=>({companyId:'c',storeId:'s',transactionId,user,terminalPos:null});
const input={paymentMethod:'CASH_SHIFT',sessionId:'shift',expectedPaymentMethod:'BANK_TRANSFER',reason:'Δόθηκαν μετρητά από το συρτάρι',idempotencyKey:'claude-key-0001'};

export async function runPaymentMethodCorrectionScenario(db){
 const context=await paymentMethodCorrectionContext(db,scope('pay'));
 assert.equal(context.correctable,true);
 assert.deepEqual(context.openShifts.map(s=>s.sessionId),['shift'],'only open shifts opened before the payment');
 await assert.rejects(paymentMethodCorrectionContext(db,scope('pay',{...owner,role:'EMPLOYEE',tokenType:'STORE_OPERATOR'})),e=>e.status===403);
 await assert.rejects(correctPaymentMethod(db,scope('pay'),{...input,sessionId:'closed'}),e=>e.status===409);
 await assert.rejects(correctPaymentMethod(db,scope('pay'),{...input,sessionId:'late'}),e=>e.status===409);
 await assert.rejects(correctPaymentMethod(db,scope('pay'),{...input,expectedPaymentMethod:'CORPORATE_CARD'}),e=>e.status===409);
 const done=await correctPaymentMethod(db,scope('pay'),input);
 assert.equal(done.ok,true);assert.equal(done.sessionId,'shift');assert.equal(done.cashDelta,-230);assert.equal(done.previousPaymentMethod,'BANK_TRANSFER');
 const [row]=await db.$queryRaw`SELECT "sessionId","subtractFromShift","paymentMethod","amount","returnablePackagingOffset","invoiceDocumentNumber","attachmentFilename" FROM "StoreTransaction" WHERE "id"='pay'`;
 assert.equal(row.sessionId,'shift');assert.equal(row.subtractFromShift,true);assert.equal(row.paymentMethod,'CASH_SHIFT');
 assert.equal(Number(row.amount),230);assert.equal(Number(row.returnablePackagingOffset),2.41);assert.equal(row.invoiceDocumentNumber,'1Μ00ΤΔΑ- 113766');assert.equal(row.attachmentFilename,'doc');
 const again=await correctPaymentMethod(db,scope('pay'),input);
 assert.equal(again.duplicate,true);assert.equal(again.correctionId,done.correctionId);
 await assert.rejects(correctPaymentMethod(db,scope('pay'),{...input,idempotencyKey:'claude-key-0002'}),e=>e.status===409,'already in a shift');
 await assert.rejects(correctPaymentMethod(db,scope('cash'),{...input,idempotencyKey:'claude-key-0003'}),e=>e.status===409);
 await assert.rejects(correctPaymentMethod(db,scope('settled'),{...input,idempotencyKey:'claude-key-0004'}),e=>e.status===409,'settlement-linked payments stay with settlement review');
 const audits=await db.$queryRaw`SELECT "eventType","details" FROM "StoreOperatorAudit" WHERE "eventType"='PAYMENT_METHOD_CORRECTED'`;
 assert.equal(audits.length,1);assert.equal(audits[0].details.reason,input.reason);
 assert.equal(context.shifts.some(s=>s.sessionId==='late'),false);
 // Closed shift that covered the payment (the Ριζαρείου case after close).
 const manager={...owner,id:'manager',role:'MANAGER'};
 const closedContext=await paymentMethodCorrectionContext(db,scope('pay-closed'));
 assert.equal(closedContext.shifts.find(s=>s.sessionId==='nikos')?.status,'CLOSED','the closed shift open at payment time is offered');
 assert.equal(closedContext.shifts.some(s=>s.sessionId==='closed'),false,'a closed shift that did not cover the payment is not offered');
 assert.equal((await paymentMethodCorrectionContext(db,scope('pay-closed',manager))).shifts.some(s=>s.status==='CLOSED'),false,'managers cannot pick a closed shift');
 const closedInput={...input,sessionId:'nikos',idempotencyKey:'claude-key-0005'};
 await assert.rejects(correctPaymentMethod(db,scope('pay-closed',manager),closedInput),e=>e.status===403);
 await assert.rejects(correctPaymentMethod(db,scope('pay-closed'),{...closedInput,sessionId:'closed'}),e=>e.status===409,'closed shift that did not cover the payment');
 const closedDone=await correctPaymentMethod(db,scope('pay-closed'),closedInput);
 assert.equal(closedDone.shiftStatus,'CLOSED');
 assert.deepEqual(closedDone.closedShift.after,{expenses:350,expectedOperational:5496.84,actualOperational:5497.3,variance:0.46});
 const [nikos]=await db.$queryRaw`SELECT "status","expenses","expectedOperational","actualOperational","variance" FROM "CashShiftSession" WHERE "id"='nikos'`;
 assert.equal(nikos.status,'CLOSED');assert.equal(Number(nikos.expenses),350);assert.equal(Number(nikos.expectedOperational),5496.84);
 assert.equal(Number(nikos.actualOperational),5497.30,'counted cash never changes');assert.equal(Number(nikos.variance),0.46);
 const closedAgain=await correctPaymentMethod(db,scope('pay-closed'),closedInput);
 assert.equal(closedAgain.duplicate,true);
 const [nikosAgain]=await db.$queryRaw`SELECT "variance" FROM "CashShiftSession" WHERE "id"='nikos'`;
 assert.equal(Number(nikosAgain.variance),0.46,'a retried request does not apply twice');
 const listed=await paymentMethodCorrectionCandidates(db,scope(undefined),{days:62});
 for(const id of ['pay','pay-closed','cash'])assert.equal(listed.items.some(i=>i.transactionId===id),false,`${id} is in a shift and leaves the list`);
 await assert.rejects(paymentMethodCorrectionCandidates(db,scope(undefined,{...owner,role:'EMPLOYEE',tokenType:'STORE_OPERATOR'})),e=>e.status===403);
 const [count]=await db.$queryRaw`SELECT COUNT(*)::int AS n FROM "StoreTransaction"`;
 assert.equal(count.n,4,'no new payment is created');
}
