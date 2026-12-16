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


for(const stage of ['WRONG_STORE','MISSING_DOCUMENT','WRONG_ORDER','FOREIGN_COMPANY','DIRECT_WRONG_STORE','REPLAY_WRONG_ORDER','INVOICED_REPLAY_MISSING'])test('restored posting must reference its scoped backing document: '+stage,{skip:!isolatedInvoiceDb()},async()=>{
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
  const review=await final();assert.ifError(review.failure);assert.equal(review.result.awaitingInvoice,true);
  const first=await invoice();assert.ifError(first.failure);assert.equal(first.result.status,'INVOICED');
  // Model an isolated restored legacy order with printed document plus durable posting.
  // Existing real handler generated its exact backing document. For direct pack cases,
  // set FINAL and remove marker so one ordinary +15 correction is still due.
  if(stage!=='INVOICED_REPLAY_MISSING')
   await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "status"='FINAL',"awaitingInvoice"=FALSE WHERE "id"='pos'`;
  if(stage==='DIRECT_WRONG_STORE'||stage==='REPLAY_WRONG_ORDER'){
   await f.db.$executeRaw`UPDATE "PurchaseOrderLine" SET "invoiceUnit"='PACKAGE',"stockUnitsPerInvoiceUnit"=6 WHERE "id"='line-pos'`;
   if(stage==='DIRECT_WRONG_STORE')await f.db.$executeRaw`DELETE FROM "PurchaseOrderPackCorrection" WHERE "orderId"='pos'`;
  }
  if(stage==='WRONG_STORE'||stage==='DIRECT_WRONG_STORE')await f.db.$executeRaw`UPDATE "PurchaseDocument" SET "storeId"='control' WHERE "id"='pos'`;
  else if(stage==='WRONG_ORDER'||stage==='REPLAY_WRONG_ORDER')await f.db.$executeRaw`UPDATE "PurchaseDocument" SET "purchaseOrderId"='different-order' WHERE "id"='pos'`;
  else if(stage==='FOREIGN_COMPANY')await f.db.$executeRaw`UPDATE "PurchaseDocument" SET "companyId"='foreign-company' WHERE "id"='pos'`;
  else await f.db.$executeRaw`UPDATE "PurchaseOrderPosting" SET "purchaseDocumentId"='missing-doc' WHERE "orderId"='pos'`;
  const act=stage==='DIRECT_WRONG_STORE'||stage==='REPLAY_WRONG_ORDER'?correct:stage==='INVOICED_REPLAY_MISSING'?invoice:final;
  const readGate=async invalid=>{
    const query=await readFile(new URL('./restore-posted-document-invariant.sql',import.meta.url),'utf8');
    const before=await snap();
    const rows=await f.db.$transaction(async tx=>{
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return tx.$queryRawUnsafe(query,'c','s',['pos','not-in-scope']);
    });
    assert.deepEqual(rows,[{order_id:'not-in-scope',order_in_scope:false,posting_count:0,invalid_backing_count:0},
      {order_id:'pos',order_in_scope:true,posting_count:1,invalid_backing_count:invalid}]);
    assert.deepEqual(await snap(),before,'preflight is read-only');
  };
  await readGate(1);
  const before=await snap();let result,failure;
  try{result=await act();failure=result?.failure}catch(e){failure=e}
  const after=await snap();
  console.log('OBSERVED',stage,'status',failure?.status??result?.status??200,'stock',after.StoreProduct.find(x=>x.row.id==='stock').row.currentStock,'markers',after.PurchaseOrderPackCorrection.length);
  assert.equal(failure?.status,409);
  assert.deepEqual(after,before,'malformed posted-document link cannot alter 18 tables');
  await f.db.$executeRaw`UPDATE "PurchaseDocument" SET "storeId"='s',"companyId"='c',"purchaseOrderId"=NULL WHERE "id"='pos'`;
  await f.db.$executeRaw`UPDATE "PurchaseOrderPosting" SET "purchaseDocumentId"='pos' WHERE "orderId"='pos'`;
  await readGate(0);
  const repaired=await snap();
  const valid=await act();assert.ifError(valid.failure);
  if(stage==='DIRECT_WRONG_STORE'){
    assert.equal(valid.correctedProducts,1);
    const fixed=await snap();assert.equal(fixed.StoreProduct.find(x=>x.row.id==='stock').row.currentStock,28);
    assert.equal(fixed.PurchaseOrderPackCorrection.length,1);
    assert.equal((await correct()).idempotent,true);assert.deepEqual(await snap(),fixed);
  }else{
    assert.equal(valid.result?.idempotent??valid.idempotent,true);
    assert.deepEqual(await snap(),repaired,'valid replay preserves all rows');
  }
  assert.equal((await snap()).StoreProduct.find(x=>x.row.id==='control-stock').row.currentStock,20);
 }finally{await f.close()}
});
