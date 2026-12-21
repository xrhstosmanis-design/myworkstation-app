import crypto from 'node:crypto';
import {z} from 'zod';
import {assertCreditCashUnlinked} from './supplier-credit-cash.js';

// 21/12/2026 (Ριζαρείου, COSMOS DBS 1Μ00ΤΔΑ-113766): a supplier payment paid in
// cash from the drawer was recorded as BANK_TRANSFER. It had no shift, could not
// be reversed (reversal needs an OPEN shift) and re-entering it would pay the
// invoice twice. This moves the SAME transaction to «μετρητά από ενεργή βάρδια»:
// the invoice link, amount, packaging offset and payment key stay unchanged.
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const EXTERNAL=['BANK_TRANSFER','CORPORATE_CARD'];
export const paymentMethodCorrectionSchema=z.object({
 paymentMethod:z.literal('CASH_SHIFT'),
 sessionId:z.string().trim().min(1).max(180),
 expectedPaymentMethod:z.enum(EXTERNAL),
 reason:z.string().trim().min(5).max(500),
 idempotencyKey:z.string().trim().min(8).max(120).regex(/^[A-Za-z0-9_-]+$/)
}).strict();

export function canCorrectPaymentMethod(user){
 if(!user||user.tokenType==='STORE_OPERATOR'||user.staffAccess===true)return false;
 return ['SUPER_ADMIN','OWNER','ADMIN','MANAGER'].includes(user.role);
}

// Why a payment cannot move; null when it can.
export function methodCorrectionBlock(row){
 if(!row)return 'Δεν βρέθηκε η πληρωμή.';
 if(row.reversedAt)return 'Η πληρωμή έχει ακυρωθεί.';
 if(!['SUPPLIER_PAYMENT','OTHER_EXPENSE'].includes(row.type))return 'Διορθώνεται μόνο πληρωμή προμηθευτή ή έξοδο.';
 if(!(Number(row.amount)>0))return 'Διορθώνεται μόνο θετική πληρωμή.';
 if(!EXTERNAL.includes(row.paymentMethod))return 'Η πληρωμή δεν είναι τραπεζική μεταφορά ή εταιρική κάρτα.';
 if(row.sessionId||row.subtractFromShift)return 'Η πληρωμή ανήκει ήδη σε βάρδια.';
 return null;
}

async function payment(db,scope,lock=false){
 const rows=lock
  ?await db.$queryRaw`SELECT * FROM "StoreTransaction" WHERE "id"=${scope.transactionId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} FOR UPDATE`
  :await db.$queryRaw`SELECT * FROM "StoreTransaction" WHERE "id"=${scope.transactionId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId}`;
 if(!rows[0])fail(404,'Δεν βρέθηκε η πληρωμή σε αυτό το κατάστημα.');
 return rows[0];
}
async function openShifts(db,scope){
 return db.$queryRaw`SELECT "id","terminalPos","openedAt","openedByName" FROM "CashShiftSession" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "status"='OPEN' ORDER BY "openedAt" DESC LIMIT 20`;
}
async function links(db,scope,row,lock=false){
 const settlements=lock
  ?await db.$queryRaw`SELECT "id","status" FROM "SupplierPaymentSettlement" WHERE "transactionId"=${row.id} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} FOR UPDATE`
  :await db.$queryRaw`SELECT "id","status" FROM "SupplierPaymentSettlement" WHERE "transactionId"=${row.id} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId}`;
 const banks=lock
  ?await db.$queryRaw`SELECT "id","status" FROM "BankLedgerEntry" WHERE "sourceTransactionId"=${row.id} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} FOR UPDATE`
  :await db.$queryRaw`SELECT "id","status" FROM "BankLedgerEntry" WHERE "sourceTransactionId"=${row.id} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId}`;
 return {settlements,banks};
}
function linkBlock({settlements,banks}){
 if(settlements.some(s=>s.status!=='CANCELLED'))return 'Η πληρωμή είναι μέρος εκκαθάρισης προμηθευτή. Διορθώνεται από τον έλεγχο εκκαθαρίσεων.';
 if(banks.some(b=>b.status==='CONFIRMED'))return 'Η τραπεζική κίνηση έχει ήδη επιβεβαιωθεί. Δεν αλλάζει σε μετρητά.';
 return null;
}
const shiftView=s=>({sessionId:s.id,terminalPos:s.terminalPos,openedAt:s.openedAt,openedByName:s.openedByName||null});

export async function paymentMethodCorrectionContext(db,scope){
 if(!canCorrectPaymentMethod(scope.user))fail(403,'Τη διόρθωση τρόπου πληρωμής κάνει μόνο ιδιοκτήτης, διαχειριστής ή υπεύθυνος.');
 const row=await payment(db,scope);
 const block=methodCorrectionBlock(row)||linkBlock(await links(db,scope,row));
 const shifts=(await openShifts(db,scope)).filter(s=>!s.openedAt||new Date(s.openedAt)<=new Date(row.occurredAt));
 return {storeId:scope.storeId,transactionId:row.id,type:row.type,amount:Number(row.amount),returnablePackagingOffset:Number(row.returnablePackagingOffset||0),
  paymentMethod:row.paymentMethod,supplierName:row.supplierName,invoiceDocumentNumber:row.invoiceDocumentNumber||null,occurredAt:row.occurredAt,actorName:row.actorName,
  correctable:!block&&shifts.length>0,reason:block||(shifts.length?null:'Δεν υπάρχει ανοιχτή βάρδια που να ήταν ανοιχτή τη στιγμή της πληρωμής.'),
  openShifts:shifts.map(shiftView)};
}

export async function correctPaymentMethod(db,scope,input){
 if(!canCorrectPaymentMethod(scope.user))fail(403,'Τη διόρθωση τρόπου πληρωμής κάνει μόνο ιδιοκτήτης, διαχειριστής ή υπεύθυνος.');
 const body=paymentMethodCorrectionSchema.parse(input);
 const requestHash=crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
 return db.$transaction(async tx=>{
  // Same lock order as other ledger writers: shift first, then the transaction.
  const shift=(await tx.$queryRaw`SELECT "id","terminalPos","openedAt","status" FROM "CashShiftSession" WHERE "id"=${body.sessionId} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} FOR UPDATE`)[0];
  const previous=await tx.$queryRaw`SELECT "id","actorId","details" FROM "StoreOperatorAudit" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "eventType"='PAYMENT_METHOD_CORRECTED' AND "details"->>'transactionId'=${scope.transactionId} AND "details"->>'idempotencyKey'=${body.idempotencyKey} LIMIT 1`;
  if(previous[0]){
   if(previous[0].actorId!==scope.user.id||previous[0].details.requestHash!==requestHash)fail(409,'Το ίδιο αίτημα χρησιμοποιήθηκε με διαφορετικά στοιχεία.');
   return {ok:true,duplicate:true,correctionId:previous[0].id,...previous[0].details.result};
  }
  if(!shift||shift.status!=='OPEN')fail(409,'Η βάρδια δεν είναι ανοιχτή. Επίλεξε ανοιχτή βάρδια.');
  const row=await payment(tx,scope,true);
  const block=methodCorrectionBlock(row);if(block)fail(409,block);
  if(row.paymentMethod!==body.expectedPaymentMethod)fail(409,'Ο τρόπος πληρωμής έχει ήδη αλλάξει. Κάνε ανανέωση.');
  if(shift.openedAt&&new Date(shift.openedAt)>new Date(row.occurredAt))fail(409,'Η βάρδια άνοιξε μετά την πληρωμή. Τα μετρητά δεν μπορεί να βγήκαν από αυτή.');
  const linked=await links(tx,scope,row,true);
  const linkedBlock=linkBlock(linked);if(linkedBlock)fail(409,linkedBlock);
  await assertCreditCashUnlinked(tx,scope,row.id);
  const updated=await tx.$executeRaw`UPDATE "StoreTransaction" SET "sessionId"=${shift.id},"subtractFromShift"=true,"paymentMethod"='CASH_SHIFT'
   WHERE "id"=${row.id} AND "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "reversedAt" IS NULL AND "sessionId" IS NULL AND "paymentMethod"=${body.expectedPaymentMethod}`;
  if(Number(updated)!==1)fail(409,'Η πληρωμή άλλαξε. Κάνε ανανέωση.');
  // An unconfirmed bank entry for a payment that never went through the bank is void.
  const cancelledBankEntries=linked.banks.filter(b=>b.status!=='CANCELLED').map(b=>b.id);
  if(cancelledBankEntries.length)await tx.$executeRaw`UPDATE "BankLedgerEntry" SET "status"='CANCELLED',"reviewedBy"=${scope.user.id},"reviewedAt"=NOW(),"reviewNote"=${`Διόρθωση τρόπου πληρωμής σε μετρητά βάρδιας: ${body.reason}`}
   WHERE "id"=ANY(${cancelledBankEntries}::text[]) AND "companyId"=${scope.companyId} AND "status"<>'CONFIRMED'`;
  const correctionId=crypto.randomUUID();
  const result={transactionId:row.id,storeId:scope.storeId,amount:Number(row.amount),previousPaymentMethod:row.paymentMethod,paymentMethod:'CASH_SHIFT',sessionId:shift.id,terminalPos:shift.terminalPos,cashDelta:-Number(row.amount)};
  const details={...result,transactionType:row.type,actorName:scope.user.fullName||'Χρήστης',reason:body.reason,supplierId:row.supplierId,supplierName:row.supplierName,
   invoiceDocumentNumber:row.invoiceDocumentNumber||null,returnablePackagingOffset:Number(row.returnablePackagingOffset||0),cancelledBankEntries,idempotencyKey:body.idempotencyKey,requestHash,result};
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details","createdAt") VALUES (${correctionId},${scope.companyId},${scope.storeId},${scope.user.operatorId||scope.user.id},${scope.user.id},'PAYMENT_METHOD_CORRECTED',${JSON.stringify(details)}::jsonb,clock_timestamp())`;
  return {ok:true,correctionId,...result};
 }).catch(error=>{
  if(error.status||error.name==='ZodError')throw error;
  throw Object.assign(new Error('Δεν επιβεβαιώθηκε η διόρθωση. Κάνε ανανέωση πριν δοκιμάσεις ξανά.',{cause:error}),{status:503});
 });
}
