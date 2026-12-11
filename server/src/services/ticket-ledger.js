import crypto from 'node:crypto';
import {z} from 'zod';

const id=z.string().trim().min(1).max(200);
const money=z.number().finite().min(0).max(10000000).refine(n=>Math.abs(n*100-Math.round(n*100))<1e-6,'Χρησιμοποίησε μέχρι δύο δεκαδικά.');
const quantity=z.number().int().min(0).max(1000000);
const dated={occurredAt:z.string().datetime({offset:true}),note:z.string().trim().min(3).max(500)};
export const ticketOperation=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('OPEN'),baseline:z.string().datetime({offset:true}),machineBalance:money,products:z.array(z.object({productId:id,faceValue:money.refine(n=>n>0),quantity}).strict()).min(1).max(100),note:dated.note}).strict(),
 z.object({kind:z.literal('TOP_UP'),transactionId:id,creditedAmount:money.refine(n=>n>0),reference:z.string().trim().min(1).max(200),...dated}).strict(),
 z.object({kind:z.literal('PRINT'),productId:id,quantity:quantity.refine(n=>n>0),machineCharge:money,...dated}).strict(),
 z.object({kind:z.literal('ADJUST'),productId:id.optional(),quantityDelta:z.number().int().min(-1000000).max(1000000),machineDelta:z.number().finite().min(-10000000).max(10000000).refine(n=>Math.abs(n*100-Math.round(n*100))<1e-6),...dated}).strict(),
 z.object({kind:z.literal('REVERSE'),eventId:id,...dated}).strict()
]);
export const ticketRequest=z.object({idempotencyKey:z.string().uuid(),lifecycleGeneration:z.string().regex(/^(0|[1-9][0-9]{0,18})$/),operation:ticketOperation}).strict();
export const ticketFail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const cents=n=>Math.round(Number(n)*100);
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
export const ticketFingerprint=operation=>crypto.createHash('sha256').update(JSON.stringify(canonical(operation))).digest('hex');

// Additive schema is created only by an authorized writer, in its transaction.
// A GET never bootstraps or modifies a table.
export async function ensureTicketLedgerSchema(tx){
 await tx.$queryRaw`SELECT (pg_advisory_xact_lock(hashtext('ticket-ledger-schema-v1')) IS NULL) AS locked`;
 await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "TicketAccount" (
  "companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"lifecycleGeneration" TEXT NOT NULL,"baseline" TIMESTAMPTZ NOT NULL,
  "openingMachineCents" BIGINT NOT NULL CHECK ("openingMachineCents">=0),"products" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY ("companyId","storeId","lifecycleGeneration"))`);
 await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "TicketLedgerEvent" (
  "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"lifecycleGeneration" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,"fingerprint" TEXT NOT NULL,"actorId" TEXT NOT NULL,"actorName" TEXT NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('OPEN','TOP_UP','PRINT','ADJUST','REVERSE')),
  "operation" JSONB NOT NULL,"machineDeltaCents" BIGINT NOT NULL DEFAULT 0,"productId" TEXT,"quantityDelta" INTEGER NOT NULL DEFAULT 0,
  "transactionId" TEXT,"reversesEventId" TEXT,"occurredAt" TIMESTAMPTZ NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE ("companyId","storeId","lifecycleGeneration","idempotencyKey"),UNIQUE ("companyId","storeId","transactionId"),UNIQUE ("companyId","storeId","reversesEventId"),
  FOREIGN KEY ("companyId","storeId","lifecycleGeneration") REFERENCES "TicketAccount" ("companyId","storeId","lifecycleGeneration"))`);
 await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
}
export async function ticketSchemaExists(tx){
 const [row]=await tx.$queryRaw`SELECT to_regclass(format('%I.%I',current_schema(),'TicketAccount'))::text AS account,to_regclass(format('%I.%I',current_schema(),'TicketLedgerEvent'))::text AS events`;
 return Boolean(row?.account&&row?.events);
}
export async function readTicketAccount(tx,{companyId,storeId,lifecycleGeneration}){
 return (await tx.$queryRaw`SELECT "baseline","openingMachineCents"::text,"products" FROM "TicketAccount" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "lifecycleGeneration"=${lifecycleGeneration}`)[0]||null;
}
export async function readTicketEvents(tx,{companyId,storeId,lifecycleGeneration}){
 return tx.$queryRaw`SELECT e."id",e."kind",e."operation",e."machineDeltaCents"::text,e."productId",e."quantityDelta",e."transactionId",e."reversesEventId",e."occurredAt",e."createdAt",e."actorName",p."reversedAt" AS "paymentReversedAt",p."amount"::text AS "currentPaidAmount",s."status" AS "paymentStatus"
  FROM "TicketLedgerEvent" e LEFT JOIN "StoreTransaction" p ON p."id"=e."transactionId" AND p."companyId"=e."companyId" AND p."storeId"=e."storeId"
  LEFT JOIN "SupplierPaymentSettlement" s ON s."transactionId"=p."id" AND s."companyId"=p."companyId" AND s."storeId"=p."storeId"
  WHERE e."companyId"=${companyId} AND e."storeId"=${storeId} AND e."lifecycleGeneration"=${lifecycleGeneration} ORDER BY e."createdAt",e."id"`;
}
export async function readTicketSales(tx,{companyId,storeId},account){
 const ids=account.products.map(p=>p.productId),baseline=new Date(account.baseline);
 // Sale timestamps are UTC timestamp(3), account dates are timestamptz. Explicit
 // conversion makes the boundary independent of the database session timezone.
 return tx.$queryRaw`SELECT l."productId",SUM(CASE WHEN l."quantity">0 THEN l."quantity" ELSE 0 END)::text AS "soldQuantity",
  SUM(CASE WHEN l."quantity"<0 THEN -l."quantity" ELSE 0 END)::text AS "refundQuantity",SUM(l."lineTotal")::text AS "receipts"
  FROM "SaleLine" l JOIN "Sale" s ON s."id"=l."saleId"
  WHERE s."companyId"=${companyId} AND s."storeId"=${storeId} AND s."status"='COMPLETED'
   AND s."occurredAt">=(${baseline}::timestamptz AT TIME ZONE 'UTC') AND s."occurredAt"<=(clock_timestamp() AT TIME ZONE 'UTC')
   AND l."productId"=ANY(${ids}::text[]) GROUP BY l."productId"`;
}
export function ticketBalances(account,events,sales){
 if(!account)return {initialized:false,machineBalance:null,products:[],warnings:[]};
 let machineCents=Number(account.openingMachineCents);
 const products=account.products.map(p=>{
  const sold=sales.find(s=>s.productId===p.productId)||{};
  const delta=events.filter(e=>e.productId===p.productId).reduce((sum,e)=>sum+Number(e.quantityDelta),0);
  return {...p,soldQuantity:Number(sold.soldQuantity||0),refundQuantity:Number(sold.refundQuantity||0),receipts:Number(sold.receipts||0),printedQuantity:p.quantity+delta-Number(sold.soldQuantity||0)};
 });
 for(const event of events)machineCents+=Number(event.machineDeltaCents);
 const warnings=[];
 if(machineCents<0||products.some(p=>p.printedQuantity<0))warnings.push('Αρνητικό υπόλοιπο: χρειάζεται απογραφή και τεκμηριωμένη διόρθωση.');
 if(products.some(p=>p.refundQuantity>0))warnings.push('Υπάρχουν χρηματικές επιστροφές/ακυρώσεις. Τα τεμάχια δεν προστίθενται στα διαθέσιμα χωρίς φυσικό έλεγχο και διόρθωση.');
 const reversed=new Set(events.filter(e=>e.kind==='REVERSE').map(e=>e.reversesEventId));
 if(events.some(e=>e.transactionId&&!reversed.has(e.id)&&(e.paymentReversedAt||e.paymentStatus!=='CONFIRMED'||Number(e.currentPaidAmount)!==e.operation?.payment?.paidAmount)))warnings.push('Έχει αντιλογιστεί ή αλλάξει συνδεδεμένη πληρωμή. Ελέγξτε την πραγματική πίστωση του μηχανήματος.');
 return {initialized:true,baseline:account.baseline,machineBalance:machineCents/100,products,warnings,
  soldQuantity:products.reduce((s,p)=>s+p.soldQuantity,0),refundQuantity:products.reduce((s,p)=>s+p.refundQuantity,0),
  receipts:Math.round(products.reduce((s,p)=>s+p.receipts,0)*100)/100,
  printedFaceValue:products.reduce((s,p)=>s+p.printedQuantity*p.faceCents,0)/100};
}
export async function readTicketSnapshot(tx,scope){
 if(!await ticketSchemaExists(tx))return ticketBalances(null,[],[]);
 const account=await readTicketAccount(tx,scope);
 if(!account)return ticketBalances(null,[],[]);
 const events=await readTicketEvents(tx,scope),sales=await readTicketSales(tx,scope,account);
 const ids=account.products.map(p=>p.productId),baseline=new Date(account.baseline);
 const historical=await tx.$queryRaw`SELECT l."productId",SUM(CASE WHEN l."quantity">0 THEN l."quantity" ELSE 0 END)::text AS "soldQuantity",SUM(CASE WHEN l."quantity"<0 THEN -l."quantity" ELSE 0 END)::text AS "refundQuantity",SUM(l."lineTotal")::text AS receipts
  FROM "SaleLine" l JOIN "Sale" s ON s."id"=l."saleId" WHERE s."companyId"=${scope.companyId} AND s."storeId"=${scope.storeId} AND s."status"='COMPLETED'
  AND s."occurredAt"<(${baseline}::timestamptz AT TIME ZONE 'UTC') AND l."productId"=ANY(${ids}::text[]) GROUP BY l."productId"`;
 return {...ticketBalances(account,events,sales),events,historical:historical.map(row=>({...row,name:account.products.find(p=>p.productId===row.productId)?.name,soldQuantity:Number(row.soldQuantity),refundQuantity:Number(row.refundQuantity),receipts:Number(row.receipts)}))};
}
export async function ticketProductOptions(tx,{companyId,storeId},search=''){
 const q=`%${search}%`;
 return tx.$queryRaw`SELECT p."id",p."name",p."sku",COALESCE(sp."salePrice",p."salePrice",0)::text AS price
  FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId}
  WHERE p."companyId"=${companyId} AND p."active"=true AND sp."active"=true AND (p."name" ILIKE ${q} OR p."sku" ILIKE ${q}) ORDER BY p."name",p."id" LIMIT 100`;
}
export async function ticketPaymentOptions(tx,{companyId,storeId}){
 const exists=await ticketSchemaExists(tx);
 // Confirmed supplier payments use the ordinary cash/bank workflow. OTHER_EXPENSE
 // is deliberately excluded: prepaid credit is not a new operating expense.
 return tx.$queryRawUnsafe(`SELECT p."id",p."amount"::text,p."occurredAt",p."supplierName",p."paymentMethod",p."subtractFromShift",p."sessionId"
  FROM "StoreTransaction" p JOIN "SupplierPaymentSettlement" s ON s."transactionId"=p."id" AND s."companyId"=p."companyId" AND s."storeId"=p."storeId" AND s."status"='CONFIRMED'
  WHERE p."companyId"=$1 AND p."storeId"=$2 AND p."type"='SUPPLIER_PAYMENT' AND p."amount">0 AND p."reversedAt" IS NULL
  ${exists?'AND NOT EXISTS (SELECT 1 FROM "TicketLedgerEvent" e WHERE e."companyId"=p."companyId" AND e."storeId"=p."storeId" AND e."transactionId"=p."id")':''}
  ORDER BY p."occurredAt" DESC,p."id" LIMIT 100`,companyId,storeId);
}
export async function recordTicketOperation(tx,scope,actor,request,{authorize,lifecycle,now=new Date()}={}){
 const body=ticketRequest.parse(request),op=body.operation,hash=ticketFingerprint(op);
 scope={...scope,lifecycleGeneration:body.lifecycleGeneration};
 await authorize(tx,true);
 await lifecycle(tx,body.lifecycleGeneration);
 await ensureTicketLedgerSchema(tx);
 await tx.$queryRaw`SELECT (pg_advisory_xact_lock(hashtext(${`ticket:${scope.companyId}:${scope.storeId}`})) IS NULL) AS locked`;
 const old=(await tx.$queryRaw`SELECT "id","fingerprint","actorId" FROM "TicketLedgerEvent" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "lifecycleGeneration"=${scope.lifecycleGeneration} AND "idempotencyKey"=${body.idempotencyKey}`)[0];
 if(old){if(old.fingerprint!==hash||old.actorId!==actor.id)ticketFail(409,'Το αναγνωριστικό υποβολής χρησιμοποιήθηκε με άλλα στοιχεία.');return {id:old.id,replayed:true}}
 const date=new Date(op.kind==='OPEN'?op.baseline:op.occurredAt);
 if(date>now)ticketFail(400,'Δεν επιτρέπεται μελλοντική ημερομηνία.');
 let account=await readTicketAccount(tx,scope),machineDeltaCents=0,productId=null,quantityDelta=0,transactionId=null,reversesEventId=null;
 if(op.kind==='OPEN'){
  if(account)ticketFail(409,'Έχει ήδη καταχωριστεί αρχική απογραφή.');
  const ids=op.products.map(p=>p.productId);
  if(new Set(ids).size!==ids.length)ticketFail(400,'Κάθε είδος επιλέγεται μία φορά.');
  const products=await tx.$queryRaw`SELECT p."id",p."name" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${scope.storeId} WHERE p."companyId"=${scope.companyId} AND p."active"=true AND sp."active"=true AND p."id"=ANY(${ids}::text[]) FOR SHARE OF p,sp`;
  if(products.length!==ids.length)ticketFail(404,'Κάποιο είδος δεν είναι ενεργό στο επιλεγμένο κατάστημα.');
  account={baseline:date,openingMachineCents:cents(op.machineBalance),products:op.products.map(p=>({productId:p.productId,name:products.find(x=>x.id===p.productId).name,faceCents:cents(p.faceValue),quantity:p.quantity}))};
  await tx.$executeRaw`INSERT INTO "TicketAccount" ("companyId","storeId","lifecycleGeneration","baseline","openingMachineCents","products") VALUES (${scope.companyId},${scope.storeId},${scope.lifecycleGeneration},${date},${account.openingMachineCents},${JSON.stringify(account.products)}::jsonb)`;
 }else{
  if(!account)ticketFail(409,'Καταχώρισε πρώτα την αρχική απογραφή.');
  if(date<new Date(account.baseline))ticketFail(400,'Η κίνηση προηγείται της αρχικής απογραφής.');
  if(op.kind==='TOP_UP'){
   const [payment]=await tx.$queryRaw`SELECT p."id",p."amount"::text,p."subtractFromShift",p."paymentMethod",p."sessionId",p."occurredAt",s."status"
    FROM "StoreTransaction" p JOIN "SupplierPaymentSettlement" s ON s."transactionId"=p."id" AND s."companyId"=p."companyId" AND s."storeId"=p."storeId"
    WHERE p."id"=${op.transactionId} AND p."companyId"=${scope.companyId} AND p."storeId"=${scope.storeId} AND p."type"='SUPPLIER_PAYMENT' AND p."amount">0 AND p."reversedAt" IS NULL FOR UPDATE OF p,s`;
   if(!payment||payment.status!=='CONFIRMED')ticketFail(409,'Επίλεξε επιβεβαιωμένη, ενεργή πληρωμή προμηθευτή του ίδιου καταστήματος.');
   if(payment.subtractFromShift&&!payment.sessionId)ticketFail(409,'Η πληρωμή μετρητών δεν έχει συνδεδεμένη βάρδια.');
   if((await tx.$queryRaw`SELECT "id" FROM "TicketLedgerEvent" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "transactionId"=${op.transactionId}`)[0])ticketFail(409,'Η πληρωμή έχει ήδη συνδεθεί με φόρτιση.');
   // Paid amount and source are server snapshots; the browser supplies only credit.
   op.payment={paidAmount:Number(payment.amount),paymentMethod:payment.paymentMethod,source:payment.subtractFromShift?'CASH_SHIFT':'EXTERNAL',sessionId:payment.sessionId,paidAt:payment.occurredAt};
   transactionId=payment.id;machineDeltaCents=cents(op.creditedAmount);
  }
  if(op.kind==='PRINT'){productId=op.productId;quantityDelta=op.quantity;machineDeltaCents=-cents(op.machineCharge)}
  if(op.kind==='ADJUST'){
   if(!op.productId&&op.quantityDelta!==0)ticketFail(400,'Επίλεξε είδος για διόρθωση τεμαχίων.');
   if(op.quantityDelta===0&&op.machineDelta===0)ticketFail(400,'Η διόρθωση δεν αλλάζει υπόλοιπο.');
   productId=op.productId||null;quantityDelta=op.quantityDelta;machineDeltaCents=cents(op.machineDelta);
  }
  if(op.kind==='REVERSE'){
   const [original]=await tx.$queryRaw`SELECT * FROM "TicketLedgerEvent" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "lifecycleGeneration"=${scope.lifecycleGeneration} AND "id"=${op.eventId}`;
   if(!original||['OPEN','REVERSE'].includes(original.kind))ticketFail(409,'Δεν επιτρέπεται ο αντιλογισμός αυτής της εγγραφής.');
   if((await tx.$queryRaw`SELECT "id" FROM "TicketLedgerEvent" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "reversesEventId"=${op.eventId}`)[0])ticketFail(409,'Έχει ήδη αντιλογιστεί.');
   machineDeltaCents=-Number(original.machineDeltaCents);quantityDelta=-Number(original.quantityDelta);productId=original.productId;reversesEventId=original.id;
  }
  if(productId&&!account.products.some(p=>p.productId===productId))ticketFail(404,'Το είδος δεν ανήκει στην απογραφή εισιτηρίων.');
  const events=await readTicketEvents(tx,scope),sales=await readTicketSales(tx,scope,account);
  const next=ticketBalances(account,[...events,{machineDeltaCents,productId,quantityDelta}],sales);
  if(next.machineBalance<0&&machineDeltaCents<0||next.products.some(p=>p.productId===productId&&p.printedQuantity<0)&&quantityDelta<0)ticketFail(409,'Η κίνηση υπερβαίνει το διαθέσιμο υπόλοιπο. Έλεγξε πρώτα την απογραφή.');
 }
 const eventId=crypto.randomUUID();
 await tx.$executeRaw`INSERT INTO "TicketLedgerEvent" ("id","companyId","storeId","lifecycleGeneration","idempotencyKey","fingerprint","actorId","actorName","kind","operation","machineDeltaCents","productId","quantityDelta","transactionId","reversesEventId","occurredAt")
  VALUES (${eventId},${scope.companyId},${scope.storeId},${scope.lifecycleGeneration},${body.idempotencyKey},${hash},${actor.id},${actor.fullName||'Χρήστης'},${op.kind},${JSON.stringify(op)}::jsonb,${machineDeltaCents},${productId},${quantityDelta},${transactionId},${reversesEventId},${date})`;
 await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${scope.companyId},${scope.storeId},${actor.id},${actor.id},'TICKET_LEDGER_RECORDED',${JSON.stringify({eventId,kind:op.kind,machineDeltaCents,productId,quantityDelta,transactionId,reversesEventId,lifecycleGeneration:scope.lifecycleGeneration,note:op.note})}::jsonb)`;
 return {id:eventId,replayed:false};
}
