import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ensureDispatchExchangeSchema,linkDispatchExchange,readDispatchExchange,postDispatchStock} from '../src/services/dispatch-exchange.js';
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
test('native dispatch exchange: scoped zero-price linkage, replay and once-only provider-gated stock', {skip:!isolated()},async t=>{
 const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema='dispatch_exchange_'+randomUUID().replaceAll('-','');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()});
 const defs={StoreOperatorAudit:'"companyId" text,"storeId" text,"eventType" text,"details" jsonb',Store:'"id" text primary key,"companyId" text',DispatchNote:'"id" text primary key,"companyId" text,"storeId" text,"documentNumber" text,"direction" text,"status" text',DispatchNoteLine:'"id" text primary key,"dispatchNoteId" text,"productId" text,"description" text,"quantity" numeric,"unit" text',Product:'"id" text primary key,"companyId" text,"trackStock" bool,"costPrice" numeric,"unit" text',StoreProduct:'"storeId" text,"productId" text,"currentStock" numeric,"updatedAt" timestamp,primary key("storeId","productId")',StockMovement:'"id" text primary key,"storeId" text,"productId" text,"movementType" text,"quantity" numeric,"unitCost" numeric,"sourceType" text,"sourceId" text,"note" text,"createdByUserId" text',PurchaseOrder:'"id" text primary key,"companyId" text,"storeId" text,"supplierId" text,"status" text,"awaitingInvoice" bool,"invoiceNumber" text,"reopenVersion" int,"createdAt" timestamp default now()',PurchaseOrderPosting:'"orderId" text primary key,"companyId" text,"purchaseDocumentId" text',PurchaseDocument:'"id" text primary key,"companyId" text,"storeId" text,"documentType" text,"status" text',PurchaseOrderLine:'"id" text primary key,"orderId" text,"productId" text,"description" text,"quantity" numeric,"unitCost" numeric,"netAmount" numeric,"vatAmount" numeric,"grossAmount" numeric,"exciseTotal" numeric'};
 const scope={companyId:'c',storeId:'s',noteId:'n',actorId:'u'};
 try{
 await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);for(const [table,cols] of Object.entries(defs))await db.$executeRawUnsafe(`CREATE TABLE "${table}" (${cols})`);await ensureDispatchExchangeSchema(db);
 await db.$executeRawUnsafe(`INSERT INTO "Store" VALUES ('s','c'),('control','c'),('foreign','other')`);
 await db.$executeRawUnsafe(`INSERT INTO "DispatchNote" VALUES ('n','c','s','DA1','OUTBOUND','FINALIZED_LOCAL','supplier'),('n2','c','s','DA2','OUTBOUND','FINALIZED_LOCAL','supplier')`);
 await db.$executeRawUnsafe(`INSERT INTO "Product" VALUES ('out','c',true,3,'PIECE'),('received','c',true,0,'PIECE')`);
 await db.$executeRawUnsafe(`INSERT INTO "StoreProduct" VALUES ('s','out',10,NULL),('control','out',50,NULL)`);
 await db.$executeRawUnsafe(`INSERT INTO "DispatchNoteLine" VALUES ('d1','n','out','Returned',2,'PIECE'),('d2','n','out','Returned again',1,'PIECE'),('d3','n2','out','Returned',1,'PIECE')`);
 await db.$executeRawUnsafe(`INSERT INTO "PurchaseOrder" VALUES ('o','c','s','supplier','INVOICED',false,'INV1',0,now())`);
 await db.$executeRawUnsafe(`INSERT INTO "PurchaseDocument" VALUES ('doc','c','s','INVOICE','APPROVED')`);
 await db.$executeRawUnsafe(`INSERT INTO "PurchaseOrderPosting" VALUES ('o','c','doc')`);
 await db.$executeRawUnsafe(`INSERT INTO "PurchaseOrderLine" VALUES ('l','o','received','Different received product',4,0,0,0,0,0),('paid','o','received','Paid',1,1,1,0,1,0)`);
 const snapshot=async()=>JSON.stringify(await db.$queryRaw`SELECT * FROM "StoreProduct" ORDER BY "storeId"`);
 const before=await snapshot();
 await t.test('reject wrong store/company, positive prices and unposted drafts',async()=>{
  await assert.rejects(linkDispatchExchange(db,{...scope,storeId:'control'},['l']),/Δεν βρέθηκε/);
  await assert.rejects(linkDispatchExchange(db,{...scope,companyId:'other'},['l']),/Δεν βρέθηκε/);
  await assert.rejects(linkDispatchExchange(db,scope,['paid']),/μηδενικές/);
  await db.$executeRawUnsafe(`UPDATE "PurchaseOrder" SET "supplierId"='wrong'`);await assert.rejects(linkDispatchExchange(db,scope,['l']),/μηδενικές/);
  await db.$executeRawUnsafe(`UPDATE "PurchaseOrder" SET "supplierId"='supplier',"status"='NEW'`);await assert.rejects(linkDispatchExchange(db,scope,['l']),/μηδενικές/);
  await db.$executeRawUnsafe(`UPDATE "PurchaseOrder" SET "status"='INVOICED'`);
  await db.$executeRawUnsafe(`INSERT INTO "StoreOperatorAudit" VALUES ('c','s','INVOICE_STOCK_LINES_EXCLUDED','{"orderId":"o","reopenVersion":0,"excludedStockLineIds":["l"]}'::jsonb)`);await assert.rejects(linkDispatchExchange(db,scope,['l']),/μηδενικές/);await db.$executeRawUnsafe(`DELETE FROM "StoreOperatorAudit"`);
 });
 await t.test('different products link once without changing stock or invoice',async()=>{
  assert.equal((await linkDispatchExchange(db,scope,['l'])).stockChanged,false);assert.equal((await linkDispatchExchange(db,scope,['l'])).idempotent,true);
  await assert.rejects(linkDispatchExchange(db,{...scope,noteId:'n2'},['l']),/ήδη συνδεθεί|μηδενικές/);
  const view=await readDispatchExchange(db,scope);assert.equal(view.outgoing.length,2);assert.equal(view.received[0].productId,'received');assert.equal(view.received[0].requiresReview,false);assert.equal(await snapshot(),before);
  await db.$executeRawUnsafe(`UPDATE "PurchaseOrder" SET "reopenVersion"=1`);assert.equal((await readDispatchExchange(db,scope)).received[0].requiresReview,true);
 });
 await t.test('absent/sandbox/mismatched provider refuses all stock writes',async()=>{
  await assert.rejects(postDispatchStock(db,scope),/πραγματικός πάροχος/);
  const proof={verified:true,environment:'SANDBOX',externalCall:true,...scope,reference:'mark'};
  await assert.rejects(postDispatchStock(db,scope,{verifyProvider:async()=>proof}),/Δεν επιβεβαιώθηκε/);
  await assert.rejects(postDispatchStock(db,scope,{verifyProvider:async()=>({...proof,environment:'PRODUCTION',noteId:'other'})}),/Δεν επιβεβαιώθηκε/);
  assert.equal(await snapshot(),before);assert.equal((await db.$queryRaw`SELECT * FROM "StockMovement"`).length,0);
 });
 const verifier=async({note})=>({verified:true,environment:'PRODUCTION',externalCall:true,companyId:note.companyId,storeId:note.storeId,noteId:note.id,reference:'synthetic-internal-proof'});
 await t.test('unit mismatch refuses subtraction',async()=>{await db.$executeRawUnsafe(`UPDATE "DispatchNoteLine" SET "unit"='KG' WHERE "id"='d1'`);await assert.rejects(postDispatchStock(db,scope,{verifyProvider:verifier}),/μονάδες/);assert.equal(await snapshot(),before);await db.$executeRawUnsafe(`UPDATE "DispatchNoteLine" SET "unit"='PIECE' WHERE "id"='d1'`)});
 await t.test('atomic aggregated subtraction and concurrent replay create one movement',async()=>{
  const result=await Promise.all([postDispatchStock(db,scope,{verifyProvider:verifier}),postDispatchStock(db,scope,{verifyProvider:verifier})]);assert.equal(result.filter(r=>r.stockChanged).length,1);
  const stock=await db.$queryRaw`SELECT "currentStock" FROM "StoreProduct" WHERE "storeId"='s'`;assert.equal(Number(stock[0].currentStock),7);
  const movements=await db.$queryRaw`SELECT * FROM "StockMovement"`;assert.equal(movements.length,1);assert.equal(Number(movements[0].quantity),-3);
  assert.equal(Number((await db.$queryRaw`SELECT "currentStock" FROM "StoreProduct" WHERE "storeId"='control'`)[0].currentStock),50);
 });
 await t.test('insufficient stock rolls back without posting marker',async()=>{
  await db.$executeRawUnsafe(`UPDATE "DispatchNoteLine" SET "quantity"=99 WHERE "dispatchNoteId"='n2'`);
  await assert.rejects(postDispatchStock(db,{...scope,noteId:'n2'},{verifyProvider:verifier}),/Δεν επαρκεί/);assert.equal((await db.$queryRaw`SELECT * FROM "DispatchStockPosting" WHERE "noteId"='n2'`).length,0);
 });
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);await admin.$disconnect()}
});
