import {cartonLinesAsPieces} from '../src/lib/pack-factor-guard.js';
import {installExciseAllocation} from '../../client/src/components/commerce/exciseAllocation.js';
import {installInvoiceShelfLabels} from '../../client/src/components/commerce/invoiceShelfLabels.js';
import * as shelfLabels from '../src/services/invoice-shelf-labels.js';
import {recordSupplierPurchaseChanges} from '../src/services/purchase-cost-increase-event.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import crypto from 'node:crypto';
import {z} from 'zod';
import * as common from '../src/lib/invoice-common-draft.js';
import * as reopen from '../src/services/purchase-order-reopen.js';
import {loadInvoiceAssistantSource} from '../src/lib/invoice-assistant-source.js';
import {executeHotTableBootstrap} from '../src/hot-table-schema.js';
import {invoiceDbFixture,invoicePackPostingFixture,isolatedInvoiceDb,installPurchaseAlertFixture} from './helpers/invoice-common-draft-fixture.js';
const actor={id:'owner',companyId:'c',role:'OWNER',fullName:'Isolated owner'};
const confirmed=p=>({storeId:'s',version:p.version,reason:'Accidental finalization correction',confirm:true});
async function handlers(file,db,extra={}){
 const h={},router={use(){},get:(p,...f)=>h['GET '+p]=f.at(-1),post:(p,...f)=>h['POST '+p]=f.at(-1),patch:(p,...f)=>h['PATCH '+p]=f.at(-1),delete(){}};
 const deps={cartonLinesAsPieces,recordSupplierPurchaseChanges,Router:()=>router,z,crypto,prisma:db,requireCompanyModule:()=>()=>{},purchaseOrderTotalReconciliationGuard:()=>{},executeHotTableBootstrap,...common,...shelfLabels,...reopen,...extra};
 const src=(await readFile(new URL(file,import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace('export default router;','return router;').replaceAll('export async function ','async function ');
 new Function(...Object.keys(deps),src)(...Object.values(deps));return h;
}
async function invoke(handler,params,body={},user=actor,query={}){let result,failure,status=200;const res={json:v=>(result=v,res),status:v=>(status=v,res)};await handler({params,body,user,query},res,e=>failure=e);return {result,failure,status};}
async function fixture(){
 const f=await invoiceDbFixture();await f.seed({mydata:false,posLines:1});
 await f.db.$executeRawUnsafe('DELETE FROM "MyDataInboundDocument"');
 await f.db.$executeRawUnsafe('ALTER TABLE "Product" ADD COLUMN "name" text,ADD COLUMN "sku" text');
 await f.db.$executeRawUnsafe('ALTER TABLE "StoreTransaction" ADD COLUMN "shiftId" text,ADD COLUMN "terminalId" text,ADD COLUMN "operatorId" text');
 await f.db.$executeRawUnsafe(`UPDATE "StoreTransaction" SET "shiftId"='original-shift',"terminalId"='original-terminal',"operatorId"='original-operator'`);
 await f.db.$executeRawUnsafe('CREATE TABLE "User"("id" text PRIMARY KEY,"companyId" text)');
 await f.db.$executeRawUnsafe(`INSERT INTO "User" VALUES('owner','c')`);
 await f.db.$executeRawUnsafe('CREATE TABLE "Stocktake" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"status" text)');
 await f.db.$executeRawUnsafe('CREATE TABLE "StocktakeLine" ("stocktakeId" text,"productId" text,"countedQuantity" numeric,"countedAt" timestamptz)');
 await f.db.$executeRawUnsafe('ALTER TABLE "StockMovement" ADD COLUMN "createdAt" timestamptz DEFAULT NOW()');
 await reopen.ensurePurchaseOrderReopenSchema(f.db);

 const packHandlers=await handlers('../src/routes/purchase-order-unresolved-guard.js',f.db);
 const packRoute=await invoicePackPostingFixture(f.db);const pack=packRoute.applyPackStockCorrection;
 await installPurchaseAlertFixture(f.db);
 const posting=await handlers('../src/routes/purchase-order-posting-guard.js',f.db,{applyPackStockCorrectionInTransaction:packRoute.applyPackStockCorrectionInTransaction});
 const patch=(body,user=actor)=>invoke(posting['PATCH /:orderId'],{orderId:'pos'},body,user);
 const finalize=async(version=0)=>{const r=await patch({status:'FINAL',expectedReopenVersion:version});assert.ifError(r.failure);assert.equal(r.result.awaitingInvoice,true);assert.ifError((await patch({status:'INVOICED',expectedReopenVersion:version})).failure)};
 const stock=async()=>Number((await f.db.$queryRawUnsafe(`SELECT "currentStock" FROM "StoreProduct" WHERE "id"='stock'`))[0].currentStock);
 const preserved=async()=>JSON.stringify(await f.db.$queryRawUnsafe(`SELECT jsonb_build_object('payments',(SELECT jsonb_agg(t ORDER BY t."id") FROM "StoreTransaction" t),'files',(SELECT jsonb_agg(t ORDER BY t."id") FROM "DocumentAttachment" t),'jobs',(SELECT jsonb_agg(t ORDER BY t."id") FROM "AiReaderJob" t),'control',(SELECT row_to_json(t) FROM "StoreProduct" t WHERE t."id"='control-stock')) AS value`));
 return {...f,patch,finalize,stock,preserved,pack,packHandlers};
}

test('reopen rejects unauthorized actors and malformed requests before database access',async()=>{
 const db=new Proxy({},{get(){throw new Error('Database must not be accessed')}});
 for(const role of ['SUPER_ADMIN','OWNER','ADMIN','MANAGER'])assert.doesNotThrow(()=>reopen.requireReopenActor({...actor,role},'s'));
 for(const user of [null,{...actor,role:'CASHIER'},{...actor,tokenType:'STORE_OPERATOR'},{...actor,storeId:'other'}])await assert.rejects(reopen.previewPurchaseOrderReopen(db,user,'pos','s'),e=>e.status===403);
 assert.throws(()=>reopen.reopenSchema.parse({...confirmed({version:'a'.repeat(64)}),unexpected:true}));
 assert.throws(()=>reopen.assertReopenedIdentity({reopenVersion:1,supplierId:'a',invoiceNumber:'x'},{supplierId:'b'}));
 assert.doesNotThrow(()=>reopen.assertReopenedIdentity({reopenVersion:1,supplierId:null,invoiceNumber:'x'},{supplierId:'b',invoiceNumber:'x'}));
 assert.throws(()=>reopen.assertReopenedIdentity({reopenVersion:1,supplierId:null,invoiceNumber:'x'},{supplierId:'b',invoiceNumber:'y'}));
});

test('free goods billed a token amount enter the stock without replacing the known cost',{skip:!isolatedInvoiceDb()},async()=>{
 for(const [net,vat,expected] of [[0.01,0,0.884],[3.6,0.47,0.9]]){
  const f=await fixture();try{
   await f.db.$executeRawUnsafe(`UPDATE "Product" SET "salePrice"=1.5,"costPrice"=0.884`);
   await f.db.$executeRawUnsafe(`UPDATE "PurchaseOrderLine" SET "quantity"=4,"unitCost"=${net/4},"netAmount"=${net},"vatAmount"=${vat},"grossAmount"=${net+vat}`);
   await f.db.$executeRawUnsafe(`UPDATE "PurchaseDocument" SET "totalNet"=${net},"totalVat"=${vat},"totalGross"=${net+vat}`);
   const [line]=await f.db.$queryRawUnsafe(`SELECT "productId" FROM "PurchaseOrderLine" WHERE "orderId"='pos'`),before=await f.stock();
   await f.finalize();
   const [product]=await f.db.$queryRaw`SELECT "costPrice" FROM "Product" WHERE "id"=${line.productId}`;
   assert.equal(Number(product.costPrice),expected);assert.equal(await f.stock(),before+4);
  }finally{await f.close()}
 }
});

test('an invoice older than a posted purchase, or entered only for the supplier card, keeps the known cost',{skip:!isolatedInvoiceDb()},async()=>{
 // [date of the other purchase, other status, no-stock entry, known cost, expected cost]; the entered invoice costs 0,90 per piece
 for(const [day,status,noStock,known,expected] of [['2026-12-20','INVOICED',false,1.2,1.2],['2026-10-01','INVOICED',false,1.2,0.9],['2026-12-20','NEW',false,1.2,0.9],
  ['2999-01-01','INVOICED',false,1.2,0.9],['2026-10-01','INVOICED',true,1.2,1.2],['2026-10-01','INVOICED',true,0,0.9]]){
  const f=await fixture();try{
   await f.db.$executeRawUnsafe(`UPDATE "Product" SET "salePrice"=1.5,"costPrice"=${known}`);
   await f.db.$executeRawUnsafe(`UPDATE "PurchaseOrderLine" SET "quantity"=4,"unitCost"=0.9,"netAmount"=3.6,"vatAmount"=0.47,"grossAmount"=4.07`);
   await f.db.$executeRawUnsafe(`UPDATE "PurchaseDocument" SET "documentDate"='2026-10-23',"totalNet"=3.6,"totalVat"=0.47,"totalGross"=4.07`);
   const [line]=await f.db.$queryRawUnsafe(`SELECT "id","productId" FROM "PurchaseOrderLine" WHERE "orderId"='pos'`),before=await f.stock();
   await f.db.$executeRawUnsafe(`INSERT INTO "PurchaseDocument" ("id","companyId","storeId","documentType","documentDate") VALUES('newer-doc','c','other','INVOICE','${day}')`);
   await f.db.$executeRawUnsafe(`INSERT INTO "PurchaseOrder" ("id","companyId","storeId","status","sourceDocumentId") VALUES('newer','c','other','${status}','newer-doc')`);
   await f.db.$executeRawUnsafe(`INSERT INTO "PurchaseOrderLine" ("id","orderId","productId","quantity","netAmount") VALUES('newer-line','newer','${line.productId}',1,1.2)`);
   await f.db.$executeRawUnsafe(`INSERT INTO "PurchaseOrderPosting" ("orderId","companyId","purchaseDocumentId") VALUES('newer','c','newer-doc')`);
   await f.db.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "InvoiceStockExclusionEmail" ("companyId" text,"storeId" text,"orderId" text,"reopenVersion" int,"payload" jsonb,PRIMARY KEY("companyId","storeId","orderId","reopenVersion"))');
   assert.ifError((await f.patch({status:'FINAL'})).failure);
   assert.ifError((await f.patch({status:'INVOICED',...(noStock?{excludeStockLineIds:[line.id],stockExclusionReason:'before the stocktake'}:{})})).failure);
   const [product]=await f.db.$queryRaw`SELECT "costPrice" FROM "Product" WHERE "id"=${line.productId}`;
   assert.equal(Number(product.costPrice),expected,JSON.stringify([day,status,noStock,known]));
   assert.equal(await f.stock(),before+(noStock?0:4));
   const [posted]=await f.db.$queryRawUnsafe(`SELECT "documentDate"<'2026-10-25' AS "own" FROM "PurchaseDocument" WHERE "id"='pos'`);
   assert.equal(posted.own,noStock,'only a supplier-card entry keeps the invoice date');
  }finally{await f.close()}
 }
});

test('reopening a counted purchase leaves the finalized stocktake quantities intact',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture();try{
  await f.finalize();
  const stock=await f.stock();
  await f.db.$executeRaw`INSERT INTO "Stocktake" VALUES ('count','c','s','FINALIZED')`;
  await f.db.$executeRaw`INSERT INTO "StocktakeLine"
    SELECT DISTINCT 'count',"productId",0,NOW()+INTERVAL '1 second'
    FROM "StockMovement" WHERE "storeId"='s' AND "sourceId"='pos'`;
  const preview=await reopen.previewPurchaseOrderReopen(f.db,actor,'pos','s');
  assert.ok(preview.stocktakeProtectedProducts.length>0);
  await assert.rejects(reopen.reopenPurchaseOrder(f.db,actor,'pos',confirmed(preview)),/μεταγενέστερη απογραφή/);
  assert.equal(await f.stock(),stock);
  const productId=preview.stocktakeProtectedProducts[0].productId;
  const body={...confirmed(preview),corrections:[{productId,unitCost:0.562083}]};
  await assert.rejects(reopen.correctCountedPurchaseCosts(f.db,actor,'pos',{...body,corrections:[{productId:'other',unitCost:1}]}),/καταμετρημένα είδη/);
  const snapshot=()=>f.db.$queryRaw`SELECT (SELECT jsonb_agg(to_jsonb(m) ORDER BY m."id") FROM "StockMovement" m) AS movements,(SELECT jsonb_agg(to_jsonb(d) ORDER BY d."id") FROM "PurchaseDocument" d) AS documents`;
  const before=await snapshot();
  const result=await reopen.correctCountedPurchaseCosts(f.db,actor,'pos',body);
  assert.deepEqual(result.corrections,body.corrections);
  assert.deepEqual(await snapshot(),before);
  assert.equal(await f.stock(),stock);
  await assert.rejects(reopen.correctCountedPurchaseCosts(f.db,actor,'pos',body),/νέα προεπισκόπηση/);

 }finally{await f.close()}
});

test('native FINAL and INVOICED reopen, pack inversion and corrected re-post retain same order, documents, original payment and control store',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture();try{
  await f.db.$executeRawUnsafe(`UPDATE "PurchaseOrderLine" SET "stockUnitsPerInvoiceUnit"=12 WHERE "orderId"='pos'`);
  await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "status"='FINAL' WHERE "id"='pos'`;
  assert.ifError((await f.patch({status:'FINAL',expectedReopenVersion:0})).failure);
  await f.pack({orderId:'pos',companyId:'c',userId:'owner',userName:'Isolated',expectedReopenVersion:0});
  assert.equal(await f.stock(),46);const keep=await f.preserved();
  await f.db.$executeRaw`DELETE FROM "PurchaseOrderLine" WHERE "orderId"='pos'`;
  assert.equal(await loadInvoiceAssistantSource(f.db,'c','pos'),null);
  const beforeDocs=await f.db.$queryRawUnsafe('SELECT "id","documentDate","createdByUserId" FROM "PurchaseDocument" ORDER BY "id"');
  const p=await reopen.previewPurchaseOrderReopen(f.db,actor,'pos','s');assert.equal(p.status,'FINAL');assert.equal(p.stockChanges[0].delta,-36);assert.equal(await f.stock(),46);
  const results=await Promise.all([reopen.reopenPurchaseOrder(f.db,actor,'pos',confirmed(p)),reopen.reopenPurchaseOrder(f.db,actor,'pos',confirmed(p))]);
  assert.equal(results.filter(r=>!r.idempotent).length,1);assert.equal(await f.stock(),10);assert.equal(await f.preserved(),keep);
  const source=await loadInvoiceAssistantSource(f.db,'c','pos');
  assert.equal(source.document.id,'d-pos');
  assert.equal(source.pages[0].filename,'POS.jpg');
  const stale=await f.patch({status:'FINAL'});assert.equal(stale.failure?.status,409);
  const docs=await handlers('../src/routes/commerce-invoice-draft-approval.js',f.db);const approval=await invoke(docs['POST /purchases/:documentId/approve'],{documentId:'d-pos'});assert.equal(approval.failure?.status,409);
  await f.db.$executeRaw`INSERT INTO "PurchaseOrderLine"
    ("id","orderId","productId","supplierCode","description","quantity","unitCost","netAmount","vatRate","vatAmount","grossAmount","invoiceUnit","stockUnitsPerInvoiceUnit")
    VALUES ('corrected-line','pos','p','CODE','Corrected row',2,1,2,13,.26,2.26,'PACKAGE',6)`;
  assert.ifError((await f.patch({status:'FINAL',expectedReopenVersion:1})).failure);
  const beforeDelayedPack=await f.snapshot();
  await assert.rejects(f.pack({orderId:'pos',companyId:'c',userId:'owner',userName:'Old cycle',expectedReopenVersion:0}),e=>e.status===409);
  assert.equal(await f.snapshot(),beforeDelayedPack,'a delayed old-cycle pack callback cannot mutate the new finalization');
  await f.db.$executeRaw`UPDATE "PurchaseDocument" SET "totalGross"=2.26 WHERE "id"='d-pos'`;
  assert.ifError((await f.patch({status:'INVOICED',expectedReopenVersion:1})).failure);
  assert.equal((await f.patch({status:'INVOICED',expectedReopenVersion:1})).result.idempotent,true);
  assert.equal(await f.stock(),22);assert.equal(await f.preserved(),keep);
  assert.deepEqual(await f.db.$queryRawUnsafe('SELECT "id","documentDate","createdByUserId" FROM "PurchaseDocument" ORDER BY "id"'),beforeDocs);
  await assert.rejects(reopen.reopenPurchaseOrder(f.db,actor,'pos',confirmed(p)),e=>e.status===409);
  const p2=await reopen.previewPurchaseOrderReopen(f.db,actor,'pos','s');assert.equal(p2.stockChanges[0].delta,-12);await reopen.reopenPurchaseOrder(f.db,actor,'pos',confirmed(p2));assert.equal(await f.stock(),10);
  assert.equal((await f.db.$queryRawUnsafe('SELECT COUNT(*)::int AS n FROM "PurchaseOrderReopenAudit"'))[0].n,2);
  assert.equal((await f.db.$queryRawUnsafe('SELECT COUNT(*)::int AS n FROM "PurchaseOrderReopenMovement"'))[0].n,4);
 }finally{await f.close()}
});

test('native stale stock, wrong scope, negative-stock acknowledgment and audit failure are atomic',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture();try{
  await f.finalize();const p=await reopen.previewPurchaseOrderReopen(f.db,actor,'pos','s');
  await assert.rejects(reopen.previewPurchaseOrderReopen(f.db,{...actor,companyId:'foreign'},'pos','s'),e=>e.status===404);
  await assert.rejects(reopen.previewPurchaseOrderReopen(f.db,actor,'pos','control'),e=>e.status===404);
  await f.db.$executeRawUnsafe(`UPDATE "StoreProduct" SET "currentStock"=1 WHERE "id"='stock'`);
  await assert.rejects(reopen.reopenPurchaseOrder(f.db,actor,'pos',confirmed(p)),/άλλαξε/);
  const negative=await reopen.previewPurchaseOrderReopen(f.db,actor,'pos','s');assert.equal(negative.negativeStockCount,1);
  await assert.rejects(reopen.reopenPurchaseOrder(f.db,actor,'pos',confirmed(negative)),e=>e.status===400);
  const snapshot=await f.snapshot();await f.db.$executeRawUnsafe(`ALTER TABLE "StoreOperatorAudit" ADD CONSTRAINT "reject_reopen_test" CHECK ("eventType"<>'PURCHASE_ORDER_REOPENED')`);
  await assert.rejects(reopen.reopenPurchaseOrder(f.db,actor,'pos',{...confirmed(negative),confirmNegativeStock:true}));assert.equal(await f.snapshot(),snapshot);
  assert.equal((await f.db.$queryRawUnsafe('SELECT COUNT(*)::int AS n FROM "PurchaseOrderReopenAudit"'))[0].n,0);
  await f.db.$executeRawUnsafe('ALTER TABLE "StoreOperatorAudit" DROP CONSTRAINT "reject_reopen_test"');
  await reopen.reopenPurchaseOrder(f.db,actor,'pos',{...confirmed(negative),confirmNegativeStock:true});assert.equal(await f.stock(),-2);
 }finally{await f.close()}
});

test('native approved adjustments, credit documents and corrupt movement ownership cannot be reopened',{skip:!isolatedInvoiceDb()},async()=>{
 for(const kind of ['adjustment','credit','foreign-product','missing-movement']){const f=await fixture();try{
  await f.finalize();
  if(kind==='adjustment'){await f.db.$executeRawUnsafe('CREATE TABLE "PurchaseDocumentAdjustment"("id" text,"companyId" text,"purchaseDocumentId" text,"status" text)');await f.db.$executeRawUnsafe(`INSERT INTO "PurchaseDocumentAdjustment" VALUES('adjustment','c','pos','APPROVED')`)}
  if(kind==='missing-movement')await f.db.$executeRawUnsafe(`DELETE FROM "StockMovement" WHERE "sourceId"='pos'`);
  if(kind==='credit')await f.db.$executeRawUnsafe(`UPDATE "PurchaseDocument" SET "documentType"='CREDIT_NOTE' WHERE "id"='pos'`);
  if(kind==='foreign-product')await f.db.$executeRawUnsafe(`UPDATE "Product" SET "companyId"='foreign' WHERE "id"='p'`);
  const before=await f.snapshot();await assert.rejects(reopen.previewPurchaseOrderReopen(f.db,actor,'pos','s'),e=>e.status===409);assert.equal(await f.snapshot(),before);
 }finally{await f.close()}}
});

test('native registered HTTP reopen routes enforce actor/scope and perform one confirmed transition',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture();let server;try{
  await f.finalize();const {default:express,Router}=await import('express');const src=(await readFile(new URL('../src/routes/purchase-order-reopen.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace('export default router;','return router;').replaceAll('export async function ','async function ');
  const router=new Function('Router','prisma','previewPurchaseOrderReopen','previewPurchaseOrderCancel','reopenPurchaseOrder','cancelPurchaseOrder',src)(Router,f.db,reopen.previewPurchaseOrderReopen,reopen.previewPurchaseOrderCancel,reopen.reopenPurchaseOrder,reopen.cancelPurchaseOrder);
  const app=express();app.use(express.json());app.use((req,res,next)=>{req.user=req.headers['x-fixture-role']==='operator'?{...actor,tokenType:'STORE_OPERATOR'}:actor;next()});app.use('/api/purchase-orders',router);app.use((err,req,res,next)=>res.status(err.status||400).json({error:err.message}));
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const url=`http://127.0.0.1:${server.address().port}/api/purchase-orders/pos`;
  const denied=await fetch(url+'/reopen-preview?storeId=s',{headers:{'x-fixture-role':'operator'}});assert.equal(denied.status,403);
  assert.equal((await fetch(url+'/reopen-preview?storeId=control')).status,404);
  const response=await fetch(url+'/reopen-preview?storeId=s');assert.equal(response.status,200);const p=await response.json();assert.equal(await f.stock(),13);
  const opened=await fetch(url+'/reopen',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(confirmed(p))});assert.equal(opened.status,200);assert.equal((await opened.json()).status,'NEW');assert.equal(await f.stock(),10);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await f.close()}
});

test('native actual inventory ledger SQL reconciles full reopened history without synthetic double subtraction or false duplicate cycles',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture();try{
  await f.db.$executeRawUnsafe('ALTER TABLE "User" ADD COLUMN "fullName" text');
  for(const [name,columns] of Object.entries({Sale:'"id" text,"companyId" text,"storeId" text,"status" text,"source" text',SaleLine:'"id" text,"saleId" text,"productId" text,"quantity" numeric',OnlineOrder:'"id" text,"companyId" text,"storeId" text,"status" text',OnlineOrderLine:'"id" text,"orderId" text,"productId" text,"quantity" numeric',PreparationRecipeLine:'"companyId" text,"productId" text,"automatic" boolean,"ingredientProductId" text,"quantity" numeric'}))await f.db.$executeRawUnsafe(`CREATE TABLE "${name}"(${columns})`);
  await f.db.$executeRawUnsafe(`INSERT INTO "StockMovement"("id","storeId","productId","movementType","quantity","sourceType","sourceId") VALUES('opening','s','p','OPENING',10,'INITIAL','initial')`);
  const source=await readFile(new URL('../src/routes/inventory-product-ledger.js',import.meta.url),'utf8'),queries=[...source.matchAll(/prisma\.\$queryRaw`([\s\S]*?)`/g)].map(m=>m[1]);
  const sql=fragment=>new Function('prisma','companyId','storeId','productId','from','to','return prisma.$queryRaw`'+fragment+'`;')(f.db,'c','s','p',new Date('2000-01-01'),new Date('2100-01-01'));
  const verify=async(expected)=>{const totals=await sql(queries.find(q=>q.includes('AS "ledgerStock"')));assert.equal(Number(totals[0].ledgerStock),expected);assert.equal(await f.stock(),expected);
   const manual=await sql(queries.find(q=>q.includes('FROM "StockMovement" sm LEFT JOIN'))),purchases=await sql(queries.find(q=>q.includes("'PURCHASE'::text")));assert.equal([...manual,...purchases].reduce((sum,m)=>sum+Number(m.quantity),0),expected);
   assert.deepEqual(await sql(queries.find(q=>q.includes('HAVING COUNT(*)>1'))),[]);
  };
  await f.db.$executeRawUnsafe(`UPDATE "PurchaseOrderLine" SET "stockUnitsPerInvoiceUnit"=2 WHERE "orderId"='pos'`);
  for(let cycle=0;cycle<2;cycle++){await f.finalize(cycle);await verify(16);const preview=await reopen.previewPurchaseOrderReopen(f.db,actor,'pos','s');await reopen.reopenPurchaseOrder(f.db,actor,'pos',confirmed(preview));await verify(10)}
  assert.equal((await f.db.$queryRawUnsafe('SELECT COUNT(*)::int AS n FROM "StockMovement"'))[0].n,9);
 }finally{await f.close()}
});

test('POS review preserves stock and payment until authorized invoicing, including a return to draft',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture();try{
  const before=await f.snapshot(), preserved=await f.preserved();
  const submitted=await f.patch({status:'FINAL'});
  assert.ifError(submitted.failure);
  assert.equal(submitted.result.awaitingInvoice,true);
  assert.equal(await f.snapshot(),before);
  const operator={...actor,tokenType:'STORE_OPERATOR',storeId:'s'};
  assert.equal((await f.patch({status:'INVOICED'},operator)).status,403);
  const docs=await handlers('../src/routes/commerce-invoice-draft-approval.js',f.db);
  const alternate=await invoke(docs['POST /purchases/:documentId/approve'],{documentId:'d-pos'});
  assert.equal(alternate.failure?.status,409);
  assert.ifError((await f.patch({status:'NEW',returnForCorrection:true})).failure);
  assert.equal((await loadInvoiceAssistantSource(f.db,'c','pos')).pages[0].filename,'POS.jpg');
  await f.db.$executeRaw`UPDATE "PurchaseOrderLine" SET "stockUnitsPerInvoiceUnit"=12 WHERE "orderId"='pos'`;
  assert.ifError((await f.patch({status:'FINAL'})).failure);
  assert.equal(await f.snapshot(),before);
  await f.db.$executeRaw`ALTER TABLE "StockMovement" ADD CONSTRAINT "simulated_pack_failure" CHECK ("movementType"<>'PURCHASE_PACK_CORRECTION')`;
  assert.ok((await f.patch({status:'INVOICED'})).failure);
  assert.equal(await f.snapshot(),before,'a pack write failure rolls back the entire invoicing');
  assert.equal((await f.db.$queryRaw`SELECT "awaitingInvoice" FROM "PurchaseOrder" WHERE "id"='pos'`)[0].awaitingInvoice,true);
  await f.db.$executeRaw`ALTER TABLE "StockMovement" DROP CONSTRAINT "simulated_pack_failure"`;
  const results=await Promise.all([f.patch({status:'INVOICED'}),f.patch({status:'INVOICED'})]);
  for(const result of results){assert.ifError(result.failure);assert.equal(result.result.status,'INVOICED');}
  assert.equal(results.filter(result=>result.result.idempotent).length,1);
  assert.equal(await f.stock(),46);
  assert.equal(await f.preserved(),preserved);
 }finally{await f.close()}
});

test('summarizeReopenLines produces a bounded per-line audit without unknown fields',()=>{
 const out=reopen.summarizeReopenLines([{id:'l1',productId:'p',quantity:'2',secret:'x',description:'a'.repeat(300)},{id:'l2'}],1);
 assert.equal(out.lineCount,2);assert.equal(out.truncated,true);assert.equal(out.lines.length,1);
 assert.equal(out.lines[0].secret,undefined);assert.equal(out.lines[0].description.length,200);
 assert.deepEqual(reopen.summarizeReopenLines(null),{lineCount:0,truncated:false,lines:[]});
});

test('reopen preview exposes the bounded line audit without changing the version or payment flags',()=>{
 const data={order:{id:'o',storeId:'s',invoiceNumber:'A1',status:'INVOICED',reopenVersion:0},version:'v',stockChanges:[{after:1}],document:{totalGross:'10'},snapshot:{payments:[],lines:[{id:'l1',productId:'p',quantity:'2',secret:'x'}]}};
 const p=reopen.preview(data);
 assert.equal(p.version,'v');assert.equal(p.paymentChanged,false);assert.equal(p.lineAudit.lineCount,1);
 assert.deepEqual(p.lineAudit.lines[0],{id:'l1',productId:'p',quantity:'2'});
});

test('cancel rejects unauthorized actors and malformed requests before database access',async()=>{
 const db=new Proxy({},{get(){throw new Error('Database must not be accessed')}});
 for(const user of [null,{...actor,role:'CASHIER'},{...actor,tokenType:'STORE_OPERATOR'},{...actor,storeId:'other'}])await assert.rejects(reopen.cancelPurchaseOrder(db,user,'pos',confirmed({version:'a'.repeat(64)})),e=>e.status===403);
 await assert.rejects(reopen.cancelPurchaseOrder(db,actor,'pos',{...confirmed({version:'a'.repeat(64)}),confirm:false}));
 await assert.rejects(reopen.cancelPurchaseOrder(db,actor,'pos',{...confirmed({version:'a'.repeat(64)}),reason:'no'}));
});

test('native cancel of a posted purchase reverses stock once, is idempotent, is terminal and preserves payments, photos and the control store',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture();try{
  await f.finalize();assert.equal(await f.stock(),13);const keep=await f.preserved();
  const p=await reopen.previewPurchaseOrderReopen(f.db,actor,'pos','s');
  await assert.rejects(reopen.cancelPurchaseOrder(f.db,{...actor,companyId:'foreign'},'pos',confirmed(p)),e=>e.status===404);
  await assert.rejects(reopen.cancelPurchaseOrder(f.db,actor,'pos',{...confirmed(p),storeId:'control'}),e=>e.status===404);
  assert.equal(await f.stock(),13);
  const results=await Promise.all([reopen.cancelPurchaseOrder(f.db,actor,'pos',confirmed(p)),reopen.cancelPurchaseOrder(f.db,actor,'pos',confirmed(p))]);
  assert.equal(results.filter(r=>!r.idempotent).length,1);assert.ok(results.every(r=>r.status==='CANCELLED'));
  assert.equal(await f.stock(),10);assert.equal(await f.preserved(),keep);
  const [order]=await f.db.$queryRawUnsafe(`SELECT "status" FROM "PurchaseOrder" WHERE "id"='pos'`);assert.equal(order.status,'CANCELLED');
  assert.deepEqual((await f.db.$queryRawUnsafe(`SELECT "status" FROM "PurchaseDocument" WHERE "sourceType"='PURCHASE_ORDER' AND "status" IN ('APPROVED','CANCELLED','REOPENED')`)).map(d=>d.status),['CANCELLED']);
  assert.equal((await f.db.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "StoreOperatorAudit" WHERE "eventType"='PURCHASE_ORDER_CANCELLED'`))[0].n,1);
  assert.equal((await f.db.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "StoreOperatorAudit" WHERE "eventType"='PURCHASE_ORDER_REOPENED'`))[0].n,0);
  // Replay of the same confirmed request stays idempotent; terminal state cannot be reopened, edited, re-finalized or cancelled again.
  assert.equal((await reopen.cancelPurchaseOrder(f.db,actor,'pos',confirmed(p))).idempotent,true);
  await assert.rejects(reopen.reopenPurchaseOrder(f.db,actor,'pos',confirmed(p)),e=>e.status===409);
  await assert.rejects(reopen.previewPurchaseOrderReopen(f.db,actor,'pos','s'),e=>e.status===409);
  const [cancelled]=await f.db.$queryRawUnsafe('SELECT "supplierId","invoiceNumber","reopenVersion" FROM "PurchaseOrder" WHERE "id"=\'pos\'');
  for(const status of ['FINAL','INVOICED']){
   const attempt=await f.patch({status,expectedReopenVersion:Number(cancelled.reopenVersion),supplierId:cancelled.supplierId,invoiceNumber:cancelled.invoiceNumber});
   assert.equal(attempt.failure?.status,409,'cancelled purchase must reject privileged '+status+' even with correct version and identity');
  }
  assert.equal(await f.stock(),10);
 }finally{await f.close()}
});

test('cancelled purchases cannot use the normal purchase-order editor',async()=>{
 const source=await readFile(new URL('../src/routes/purchase-orders.js',import.meta.url),'utf8');
 const fnSource=source.match(/^function editable\(found\)\{[^\n]+/m)?.[0];
 assert.ok(fnSource,'real purchase editor guard must be present');
 const editable=new Function(fnSource+';return editable;')();
 assert.throws(()=>editable({status:'CANCELLED'}),e=>e.status===409);
 assert.doesNotThrow(()=>editable({status:'NEW',awaitingInvoice:false}));
});


test('synthetic full-stack BackOffice cancellation uses isolated HTTP and PostgreSQL without touching live records',{skip:!isolatedInvoiceDb(),timeout:60000},async()=>{
 const f=await fixture();let server,dom;
 try{
  await f.finalize();
  assert.equal(await f.stock(),13);
  const originalEvidence=await f.preserved();
  const {default:express,Router}=await import('express');
  const routeSource=(await readFile(new URL('../src/routes/purchase-order-reopen.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace('export default router;','return router;');
  const router=new Function('Router','prisma','previewPurchaseOrderReopen','previewPurchaseOrderCancel','reopenPurchaseOrder','cancelPurchaseOrder',routeSource)(Router,f.db,reopen.previewPurchaseOrderReopen,reopen.previewPurchaseOrderCancel,reopen.reopenPurchaseOrder,reopen.cancelPurchaseOrder);
  const app=express();app.use(express.json());
  app.use((req,res,next)=>{
   const role=req.headers['x-fixture-actor'];
   req.user=role==='operator'?{...actor,tokenType:'STORE_OPERATOR'}:role==='other-store'?{...actor,storeId:'control'}:role==='other-company'?{...actor,companyId:'foreign'}:{...actor,role:'MANAGER'};
   next();
  });
  app.use('/api/purchase-orders',router);
  app.use((err,req,res,next)=>res.status(err.status||400).json({error:err.message}));
  server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const endpoint=origin+'/api/purchase-orders/pos';
  const previewResponse=await fetch(endpoint+'/reopen-preview?storeId=s');
  assert.equal(previewResponse.status,200);
  const preview=await previewResponse.json();
  assert.equal(preview.status,'INVOICED');
  assert.equal(preview.lineAudit.lineCount,1);
  assert.equal(preview.paymentCount,1);
  assert.equal(preview.sourceFilesPreserved,true);
  assert.equal(preview.stockChanges.length,1);
  assert.equal(preview.stockChanges[0].delta,-3);
  assert.equal(await f.stock(),13);
  assert.equal(await f.preserved(),originalEvidence);

  const post=async(body,role='manager')=>fetch(endpoint+'/cancel',{method:'POST',headers:{'Content-Type':'application/json','x-fixture-actor':role},body:JSON.stringify(body)});
  assert.equal((await post({...confirmed(preview),version:'0'.repeat(64)})).status,409);
  assert.equal((await post({...confirmed(preview),confirm:false})).status,400);
  assert.equal((await post(confirmed(preview),'operator')).status,403);
  assert.equal((await post(confirmed(preview),'other-store')).status,403);
  assert.equal((await post(confirmed(preview),'other-company')).status,404);
  assert.equal(await f.stock(),13,'denied/stale requests cannot reverse inventory');
  assert.equal(await f.preserved(),originalEvidence,'denied/stale requests cannot alter original financial evidence');
  assert.equal((await f.db.$queryRawUnsafe('SELECT COUNT(*)::int AS n FROM "PurchaseOrderReopenAudit"'))[0].n,0);

  const {JSDOM}=await import('jsdom');
  dom=new JSDOM('<div id="root"></div><div id="parent"></div>',{url:'https://fixture.invalid'});
  const doc=dom.window.document,root=doc.querySelector('#root'),parent=doc.querySelector('#parent');
  dom.window.localStorage.setItem('user',JSON.stringify({role:'MANAGER'}));
  const clientSource=(await readFile(new URL('../../client/src/components/commerce/installPurchaseOrdersSuite.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace(/export /g,'');
  let posts=0,resolvePost;const done=new Promise(resolve=>resolvePost=resolve);
  const clientFetch=async(path,options={})=>{
   if(options.method==='POST')posts++;
   const response=await fetch(origin+path,{...options,headers:{...(options.headers||{}),'x-fixture-actor':'manager'}});
   if(options.method==='POST')resolvePost(response.status);
   return response;
  };
  const showCancel=new Function('installExciseAllocation','installInvoiceShelfLabels','document','window','localStorage','fetch','greeceDateInput','installInvoiceProductMatcher',clientSource+';return showCancel;')(installExciseAllocation,installInvoiceShelfLabels,doc,dom.window,dom.window.localStorage,clientFetch,()=> '2026-10-18',()=>{});
  let refreshes=0;
  await showCancel(root,parent,{id:'pos',storeId:'s',status:'INVOICED',awaitingInvoice:false},()=>refreshes++,()=>true);
  const form=doc.querySelector('[data-cancel-form]');
  assert.ok(form,'manager must see confirmation form');
  assert.equal(form.querySelectorAll('[data-reopen-line-audit] tbody tr').length,1);
  assert.equal(posts,0,'preview must remain read-only');
  form.elements.reason.value='Synthetic test-only duplicate invoice cancellation';
  form.elements.confirm.checked=true;
  form.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  form.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
  assert.equal(await done,200,'the BackOffice form must call the actual cancellation HTTP route');
  assert.equal(posts,1,'double-submission must not create another cancellation');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(await f.stock(),10,'three posted stock units must be reversed exactly once');
  assert.equal(await f.preserved(),originalEvidence,'original payment, attachments, jobs and control store must be identical');
  const [order]=await f.db.$queryRawUnsafe('SELECT "status" FROM "PurchaseOrder" WHERE "id"=$1','pos');
  assert.equal(order.status,'CANCELLED');
  const [document]=await f.db.$queryRawUnsafe('SELECT "status" FROM "PurchaseDocument" WHERE "id"=$1','pos');
  assert.equal(document.status,'CANCELLED','the approved purchase projection must be cancelled');
  const [originalDraft]=await f.db.$queryRawUnsafe('SELECT "status" FROM "PurchaseDocument" WHERE "id"=$1','d-pos');
  assert.equal(originalDraft.status,'DRAFT','the original POS source document must remain preserved');
  const [links]=await f.db.$queryRawUnsafe('SELECT COUNT(*)::int AS n FROM "PurchaseOrderReopenMovement"');
  assert.equal(links.n,1,'one inverse stock movement must be linked to one audit');
  const audits=await f.db.$queryRawUnsafe('SELECT "details" FROM "StoreOperatorAudit" WHERE "eventType"=$1','PURCHASE_ORDER_CANCELLED');
  assert.equal(audits.length,1,'one cancellation audit must be written');
  assert.equal(audits[0].details.before,'INVOICED');
  assert.equal(audits[0].details.after,'CANCELLED');
  assert.equal(audits[0].details.lineAudit.lineCount,1);
  const duplicate=await post(confirmed(preview));
  assert.equal(duplicate.status,200);
  assert.equal((await duplicate.json()).idempotent,true);
  assert.equal(await f.stock(),10,'duplicate confirmation must not reverse stock twice');
  assert.equal((await f.db.$queryRawUnsafe('SELECT COUNT(*)::int AS n FROM "PurchaseOrderReopenMovement"'))[0].n,1);
  assert.equal((await fetch(endpoint+'/reopen-preview?storeId=s')).status,409,'cancelled invoice must be terminal');
  assert.equal(await f.preserved(),originalEvidence);
 }finally{
  if(dom)dom.window.close();
  if(server)await new Promise(resolve=>server.close(resolve));
  await f.close();
 }
});

test('native personal manager cancellation requires a live store grant and audits exactly one reversal',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture();
 let server;
 try{
  await f.finalize();
  const {enforceBackofficeStaff}=await import('../src/services/backoffice-staff-access.js');
  const {ensureBackofficeStaffSchema}=await import('../src/backoffice-staff-bootstrap.js');
  for(const sql of [
   'CREATE TABLE "Company" ("id" text PRIMARY KEY,"name" text NOT NULL,"active" boolean DEFAULT true,"licenseStatus" text DEFAULT \'ACTIVE\',"subscriptionEndsAt" timestamptz)',
   'CREATE TABLE "CompanyModule" ("id" text PRIMARY KEY,"companyId" text,"moduleKey" text,"active" boolean DEFAULT true,"startsAt" timestamptz,"endsAt" timestamptz)',
   'CREATE TABLE "StorePaidModule" ("storeId" text,"moduleKey" text,"active" boolean,"startsAt" timestamptz,"endsAt" timestamptz)',
   'ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "active" boolean DEFAULT true',
   'ALTER TABLE "User" ADD COLUMN "fullName" text,ADD COLUMN "email" text,ADD COLUMN "role" text,ADD COLUMN "sessionVersion" integer DEFAULT 0,ADD COLUMN "mustChangePassword" boolean DEFAULT false',
   'CREATE TABLE "UserSession" ("id" text PRIMARY KEY,"userId" text,"expiresAt" timestamptz,"revokedAt" timestamptz)',
  ])await f.db.$executeRawUnsafe(sql);
  await f.db.$executeRaw`INSERT INTO "Company" ("id","name") VALUES ('c','Company fixture'),('foreign-company','Foreign company fixture')`;
  await f.db.$executeRaw`INSERT INTO "CompanyModule" ("id","companyId","moduleKey") VALUES ('docs','c','DOCUMENTS'),('stock','c','INVENTORY')`;
  await f.db.$executeRaw`INSERT INTO "Store" ("id","companyId","name") VALUES ('foreign-store','foreign-company','Foreign store fixture')`;
  await f.db.$executeRaw`INSERT INTO "PurchaseOrder" ("id","companyId","storeId","status") VALUES ('control-order','c','control','INVOICED'),('foreign-order','foreign-company','foreign-store','INVOICED')`;
  await f.db.$executeRaw`INSERT INTO "User" ("id","companyId","fullName","email","role") VALUES ('personal','c','Synthetic personal manager','personal@isolated.invalid','EMPLOYEE')`;
  await f.db.$executeRaw`INSERT INTO "UserSession" ("id","userId","expiresAt") VALUES ('session-personal','personal',NOW()+INTERVAL '1 hour')`;
  await ensureBackofficeStaffSchema(f.db);
  await f.db.$executeRaw`INSERT INTO "BackofficeStaffAccount" ("userId","companyId","username","pinHash") VALUES ('personal','c','personal.fixture','fixture')`;
  await f.db.$executeRaw`INSERT INTO "BackofficeStaffGrant" ("userId","companyId","storeId","profile","capabilities") VALUES ('personal','c','s','MANAGER','["invoices.read","invoices.reopen"]'::jsonb)`;
  const grant=capabilities=>f.db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"=${JSON.stringify(capabilities)}::jsonb WHERE "userId"='personal' AND "storeId"='s'`;
  const personal={id:'personal',companyId:'c',fullName:'Synthetic personal manager',role:'EMPLOYEE',tokenType:'BACKOFFICE_USER',staffAccess:true,sessionId:'session-personal',sessionVersion:0};
  const {default:express,Router}=await import('express');
  const source=(await readFile(new URL('../src/routes/purchase-order-reopen.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace('export default router;','return router;');
  const router=new Function('Router','prisma','previewPurchaseOrderReopen','previewPurchaseOrderCancel','reopenPurchaseOrder','cancelPurchaseOrder',source)(Router,f.db,reopen.previewPurchaseOrderReopen,reopen.previewPurchaseOrderCancel,reopen.reopenPurchaseOrder,reopen.cancelPurchaseOrder);
  const app=express();
  app.use(express.json());
  app.use(async(req,res,next)=>{
   req.user=personal;
   try{await enforceBackofficeStaff(f.db,req,res);next()}catch(error){next(error)}
  });
  app.use('/api/purchase-orders',router);
  app.use((error,_req,res,_next)=>res.status(error.status||400).json({error:error.message}));
  server=await new Promise(resolve=>{const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));});
  const send=(path,storeId='s',body)=>fetch(`http://127.0.0.1:${server.address().port}/api/purchase-orders/${path}`,{
   headers:{'x-backoffice-store-id':storeId,'content-type':'application/json'},
   ...(body?{method:'POST',body:JSON.stringify(body)}:{}),
  });
  const preserved=await f.preserved();
  assert.equal(await f.stock(),13);
  assert.equal((await send('pos/cancel-preview?storeId=s')).status,403);
  assert.equal((await send('pos/cancel','s',confirmed({version:'0'.repeat(64)}))).status,403);
  await grant(['invoices.read','invoices.cancel']);
  assert.equal((await send('pos/reopen-preview?storeId=s')).status,403);
  assert.equal((await send('pos/cancel-preview?storeId=control','control')).status,403);
  for(const orderId of ['control-order','foreign-order']){
   assert.equal((await send(orderId+'/cancel-preview?storeId=s')).status,404);
   assert.equal((await send(orderId+'/cancel','s',confirmed({version:'0'.repeat(64)}))).status,404);
  }
  const previewResponse=await send('pos/cancel-preview?storeId=s');
  assert.equal(previewResponse.status,200);
  const preview=await previewResponse.json();
  assert.equal(preview.stockChanges[0].delta,-3);
  await grant(['invoices.read']);
  assert.equal((await send('pos/cancel','s',confirmed(preview))).status,403);
  assert.equal(await f.stock(),13);
  assert.deepEqual(await f.db.$queryRaw`SELECT "actorId" FROM "PurchaseOrderReopenAudit"`,[]);
  await grant(['invoices.read','invoices.cancel']);
  const confirmedCancel=await send('pos/cancel','s',confirmed(preview));
  assert.equal(confirmedCancel.status,200);
  assert.equal((await confirmedCancel.json()).status,'CANCELLED');
  assert.equal((await (await send('pos/cancel','s',confirmed(preview))).json()).idempotent,true);
  assert.equal(await f.stock(),10);
  assert.equal(await f.preserved(),preserved);
  assert.deepEqual(await f.db.$queryRaw`SELECT "actorId","actorRole" FROM "PurchaseOrderReopenAudit"`,[{actorId:'personal',actorRole:'EMPLOYEE'}]);
  assert.deepEqual(await f.db.$queryRaw`SELECT "actorId" FROM "StoreOperatorAudit" WHERE "eventType"='PURCHASE_ORDER_CANCELLED'`,[{actorId:'personal'}]);
  assert.deepEqual(await f.db.$queryRaw`SELECT COUNT(*)::int AS count FROM "PurchaseOrderReopenMovement"`,[{count:1}]);
  await f.db.$executeRaw`UPDATE "UserSession" SET "revokedAt"=NOW() WHERE "id"='session-personal'`;
  assert.equal((await send('pos/cancel','s',confirmed(preview))).status,401);
 }finally{
  if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  await f.close();
 }
});

test('a purchase cancelled by mistake returns to the drafts once, without stock movement, and can be posted again',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture();try{
  await f.finalize();assert.equal(await f.stock(),13);
  const restore=(user=actor,body={storeId:'s',confirm:true})=>reopen.restoreCancelledPurchaseOrder(f.db,user,'pos',body);
  const movements=async()=>(await f.db.$queryRawUnsafe('SELECT COUNT(*)::int AS n FROM "StockMovement"'))[0].n;
  await assert.rejects(restore(),e=>e.status===409,'a posted purchase is not restored');
  const p=await reopen.previewPurchaseOrderCancel(f.db,actor,'pos','s');
  await reopen.cancelPurchaseOrder(f.db,actor,'pos',confirmed(p));
  assert.equal(await f.stock(),10);const keep=await f.preserved(),before=await movements();
  const lines=JSON.stringify(await f.db.$queryRawUnsafe(`SELECT * FROM "PurchaseOrderLine" WHERE "orderId"='pos' ORDER BY "id"`));
  for(const user of [{...actor,role:'CASHIER'},{...actor,tokenType:'STORE_OPERATOR'},{...actor,storeId:'other'}])await assert.rejects(restore(user),e=>e.status===403);
  await assert.rejects(restore({...actor,companyId:'foreign'}),e=>e.status===404);
  await assert.rejects(restore(actor,{storeId:'s'}));
  // The same invoice was entered again in the meantime: the old one stays cancelled.
  await f.db.$executeRawUnsafe(`INSERT INTO "PurchaseOrder" SELECT (jsonb_populate_record(o,'{"id":"again","status":"NEW","sourceDocumentId":null,"sourceType":null}'::jsonb)).* FROM "PurchaseOrder" o WHERE o."id"='pos'`);
  await assert.rejects(restore(),e=>e.status===409&&/ξαναπεραστεί/.test(e.message));
  await f.db.$executeRawUnsafe(`DELETE FROM "PurchaseOrder" WHERE "id"='again'`);
  const results=await Promise.all([restore(),restore()]);
  assert.equal(results.filter(r=>!r.idempotent).length,1);assert.ok(results.every(r=>r.status==='NEW'));
  assert.equal(await f.stock(),10);assert.equal(await movements(),before);assert.equal(await f.preserved(),keep);
  assert.equal(JSON.stringify(await f.db.$queryRawUnsafe(`SELECT * FROM "PurchaseOrderLine" WHERE "orderId"='pos' ORDER BY "id"`)),lines);
  assert.equal((await f.db.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "StoreOperatorAudit" WHERE "eventType"='PURCHASE_ORDER_CANCEL_RESTORED'`))[0].n,1);
  const [order]=await f.db.$queryRawUnsafe(`SELECT "status","reopenVersion" FROM "PurchaseOrder" WHERE "id"='pos'`);assert.equal(order.status,'NEW');
  await assert.rejects(reopen.cancelPurchaseOrder(f.db,actor,'pos',confirmed(p)),e=>e.status===409);
  await f.finalize(Number(order.reopenVersion));assert.equal(await f.stock(),13);
  assert.deepEqual((await f.db.$queryRawUnsafe(`SELECT "status" FROM "PurchaseDocument" WHERE "id"='pos'`)).map(d=>d.status),['APPROVED']);
 }finally{await f.close()}
});
