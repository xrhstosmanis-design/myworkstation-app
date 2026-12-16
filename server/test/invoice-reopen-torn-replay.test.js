import {assertMeasuredPurchasePosting} from "../src/lib/assistant-measured-purchase-line.js";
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
 const deps={recordSupplierPurchaseChanges,assertMeasuredPurchasePosting,Router:()=>router,z,crypto,prisma:db,requireCompanyModule:()=>()=>{},purchaseOrderTotalReconciliationGuard:()=>{},executeHotTableBootstrap,...common,...shelfLabels,...reopen,...extra};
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
test('same-generation replay refuses restored torn ledger while healthy replay remains read-only',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await fixture();
 try{
  await f.db.$executeRawUnsafe(`UPDATE "PurchaseOrderLine" SET "invoiceUnit"='PACKAGE',"stockUnitsPerInvoiceUnit"=6 WHERE "orderId"='pos'`);
  await f.finalize();
  const rr=await handlers('../src/routes/purchase-order-reopen.js',f.db);
  const get=()=>invoke(rr['GET /:orderId/reopen-preview'],{orderId:'pos'},{},actor,{storeId:'s'});
  const post=p=>invoke(rr['POST /:orderId/reopen'],{orderId:'pos'},confirmed(p),actor);
  const ledger=async()=>JSON.stringify(await f.db.$queryRawUnsafe(`SELECT jsonb_build_object('links',(SELECT jsonb_agg(t ORDER BY t."movementId") FROM "PurchaseOrderReopenMovement" t),'audit',(SELECT jsonb_agg(t ORDER BY t."id") FROM "PurchaseOrderReopenAudit" t),'movement',(SELECT jsonb_agg(t ORDER BY t."id") FROM "StockMovement" t),'posting',(SELECT jsonb_agg(t ORDER BY t."orderId") FROM "PurchaseOrderPosting" t),'stock',(SELECT jsonb_agg(t ORDER BY t."id") FROM "StoreProduct" t),'operatorAudit',(SELECT jsonb_agg(t ORDER BY t."id") FROM "StoreOperatorAudit" t)) AS value`));
  const preview=await get();assert.ifError(preview.failure);
  const original=await post(preview.result);assert.ifError(original.failure);
  const auditId=original.result.auditId;
  const healthy=await ledger(),preserved=await f.preserved();
  const good=await post(preview.result);assert.ifError(good.failure);assert.equal(good.result.idempotent,true);assert.equal(await ledger(),healthy);
  const [link]=await f.db.$queryRawUnsafe('SELECT * FROM "PurchaseOrderReopenMovement" WHERE "reopenId"=$1 ORDER BY "movementId" LIMIT 1',auditId);
  assert.ok(link);
  const cases=[
   ['inverse quantity changed',
    ()=>f.db.$executeRawUnsafe('UPDATE "StockMovement" SET "quantity"="quantity"+1 WHERE "id"=$1',link.reversalMovementId),
    ()=>f.db.$executeRawUnsafe('UPDATE "StockMovement" SET "quantity"="quantity"-1 WHERE "id"=$1',link.reversalMovementId)],
   ['inverse foreign store',
    ()=>f.db.$executeRawUnsafe('UPDATE "StockMovement" SET "storeId"=$2 WHERE "id"=$1',link.reversalMovementId,'control'),
    ()=>f.db.$executeRawUnsafe('UPDATE "StockMovement" SET "storeId"=$2 WHERE "id"=$1',link.reversalMovementId,'s')],
   ['missing link',
    ()=>f.db.$executeRawUnsafe('DELETE FROM "PurchaseOrderReopenMovement" WHERE "movementId"=$1',link.movementId),
    ()=>f.db.$executeRawUnsafe('INSERT INTO "PurchaseOrderReopenMovement" ("movementId","reopenId","companyId","orderId","reversalMovementId") VALUES ($1,$2,$3,$4,$5)',link.movementId,link.reopenId,link.companyId,link.orderId,link.reversalMovementId)],
   ['audit generation changed',
    ()=>f.db.$executeRawUnsafe('UPDATE "PurchaseOrderReopenAudit" SET "orderVersion"=99 WHERE "id"=$1',auditId),
    ()=>f.db.$executeRawUnsafe('UPDATE "PurchaseOrderReopenAudit" SET "orderVersion"=1 WHERE "id"=$1',auditId)]
  ];
  const outcomes=[];
  for(const [label,damage,repair] of cases){
   await damage();const before=await ledger();
   try{
    const replay=await post(preview.result);
    console.log("OBSERVED",label,"replayStatus",replay.failure?.status??replay.status,"idempotent",replay.result?.idempotent??false);
    outcomes.push([label,replay.failure?.status]);
    assert.equal(await ledger(),before,'denial must not mutate ledger');
    assert.equal(await f.preserved(),preserved,'payments/attachments/control store must not change');
   }finally{await repair()}
  }
  assert.deepEqual(outcomes,cases.map(([label])=>[label,409]));
  const repaired=await post(preview.result);assert.ifError(repaired.failure);assert.equal(repaired.result.auditId,auditId);assert.equal(repaired.result.idempotent,true);
  assert.equal(await ledger(),healthy);assert.equal(await f.stock(),10);assert.equal(await f.preserved(),preserved);
 }finally{await f.close()}
})
