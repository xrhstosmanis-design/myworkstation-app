import assert from 'node:assert/strict';
import {paymentMethodCorrectionContext,correctPaymentMethod} from '../../src/lib/payment-method-correction.js';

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
  'CREATE TABLE IF NOT EXISTS "CashShiftSession"("id" text PRIMARY KEY,"companyId" text,"storeId" text,"status" text,"terminalPos" text,"openedAt" timestamptz,"openedByName" text)',
  'CREATE TABLE IF NOT EXISTS "StoreOperatorAudit"("id" text PRIMARY KEY,"companyId" text,"storeId" text,"operatorId" text,"actorId" text,"eventType" text,"details" jsonb,"createdAt" timestamptz DEFAULT NOW())',
  'CREATE TABLE IF NOT EXISTS "SupplierPaymentSettlement"("id" text,"companyId" text,"storeId" text,"transactionId" text,"status" text)',
  'CREATE TABLE IF NOT EXISTS "BankLedgerEntry"("id" text PRIMARY KEY,"companyId" text,"storeId" text,"sourceTransactionId" text,"status" text,"reviewedBy" text,"reviewedAt" timestamptz,"reviewNote" text)'
 ])await db.$executeRawUnsafe(sql);
 await db.$executeRawUnsafe(`INSERT INTO "CashShiftSession" VALUES('shift','c','s','OPEN','MAIN','2026-12-21T05:00:00Z','Νίκος'),('closed','c','s','CLOSED','MAIN','2026-12-20T05:00:00Z','Άλλος'),('late','c','s','OPEN','POS2','2026-12-21T14:00:00Z','Αργά')`);
 await db.$executeRawUnsafe(`INSERT INTO "StoreTransaction"("id","companyId","storeId","supplierId","type","amount","occurredAt","invoiceDocumentNumber","attachmentFilename","sessionId","subtractFromShift","paymentMethod","returnablePackagingOffset","supplierName","actorId","actorName")
  VALUES('pay','c','s','sup','SUPPLIER_PAYMENT',230,'2026-12-21T12:53:34Z','1Μ00ΤΔΑ- 113766','doc',NULL,false,'BANK_TRANSFER',2.41,'COSMOS DBS','op','Νίκος'),
        ('cash','c','s','sup','SUPPLIER_PAYMENT',10,'2026-12-21T12:00:00Z','X 1','doc2','shift',true,'CASH_SHIFT',NULL,'COSMOS DBS','op','Νίκος'),
        ('settled','c','s','sup','SUPPLIER_PAYMENT',50,'2026-12-21T12:00:00Z','X 2','doc3',NULL,false,'BANK_TRANSFER',NULL,'COSMOS DBS','op','Νίκος')`);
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
 const [count]=await db.$queryRaw`SELECT COUNT(*)::int AS n FROM "StoreTransaction"`;
 assert.equal(count.n,3,'no new payment is created');
}
