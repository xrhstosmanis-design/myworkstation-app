import crypto from 'node:crypto';
import {z} from 'zod';

const id=z.string().trim().min(1).max(200);
const money=z.number().finite().min(0).max(10000000).refine(n=>Math.abs(n*100-Math.round(n*100))<1e-6,'Χρησιμοποίησε μέχρι δύο δεκαδικά.');
const quantity=z.number().int().min(0).max(1000000);
const dated={occurredAt:z.string().datetime({offset:true}),note:z.string().trim().min(3).max(500)};
export const ticketOperation=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('OPEN'),baseline:z.string().datetime({offset:true}),machineBalance:money,products:z.array(z.object({productId:id,faceValue:money.refine(n=>n>0),quantity:quantity.default(0)}).strict()).min(1).max(100),note:dated.note}).strict(),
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

// The existing append-only StoreOperatorAudit is the durable event stream. No
// new relation, column, index, trigger or lifecycle installation is introduced.
export async function ticketSchemaExists(tx){
 const [row]=await tx.$queryRaw`SELECT to_regclass(format('%I.%I',current_schema(),'StoreOperatorAudit'))::text AS audit`;
 return Boolean(row?.audit);
}
export async function readTicketAccount(tx,{companyId,storeId,lifecycleGeneration}){
 const [row]=await tx.$queryRaw`SELECT "details"->'account' AS account FROM "StoreOperatorAudit"
  WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "eventType"='TICKET_LEDGER_RECORDED'
   AND "details"->>'ticketLedgerVersion'='1' AND "details"->>'lifecycleGeneration'=${lifecycleGeneration}
   AND "details"->>'kind'='OPEN' ORDER BY "createdAt","id" LIMIT 1`;
 return row?.account||null;
}
export async function readTicketEvents(tx,{companyId,storeId,lifecycleGeneration}){
 return tx.$queryRaw`SELECT e."id",e."details"->>'kind' AS kind,e."details"->'operation' AS operation,
  e."details"->>'machineDeltaCents' AS "machineDeltaCents",e."details"->>'productId' AS "productId",(e."details"->>'quantityDelta')::int AS "quantityDelta",
  e."details"->>'transactionId' AS "transactionId",e."details"->>'reversesEventId' AS "reversesEventId",(e."details"->>'occurredAt')::timestamptz AS "occurredAt",e."createdAt",e."details"->>'actorName' AS "actorName",
  p."reversedAt" AS "paymentReversedAt",p."amount"::text AS "currentPaidAmount",s."status" AS "paymentStatus"
  FROM "StoreOperatorAudit" e LEFT JOIN "StoreTransaction" p ON p."id"=e."details"->>'transactionId' AND p."companyId"=e."companyId" AND p."storeId"=e."storeId"
  LEFT JOIN "SupplierPaymentSettlement" s ON s."transactionId"=p."id" AND s."companyId"=p."companyId" AND s."storeId"=p."storeId"
  WHERE e."companyId"=${companyId} AND e."storeId"=${storeId} AND e."eventType"='TICKET_LEDGER_RECORDED'
   AND e."details"->>'ticketLedgerVersion'='1' AND e."details"->>'lifecycleGeneration'=${lifecycleGeneration} ORDER BY e."createdAt",e."id"`;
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
// 24/12/2026: πωλήσεις εισιτηρίων POS σε ακριβές διάστημα (π.χ. από κλείσιμο σε κλείσιμο
// του μηχανήματος ΟΑΣΑ), για σύγκριση με την απόδειξη του μηχανήματος. Μόνο ανάγνωση.
export async function readFareSales(tx,{companyId,storeId},{from,to}){
 const farePattern=TRANSPORT_FARE_PATTERN;
 return tx.$queryRaw`SELECT COALESCE(p."name",l."description") AS "name",SUM(l."quantity")::text AS "quantity",SUM(l."lineTotal")::text AS "amount"
  FROM "SaleLine" l JOIN "Sale" s ON s."id"=l."saleId" LEFT JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=s."companyId"
  WHERE s."companyId"=${companyId} AND s."storeId"=${storeId} AND s."status"='COMPLETED'
   AND s."occurredAt">=(${from}::timestamptz AT TIME ZONE 'UTC') AND s."occurredAt"<(${to}::timestamptz AT TIME ZONE 'UTC')
   AND UPPER(COALESCE(p."name",l."description")) ~ ${farePattern}
  GROUP BY COALESCE(p."name",l."description") ORDER BY 1`;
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
 // A print transfers value from the machine to paper. Only a POS sale
 // consumes it. Include paper already counted at opening exactly once.
 const openingCents=account.products.reduce((n,p)=>n+p.quantity*p.faceCents,Number(account.openingMachineCents));
 const cancelled=new Set(events.filter(e=>e.kind==='REVERSE').map(e=>e.reversesEventId));
 const fundingCents=events.reduce((sum,e)=>!cancelled.has(e.id)&&['TOP_UP','ADJUST'].includes(e.kind)
  ?sum+Number(e.machineDeltaCents):sum,0);
 const netCents=products.reduce((sum,p)=>sum+cents(p.receipts),0);
 const availableCents=openingCents+fundingCents-netCents;
 const warnings=[];
 if(machineCents<0||products.some(p=>p.printedQuantity<0))warnings.push('Αρνητικό υπόλοιπο: χρειάζεται απογραφή και τεκμηριωμένη διόρθωση.');
 if(products.some(p=>p.refundQuantity>0))warnings.push('Υπάρχουν χρηματικές επιστροφές/ακυρώσεις. Τα τεμάχια δεν προστίθενται στα διαθέσιμα χωρίς φυσικό έλεγχο και διόρθωση.');
 const salesWarnings=availableCents<0?['Αρνητικό υπόλοιπο εισιτηρίων. Έλεγξε τις φορτίσεις και τις πωλήσεις POS.']:[];
 if(events.some(e=>e.transactionId&&!cancelled.has(e.id)&&(e.paymentReversedAt||e.paymentStatus!=='CONFIRMED'||Number(e.currentPaidAmount)!==e.operation?.payment?.paidAmount))){
  const warning='Έχει αντιλογιστεί ή αλλάξει συνδεδεμένη πληρωμή. Ελέγξτε την πραγματική πίστωση του μηχανήματος.';
  warnings.push(warning);salesWarnings.push(warning);
 }
 return {initialized:true,baseline:account.baseline,machineBalance:machineCents/100,products,warnings,
  soldQuantity:products.reduce((s,p)=>s+p.soldQuantity,0),refundQuantity:products.reduce((s,p)=>s+p.refundQuantity,0),
  openingValue:openingCents/100,funding:fundingCents/100,receipts:netCents/100,salesBalance:availableCents/100,salesWarnings,
  printedFaceValue:products.reduce((s,p)=>s+p.printedQuantity*p.faceCents,0)/100};
}
// A store may have opened with only one of its transport fares. Expand the
// read projection only, keeping the original inventory and audit immutable.
// Every fare of the official price list counts: full and reduced tickets,
// packages (e.g. 10+1), airport tickets and 30/90/180/365-day cards. Names
// still must share the anchor's subcategory, so e.g. a SIM card never joins.
export const TRANSPORT_FARE_PATTERN='^(ΕΙΣΙΤΗΡΙΟ|ΚΑΡΤΑ [0-9]+ ΗΜΕΡΩΝ)( |$)';
async function includeTransportFares(tx,{companyId,storeId},account){
 const farePattern=TRANSPORT_FARE_PATTERN;
 const anchors=account.products.filter(p=>new RegExp(farePattern).test(p.name)).map(p=>p.productId);
 if(!anchors.length)return account;
 const ids=new Set(account.products.map(p=>p.productId));
 const fares=await tx.$queryRaw`SELECT p."id",p."name",COALESCE(sp."salePrice",p."salePrice",0)::text AS price
  FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId}
  WHERE p."companyId"=${companyId} AND p."name" ~ ${farePattern}
   AND p."subcategoryId" IN (SELECT anchor."subcategoryId" FROM "Product" anchor
    WHERE anchor."companyId"=${companyId} AND anchor."id"=ANY(${anchors}::text[]))
  ORDER BY p."name",p."id"`;
 const products=[...account.products];
 for(const row of fares){
  if(ids.has(row.id))continue;
  ids.add(row.id);
  products.push({productId:row.id,name:row.name,faceCents:cents(row.price),quantity:0,relatedFare:true});
 }
 return {...account,products};
}
export async function readTicketSnapshot(tx,scope){
 if(!await ticketSchemaExists(tx))return ticketBalances(null,[],[]);
 const opening=await readTicketAccount(tx,scope);
 if(!opening)return ticketBalances(null,[],[]);
 const account=await includeTransportFares(tx,scope,opening);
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
  ${exists?`AND NOT EXISTS (SELECT 1 FROM "StoreOperatorAudit" e WHERE e."companyId"=p."companyId" AND e."storeId"=p."storeId" AND e."eventType"='TICKET_LEDGER_RECORDED' AND e."details"->>'ticketLedgerVersion'='1' AND e."details"->>'transactionId'=p."id")`:''}
  ORDER BY p."occurredAt" DESC,p."id" LIMIT 100`,companyId,storeId);
}
export async function recordTicketOperation(tx,scope,actor,request,{authorize,lifecycle,now=new Date()}={}){
 const body=ticketRequest.parse(request),op=body.operation,hash=ticketFingerprint(op);
 scope={...scope,lifecycleGeneration:body.lifecycleGeneration};
 await authorize(tx,true);
 await lifecycle(tx,body.lifecycleGeneration);
 if(!await ticketSchemaExists(tx))ticketFail(503,'Η κεντρική καταγραφή του καταστήματος δεν είναι διαθέσιμη.');
 await tx.$queryRaw`SELECT (pg_advisory_xact_lock(hashtext(${`ticket:${scope.companyId}:${scope.storeId}`})) IS NULL) AS locked`;
 const old=(await tx.$queryRaw`SELECT "id","details"->>'fingerprint' AS fingerprint,"actorId" FROM "StoreOperatorAudit" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "eventType"='TICKET_LEDGER_RECORDED' AND "details"->>'ticketLedgerVersion'='1' AND "details"->>'lifecycleGeneration'=${scope.lifecycleGeneration} AND "details"->>'idempotencyKey'=${body.idempotencyKey}`)[0];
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

 }else{
  if(!account)ticketFail(409,'Καταχώρισε πρώτα την αρχική απογραφή.');
  if(date<new Date(account.baseline))ticketFail(400,'Η κίνηση προηγείται της αρχικής απογραφής.');
  if(op.kind==='TOP_UP'){
   const [payment]=await tx.$queryRaw`SELECT p."id",p."amount"::text,p."subtractFromShift",p."paymentMethod",p."sessionId",p."occurredAt",s."status"
    FROM "StoreTransaction" p JOIN "SupplierPaymentSettlement" s ON s."transactionId"=p."id" AND s."companyId"=p."companyId" AND s."storeId"=p."storeId"
    WHERE p."id"=${op.transactionId} AND p."companyId"=${scope.companyId} AND p."storeId"=${scope.storeId} AND p."type"='SUPPLIER_PAYMENT' AND p."amount">0 AND p."reversedAt" IS NULL FOR UPDATE OF p,s`;
   if(!payment||payment.status!=='CONFIRMED')ticketFail(409,'Επίλεξε επιβεβαιωμένη, ενεργή πληρωμή προμηθευτή του ίδιου καταστήματος.');
   if(payment.subtractFromShift&&!payment.sessionId)ticketFail(409,'Η πληρωμή μετρητών δεν έχει συνδεδεμένη βάρδια.');
   if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "eventType"='TICKET_LEDGER_RECORDED' AND "details"->>'ticketLedgerVersion'='1' AND "details"->>'transactionId'=${op.transactionId}`)[0])ticketFail(409,'Η πληρωμή έχει ήδη συνδεθεί με φόρτιση.');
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
   const [original]=await tx.$queryRaw`SELECT "id","details"->>'kind' AS kind,"details"->>'machineDeltaCents' AS "machineDeltaCents",("details"->>'quantityDelta')::int AS "quantityDelta","details"->>'productId' AS "productId" FROM "StoreOperatorAudit" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "eventType"='TICKET_LEDGER_RECORDED' AND "details"->>'ticketLedgerVersion'='1' AND "details"->>'lifecycleGeneration'=${scope.lifecycleGeneration} AND "id"=${op.eventId}`;
   if(!original||['OPEN','REVERSE'].includes(original.kind))ticketFail(409,'Δεν επιτρέπεται ο αντιλογισμός αυτής της εγγραφής.');
   if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "eventType"='TICKET_LEDGER_RECORDED' AND "details"->>'ticketLedgerVersion'='1' AND "details"->>'reversesEventId'=${op.eventId}`)[0])ticketFail(409,'Έχει ήδη αντιλογιστεί.');
   machineDeltaCents=-Number(original.machineDeltaCents);quantityDelta=-Number(original.quantityDelta);productId=original.productId;reversesEventId=original.id;
  }
  if(productId&&!account.products.some(p=>p.productId===productId))ticketFail(404,'Το είδος δεν ανήκει στην απογραφή εισιτηρίων.');
  const events=await readTicketEvents(tx,scope),sales=await readTicketSales(tx,scope,account);
  const next=ticketBalances(account,[...events,{machineDeltaCents,productId,quantityDelta}],sales);
  if(next.machineBalance<0&&machineDeltaCents<0||next.products.some(p=>p.productId===productId&&p.printedQuantity<0)&&quantityDelta<0)ticketFail(409,'Η κίνηση υπερβαίνει το διαθέσιμο υπόλοιπο. Έλεγξε πρώτα την απογραφή.');
 }
 const eventId=crypto.randomUUID();
 const details={ticketLedgerVersion:1,lifecycleGeneration:scope.lifecycleGeneration,idempotencyKey:body.idempotencyKey,fingerprint:hash,
  kind:op.kind,operation:op,machineDeltaCents,productId,quantityDelta,transactionId,reversesEventId,occurredAt:date.toISOString(),actorName:actor.fullName||'Χρήστης',
  ...(op.kind==='OPEN'?{account}:{} )};
 // One atomic row is both the immutable ledger entry and its canonical audit.
 // This event type never enters the existing POS sale/stock-consumption trigger.
 await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details","createdAt")
  VALUES (${eventId},${scope.companyId},${scope.storeId},${actor.id},${actor.id},'TICKET_LEDGER_RECORDED',${JSON.stringify(details)}::jsonb,clock_timestamp())`;
 return {id:eventId,replayed:false};
}
