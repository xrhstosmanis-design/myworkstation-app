import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {ticketBalances,ticketFingerprint,ticketRequest,recordTicketOperation,readTicketSnapshot,ticketProductOptions,ticketPaymentOptions} from '../src/services/ticket-ledger.js';
import {staffRequestCapability,staffCapabilities} from '../../shared/backoffice-staff.mjs';

const op=(kind,fields)=>({kind,note:'Synthetic ticket test',...fields});
const request=operation=>({operation,idempotencyKey:crypto.randomUUID(),lifecycleGeneration:'0'});
test('prepaid machine credit and printed face value are separate from receipts and refunds',()=>{
 const account={baseline:'2020-01-01T10:00:00Z',openingMachineCents:0,products:[{productId:'p1',faceCents:120,quantity:0},{productId:'p2',faceCents:60,quantity:3}]};
 const result=ticketBalances(account,[{machineDeltaCents:30000},{machineDeltaCents:-12000,productId:'p1',quantityDelta:100}],[{productId:'p1',soldQuantity:'20',refundQuantity:'2',receipts:'20.00'}]);
 assert.equal(result.machineBalance,180);assert.equal(result.printedFaceValue,97.8);assert.equal(result.products[0].printedQuantity,80);assert.equal(result.receipts,20);assert.equal(result.refundQuantity,2);assert.equal(result.warnings.length,1);
 assert.equal(ticketBalances(null,[],[]).machineBalance,null);
});
test('ticket writer permission is explicit and separate from read/expense/cash permissions',()=>{
 assert.ok(staffCapabilities.includes('payments.tickets-manage'));
 assert.equal(staffRequestCapability('GET','/api/ticket-ledger/stores/a'),'payments.read');
 assert.equal(staffRequestCapability('POST','/api/ticket-ledger/stores/a/events'),'payments.tickets-manage');
 assert.equal(staffRequestCapability('DELETE','/api/ticket-ledger/stores/a/events'),null);
});
test('money precision, unknown input and invalid kinds are rejected before writes',()=>{
 assert.equal(ticketRequest.safeParse(request(op('TOP_UP',{transactionId:'pay',creditedAmount:1.234,reference:'ref',occurredAt:'2020-01-01T12:00Z'}))).success,false);
 assert.equal(ticketRequest.safeParse({...request(op('PRINT',{productId:'p',quantity:1,machineCharge:1.2,occurredAt:'2020-01-01T12:00:00Z'})),storeId:'another'}).success,false);
 assert.equal(ticketFingerprint({a:1,b:2}),ticketFingerprint({b:2,a:1}));
 assert.notEqual(ticketFingerprint({a:1}),ticketFingerprint({a:2}));
});

// The same production SQL contract is exported for the local embedded-Postgres
// runner. CI executes it against its real disposable PostgreSQL _test database.
export async function ticketSqlContract(db){
 const schema=`ticket_test_${crypto.randomUUID().replaceAll('-','')}`;
 await db.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
 const run=fn=>db.$transaction(async tx=>{await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}"`);return fn(tx)},{timeout:20000});
 const scope={companyId:'a',storeId:'a1',lifecycleGeneration:'0'},actor={id:'owner-a',fullName:'Synthetic owner'};
 const now=new Date('2020-02-01T12:00:00Z'),when='2020-01-01T10:00:00Z';
 let authorizeCount=0,lifecycleCount=0;
 const write=(body,s=scope,a=actor,auth=async()=>{authorizeCount++})=>run(tx=>recordTicketOperation(tx,s,a,body,{now,authorize:auth,lifecycle:async(_,generation)=>{lifecycleCount++;assert.equal(generation,'0')}}));
 const snapshot=(s=scope)=>run(tx=>readTicketSnapshot(tx,s));
 try{
  await run(async tx=>{
   await tx.$executeRawUnsafe('CREATE TABLE "Product" ("id" TEXT PRIMARY KEY,"companyId" TEXT,"name" TEXT,"sku" TEXT,"salePrice" NUMERIC,"active" BOOLEAN)');
   await tx.$executeRawUnsafe('CREATE TABLE "StoreProduct" ("productId" TEXT,"storeId" TEXT,"salePrice" NUMERIC,"active" BOOLEAN)');
   await tx.$executeRawUnsafe('CREATE TABLE "StoreTransaction" ("id" TEXT PRIMARY KEY,"companyId" TEXT,"storeId" TEXT,"type" TEXT,"amount" NUMERIC,"occurredAt" TIMESTAMPTZ,"supplierName" TEXT,"subtractFromShift" BOOLEAN,"paymentMethod" TEXT,"sessionId" TEXT,"reversedAt" TIMESTAMPTZ)');
   await tx.$executeRawUnsafe('CREATE TABLE "SupplierPaymentSettlement" ("id" TEXT PRIMARY KEY,"transactionId" TEXT,"companyId" TEXT,"storeId" TEXT,"status" TEXT)');
   await tx.$executeRawUnsafe('CREATE TABLE "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT \'{}\'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())');
   await tx.$executeRawUnsafe(`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","actorId","eventType") VALUES ('unrelated','a','a1','owner-a','UNRELATED')`);
   // Install the real production audit consumer. The stock/preparation tables
   // deliberately do not exist: a ticket event must return before touching them.
   const preparation=await readFile(new URL('../src/routes/store-preparation.js',import.meta.url),'utf8');
   const start=preparation.indexOf('mws_consume_preparation_stock_from_pos_audit'),before=preparation.lastIndexOf('`',start),after=preparation.indexOf('`',start),functionSql=preparation.slice(before+1,after);
   assert.match(functionSql,/CREATE OR REPLACE FUNCTION mws_consume_preparation_stock_from_pos_audit/);assert.ok(!functionSql.includes('${'));
   await tx.$executeRawUnsafe(functionSql);
   await tx.$executeRawUnsafe('CREATE TRIGGER mws_consume_preparation_stock_after_pos_sale AFTER INSERT ON "StoreOperatorAudit" FOR EACH ROW EXECUTE FUNCTION mws_consume_preparation_stock_from_pos_audit()');
   await tx.$executeRawUnsafe('CREATE TABLE "Sale" ("id" TEXT PRIMARY KEY,"companyId" TEXT,"storeId" TEXT,"status" TEXT,"occurredAt" TIMESTAMP(3))');
   await tx.$executeRawUnsafe('CREATE TABLE "SaleLine" ("id" TEXT PRIMARY KEY,"saleId" TEXT,"productId" TEXT,"quantity" NUMERIC,"lineTotal" NUMERIC)');
   await tx.$executeRawUnsafe(`INSERT INTO "Product" VALUES ('p1','a','Ticket 1','one',1.2,true),('p2','a','Ticket 2','two',0.6,true),('foreign','b','Other tenant','other',2,true)`);
   await tx.$executeRawUnsafe(`INSERT INTO "StoreProduct" VALUES ('p1','a1',1.2,true),('p2','a1',0.6,true),('foreign','b1',2,true)`);
   for(const [id,company,store,status,type] of [['cash','a','a1','CONFIRMED','SUPPLIER_PAYMENT'],['bank','a','a1','CONFIRMED','SUPPLIER_PAYMENT'],['foreign-pay','b','b1','CONFIRMED','SUPPLIER_PAYMENT'],['pending','a','a1','PENDING_REVIEW','SUPPLIER_PAYMENT'],['expense','a','a1','CONFIRMED','OTHER_EXPENSE']]){
    await tx.$executeRaw`INSERT INTO "StoreTransaction" VALUES (${id},${company},${store},${type},300,${new Date(when)},'Test supplier',${id==='cash'},${id==='cash'?'CASH_SHIFT':'BANK_TRANSFER'},${id==='cash'?'shift-a':null},NULL)`;
    await tx.$executeRaw`INSERT INTO "SupplierPaymentSettlement" VALUES (${id},${id},${company},${store},${status})`;
   }
  });
  await run(async tx=>{
   await tx.$executeRawUnsafe('ALTER TABLE "Product" ADD COLUMN "subcategoryId" TEXT');
   await tx.$executeRawUnsafe(`UPDATE "Product" SET "name"='ΕΙΣΙΤΗΡΙΟ 1 ΔΙΑΔΡΟΜΗΣ',"subcategoryId"='fares' WHERE "id"='p1'`);
   await tx.$executeRawUnsafe(`INSERT INTO "Product" VALUES
    ('p3','a','ΕΙΣΙΤΗΡΙΟ 2 ΔΙΑΔΡΟΜΩΝ','three',2.30,true,'fares'),
    ('p4','a','ΕΙΣΙΤΗΡΙΟ 1 ΗΜΕΡΑΣ','four',4.10,true,'other'),
    ('p5','a','ΕΙΣΙΤΗΡΙΟ 5 ΗΜΕΡΩΝ','five',8.20,true,'fares'),
    ('p6','a','OTHER','six',5,true,'fares'),
    ('p8','a','ΕΙΣΙΤΗΡΙΟ 30 ΗΜΕΡΕΣ','eight',27,true,'fares'),('p7','b','ΕΙΣΙΤΗΡΙΟ 30 ΗΜΕΡΕΣ','seven',27,true,'fares'),
    ('p9','a','ΕΙΣΙΤΗΡΙΟ 10+1 ΔΙΑΔΡΟΜΩΝ ΜΕΙΩΜΕΝΟ','nine',5,true,'fares'),('p10','a','ΚΑΡΤΑ 90 ΗΜΕΡΩΝ ΜΕ ΑΕΡΟΔΡΟΜΙΟ','ten',129,true,'fares'),
    ('p11','a','ΚΑΡΤΑ ΣΙΜ VODAFONE','eleven',5,true,'fares')`);
   await tx.$executeRawUnsafe(`INSERT INTO "StoreProduct" VALUES ('p3','a1',2.3,true),('p4','a1',4.1,true),('p5','a2',8.2,true),('p6','a1',5,true),('p8','a1',27,true),('p7','a1',27,true),('p9','a1',5,true),('p10','a1',129,true),('p11','a1',5,true)`);
  });
  const catalogue=()=>run(tx=>tx.$queryRawUnsafe('SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() ORDER BY table_name'));
  const originalCatalogue=await catalogue();
  assert.equal((await snapshot()).initialized,false);
  assert.deepEqual((await run(tx=>ticketProductOptions(tx,scope,''))).map(p=>p.id).sort(),['p1','p10','p11','p2','p3','p4','p6','p8','p9']);
  assert.deepEqual((await run(tx=>ticketPaymentOptions(tx,scope))).map(p=>p.id).sort(),['bank','cash']);
  const opening=request(op('OPEN',{baseline:when,machineBalance:0,products:[{productId:'p1',faceValue:1.2,quantity:0},{productId:'p2',faceValue:.6,quantity:0}]}));
  await assert.rejects(write(request(op('OPEN',{baseline:when,machineBalance:0,products:[{productId:'foreign',faceValue:2,quantity:0}]}))),/ενεργό/);
  const opened=await write(opening);assert.equal((await write(opening)).id,opened.id);
  await assert.rejects(write({...opening,operation:{...opening.operation,machineBalance:1}}),/άλλα στοιχεία/);
  await assert.rejects(write(opening,scope,{id:'different'}),/άλλα στοιχεία/);
  await assert.rejects(write(opening,scope,actor,async()=>{throw Error('revoked grant')}),/revoked grant/);
  const topup=request(op('TOP_UP',{transactionId:'cash',creditedAmount:300,reference:'CREDIT-300',occurredAt:when}));
  const replay=await Promise.all([write(topup),write(topup)]);assert.equal(replay[0].id,replay[1].id);assert.equal(replay.filter(r=>r.replayed).length,1);
  await assert.rejects(write(request({...topup.operation})),/ήδη συνδεθεί/);
  for(const transactionId of ['foreign-pay','pending','expense'])await assert.rejects(write(request({...topup.operation,transactionId})),/επιβεβαιωμένη/);
  const print=request(op('PRINT',{productId:'p1',quantity:100,machineCharge:120,occurredAt:when}));
  const printed=await write(print);
  await assert.rejects(write(request({...print.operation,machineCharge:181})),/διαθέσιμο/);
  await assert.rejects(write(request({...print.operation,occurredAt:'2030-01-01T12:00:00Z'})),/μελλοντική/);
  await assert.rejects(write(request({...print.operation,occurredAt:'2019-12-31T12:00:00Z'})),/προηγείται/);
  await run(async tx=>{
   const sale=async(id,company,store,status,date,qty,receipts)=>{
    await tx.$executeRaw`INSERT INTO "Sale" VALUES (${id},${company},${store},${status},(${new Date(date)}::timestamptz AT TIME ZONE 'UTC'))`;
    await tx.$executeRaw`INSERT INTO "SaleLine" VALUES (${id},${id},'p1',${qty},${receipts})`;
   };
   await sale('before','a','a1','COMPLETED','2020-01-01T09:59:59.999Z',1000,1200);
   await sale('boundary','a','a1','COMPLETED',when,20,24);
   await sale('sibling','a','a2','COMPLETED',when,99,99);
   await sale('foreign','b','a1','COMPLETED',when,99,99);
   await sale('draft','a','a1','DRAFT',when,99,99);
  });
  let state=await snapshot();assert.equal(state.salesBalance,276);assert.equal(state.machineBalance,180);assert.equal(state.printedFaceValue,96);assert.equal(state.soldQuantity,20);assert.equal(state.receipts,24);assert.equal(state.historical[0].soldQuantity,1000);
  // One product, different final checkout prices. Restore the fixture before testing returns.
  for(const [qty,amount] of [[1,0.60],[1,6],[1,9],[3,18],[1,2.37]]){
   await run(tx=>tx.$executeRaw`UPDATE "SaleLine" SET "quantity"=${qty},"lineTotal"=${amount} WHERE "saleId"='boundary'`);
   const changed=await snapshot();
   assert.equal(changed.salesBalance,(30000-Math.round(amount*100))/100);
   assert.equal(changed.soldQuantity,qty);
  }
  await run(tx=>tx.$executeRaw`UPDATE "SaleLine" SET "quantity"=20,"lineTotal"=24 WHERE "saleId"='boundary'`);
  await run(tx=>tx.$executeRawUnsafe(`INSERT INTO "SaleLine" VALUES ('extra','boundary','p3',1,6),('nonfare','boundary','p6',1,5)`));
  const grouped=await snapshot();
  assert.deepEqual(grouped.products.map(p=>p.productId),['p1','p2','p9','p3','p8','p10']);
  assert.equal(grouped.products.find(p=>p.productId==='p9').faceCents,500);assert.ok(grouped.products.find(p=>p.productId==='p10').relatedFare);
  assert.equal(grouped.salesBalance,270);assert.equal(grouped.receipts,30);
  await run(tx=>tx.$executeRawUnsafe(`DELETE FROM "SaleLine" WHERE "id" IN ('extra','nonfare')`));
  const athens=await run(async tx=>{await tx.$executeRawUnsafe("SET LOCAL TIME ZONE 'Europe/Athens'");return readTicketSnapshot(tx,scope)});assert.equal(athens.soldQuantity,20);assert.equal(athens.historical[0].soldQuantity,1000);
  await run(async tx=>{await tx.$executeRawUnsafe(`INSERT INTO "Sale" VALUES ('return','a','a1','COMPLETED','2020-01-02T10:00:00')`);await tx.$executeRawUnsafe(`INSERT INTO "SaleLine" VALUES ('return','return','p1',-2,-2.4)`)});
  state=await snapshot();assert.equal(state.products[0].printedQuantity,80);assert.equal(state.refundQuantity,2);assert.equal(state.receipts,21.6);assert.equal(state.salesBalance,278.4);
  await write(request(op('ADJUST',{productId:'p1',quantityDelta:2,machineDelta:0,occurredAt:when})));
  assert.equal((await snapshot()).products[0].printedQuantity,82);
  // A lower actual credit and different machine charge never use face/paid value.
  const bank=await write(request(op('TOP_UP',{transactionId:'bank',creditedAmount:290,reference:'CREDIT-290',occurredAt:when})));
  await write(request(op('PRINT',{productId:'p2',quantity:10,machineCharge:5,occurredAt:when})));
  state=await snapshot();assert.equal(state.machineBalance,465);assert.equal(state.products[1].printedQuantity,10);assert.equal(state.printedFaceValue,104.4);
  const event=state.events.find(e=>e.id===bank.id);assert.equal(event.operation.payment.paidAmount,300);assert.equal(event.operation.payment.source,'EXTERNAL');
  const reverse=request(op('REVERSE',{eventId:bank.id,occurredAt:when}));await write(reverse);assert.equal((await snapshot()).machineBalance,175);
  await assert.rejects(write(request({...reverse.operation})),/ήδη αντιλογιστεί/);
  await assert.rejects(write(request(op('REVERSE',{eventId:printed.id,occurredAt:when}))),/διαθέσιμο/);
  assert.equal((await snapshot({...scope,storeId:'a2'})).initialized,false);
  assert.equal((await snapshot({...scope,companyId:'b'})).initialized,false);
  assert.equal((await snapshot({...scope,lifecycleGeneration:'1'})).initialized,false);
  await run(tx=>tx.$executeRawUnsafe(`UPDATE "StoreTransaction" SET "reversedAt"=NOW() WHERE "id"='cash'`));
  assert.ok((await snapshot()).warnings.some(w=>w.includes('αντιλογιστεί')));
  const integrity=await run(tx=>tx.$queryRawUnsafe(`SELECT (SELECT COUNT(*)::int FROM "StoreTransaction") AS payments,(SELECT COUNT(*)::int FROM "Sale") AS sales,(SELECT COUNT(*)::int FROM "StoreOperatorAudit" WHERE "eventType"='TICKET_LEDGER_RECORDED') AS events,(SELECT COUNT(*)::int FROM "StoreOperatorAudit") AS audits`));
  assert.equal(integrity[0].payments,5);assert.equal(integrity[0].sales,6);assert.equal(integrity[0].events,7);assert.equal(integrity[0].audits,8);
  assert.ok(authorizeCount>10&&lifecycleCount>10);
  assert.deepEqual(await catalogue(),originalCatalogue,'ticket operations must not install unreviewed tables or change the store schema');
  return {checks:'opening, SQL scope/time boundary, cash/bank source, 300/120/20 arithmetic, mixed value, concurrent replay, changed payload, revoked grant, returns, reversal, lifecycle isolation, unchanged payments/sales and atomic audit'};
 }finally{await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`)}
}
test('production ticket SQL contract in isolated PostgreSQL',{skip:!process.env.DATABASE_URL,timeout:60000},async()=>{
 const url=new URL(process.env.DATABASE_URL);
 assert.ok(['localhost','127.0.0.1','[::1]'].includes(url.hostname));assert.match(url.pathname,/_test$/);assert.equal(process.env.NODE_ENV,'test');
 const {PrismaClient}=await import('@prisma/client');const db=new PrismaClient();
 try{await ticketSqlContract(db)}finally{await db.$disconnect()}
});

test('POS balance includes opening paper once, ignores prints, respects reversals and net actual amounts',()=>{
 const account={openingMachineCents:63920,products:[{productId:'p1',faceCents:120,quantity:1}]};
 const print={id:'print',kind:'PRINT',machineDeltaCents:-240,productId:'p1',quantityDelta:2};
 const sale={productId:'p1',soldQuantity:3,receipts:'3.60'};
 const credit={id:'fund',kind:'ADJUST',machineDeltaCents:500};
 const reverse={kind:'REVERSE',reversesEventId:'fund',machineDeltaCents:-500};
 for(const events of [[],[print],[print,credit,reverse]]){
  const result=ticketBalances(account,events,[sale]);
  assert.equal(result.openingValue,640.4);assert.equal(result.salesBalance,636.8);
  assert.deepEqual(result.salesWarnings,[]);
 }
 assert.equal(ticketBalances(account,[credit],[sale]).salesBalance,641.8);
 assert.equal(ticketBalances(account,[],[{...sale,receipts:'6.60'}]).salesBalance,633.8);
 assert.equal(ticketBalances(account,[print],[{...sale,receipts:'9.60'}]).salesBalance,630.8);
});
