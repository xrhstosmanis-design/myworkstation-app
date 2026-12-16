import * as shelfLabels from '../src/services/invoice-shelf-labels.js';
import {recordSupplierPurchaseChanges} from '../src/services/purchase-cost-increase-event.js';
import {assertMeasuredPurchasePosting} from '../src/lib/assistant-measured-purchase-line.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {z} from 'zod';
import {invoiceDbFixture,invoicePackPostingFixture,isolatedInvoiceDb,installPurchaseAlertFixture} from './helpers/invoice-common-draft-fixture.js';
import * as common from '../src/lib/invoice-common-draft.js';

const scope={companyId:'c',storeId:'s',inboxId:'inbox'};
const confirmed=preview=>({posOrderId:'pos',expectedVersion:preview.version,confirmSameInvoice:true,confirmMark:preview.mark,confirmPaymentDiscrepancy:true,reason:'Compared both original files',actorId:'owner'});
async function actualHandlers(path,db,extra={}){
 const handlers={},uses=[];
 const router={use:(f)=>uses.push(f),get:()=>{},post:(p,...f)=>handlers['POST '+p]=f.at(-1),patch:(p,...f)=>handlers['PATCH '+p]=f.at(-1),delete:()=>{}};
 const deps={recordSupplierPurchaseChanges,Router:()=>router,z,crypto,prisma:db,requireCompanyModule:()=>()=>{},...common,...shelfLabels,...extra};
 const src=(await readFile(new URL(path,import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace('export default router;','return router;');
 new Function(...Object.keys(deps),src)(...Object.values(deps));
 // Real route bootstrap (the use handler). No provider calls; SQL runs solely in the transient fixture.
 for(const use of uses){let nextCalled=false;let failed;await use({}, {},err=>{nextCalled=true;failed=err});assert.ok(nextCalled);assert.ifError(failed)}
 return handlers;
}
async function invoke(handler,params,body={},operator=false){
 let result,failure,status=200;
 const user=operator?{companyId:'c',storeId:'s',id:'operator',operatorId:'operator',role:'STORE_OPERATOR',fullName:'Fixture actor',tokenType:'STORE_OPERATOR'}:
  {companyId:'c',id:'owner',role:'OWNER',fullName:'Fixture owner'};
 const req={params,body,user,...(operator?{posPurchaseOrderAccess:{canPostInvoice:true}}:{})};
 const res={json:value=>{result=value},status:value=>(status=value,res)};
 await handler(req,res,e=>failure=e);return {result,failure,status};
}


test('read-only marker ledger gate rejects restored mismatch and does not infer a result for reopen history',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await invoiceDbFixture();
 try{
  await f.seed({posLines:1});
  const preview=await common.previewInvoiceReconciliation(f.db,scope);
  await f.db.$transaction(tx=>common.reconcileInvoiceDrafts(tx,scope,confirmed(preview)));
  const {applyPackStockCorrectionInTransaction}=await invoicePackPostingFixture(f.db);
  await installPurchaseAlertFixture(f.db);
  await f.db.$executeRawUnsafe('CREATE TABLE "User" ("id" text PRIMARY KEY)');
  await f.db.$executeRawUnsafe('ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL');
  await f.db.$executeRaw`UPDATE "StoreProduct" SET "salePrice"=3 WHERE "storeId"='s'`;
  await f.db.$executeRaw`UPDATE "Product" SET "salePrice"=3.5 WHERE "id"='p'`;
  const routes=await actualHandlers('../src/routes/purchase-order-posting-guard.js',f.db,{applyPackStockCorrectionInTransaction,assertMeasuredPurchasePosting});
  const patch=routes['PATCH /:orderId'];
  const final=()=>invoke(patch,{orderId:'pos'},{status:'FINAL'});
  const invoice=()=>invoke(patch,{orderId:'pos'},{status:'INVOICED'},true);
  const correct=()=>f.db.$transaction(tx=>applyPackStockCorrectionInTransaction(tx,{orderId:'pos',companyId:'c',userId:'owner',userName:'Fixture owner',req:{user:{tokenType:'STORE_OPERATOR'}}}));
  const tableNames=['PurchaseOrder','PurchaseOrderLine','PurchaseDocument','PurchaseDocumentLine','DocumentInbox','DocumentAttachment','MyDataInboundDocument','StoreTransaction','StoreProduct','Product','StockMovement','PurchaseOrderPosting','InvoiceStockPosting','PurchaseOrderPackCorrection','InvoiceStockExclusionEmail','StoreOperatorAudit','SupplierProductLink','Store'];
  const snap=async()=>Object.fromEntries(await Promise.all(tableNames.map(async t=>[t,await f.db.$queryRawUnsafe(`SELECT row_to_json(x) AS row FROM "${t}" x ORDER BY x::text`)])));
  assert.equal((await final()).result.awaitingInvoice,true);
  const first=await invoice();assert.ifError(first.failure);assert.equal(first.result.status,'INVOICED');
  await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "status"='FINAL',"awaitingInvoice"=FALSE WHERE "id"='pos'`;
  await f.db.$executeRaw`UPDATE "PurchaseOrderLine" SET "invoiceUnit"='PACKAGE',"stockUnitsPerInvoiceUnit"=6 WHERE "id"='line-pos'`;
  await f.db.$executeRaw`DELETE FROM "PurchaseOrderPackCorrection" WHERE "orderId"='pos'`;
  assert.equal((await correct()).correctedProducts,1);
  const before=await snap(), real=before.PurchaseOrderPackCorrection[0].row.details;
  assert.equal(before.StoreProduct.find(x=>x.row.id==='stock').row.currentStock,28);
  assert.equal(before.StoreProduct.find(x=>x.row.id==='control-stock').row.currentStock,20);
  const query=await readFile(new URL('./restore-pack-marker-ledger-invariant.sql',import.meta.url),'utf8');
  const readGate=async expected=>{
    const snapshot=await snap();
    const [not,actual]=await f.db.$transaction(async tx=>{
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return tx.$queryRawUnsafe(query,'c','s',['pos','not-in-scope']);
    });
    console.log('OBSERVED',actual.preflight,JSON.stringify(actual));
    assert.equal(not.preflight,'BLOCKED_ORDER_SCOPE');
    assert.equal(actual.preflight,expected);
    assert.deepEqual(await snap(),snapshot,'read-only invariant must not alter any of 18 tables');
    return actual;
  };
  const clean=await readGate('MATCHING_GENERATION_ZERO');assert.equal(clean.expected_movements,1);assert.equal(clean.actual_movements,1);
  const movement=before.StockMovement.find(x=>x.row.movementType==='PURCHASE_PACK_CORRECTION').row;
  const altered=JSON.parse(real);altered[0].stockQty=17;altered[0].delta=14;
  await f.db.$executeRaw`UPDATE "PurchaseOrderPackCorrection" SET "details"=${JSON.stringify(altered)} WHERE "orderId"='pos'`;
  assert.equal((await readGate('BLOCKED_LEDGER')).unmatched_expected,1);
  await f.db.$executeRaw`UPDATE "PurchaseOrderPackCorrection" SET "details"=${real} WHERE "orderId"='pos'`;
  await f.db.$executeRaw`UPDATE "StockMovement" SET "quantity"=14 WHERE "id"=${movement.id}`;
  assert.equal((await readGate('BLOCKED_LEDGER')).unmatched_actual,1);
  await f.db.$executeRaw`UPDATE "StockMovement" SET "quantity"=15,"storeId"='control' WHERE "id"=${movement.id}`;
  assert.equal((await readGate('BLOCKED_LEDGER')).unmatched_actual,1);
  await f.db.$executeRaw`UPDATE "StockMovement" SET "storeId"='s' WHERE "id"=${movement.id}`;
  await f.db.$executeRaw`INSERT INTO "StockMovement"("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId") VALUES('duplicate-movement','s','p','PURCHASE_PACK_CORRECTION',15,1,'PURCHASE_ORDER','pos')`;
  assert.equal((await readGate('BLOCKED_LEDGER')).actual_movements,2);
  await f.db.$executeRaw`DELETE FROM "StockMovement" WHERE "id"='duplicate-movement'`;
  await f.db.$executeRaw`UPDATE "PurchaseOrderPackCorrection" SET "details"='[' WHERE "orderId"='pos'`;
  await readGate('BLOCKED_MARKER');
  await f.db.$executeRaw`UPDATE "PurchaseOrderPackCorrection" SET "details"=${real} WHERE "orderId"='pos'`;
  await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "reopenVersion"=1 WHERE "id"='pos'`;
  await readGate('BLOCKED_REOPEN_HISTORY');
  await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "reopenVersion"=0 WHERE "id"='pos'`;
  await readGate('MATCHING_GENERATION_ZERO');
 }finally{await f.close()}
});
