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


for(const stage of ['STALE_GENERATION','CANCELLED_ORDER','PENDING_MARKER','INVALID_MARKER','OBJECT_MARKER','NULL_MARKER','INCOMPLETE_ENTRY','DUPLICATE_ENTRY','VALID_REPLAY'])test('pack correction marker admission: '+stage,{skip:!isolatedInvoiceDb()},async()=>{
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
  const correct=(expectedReopenVersion=0)=>f.db.$transaction(tx=>applyPackStockCorrectionInTransaction(tx,{orderId:'pos',companyId:'c',userId:'owner',userName:'Fixture owner',expectedReopenVersion,req:{user:{tokenType:'STORE_OPERATOR'}}}));
  const tableNames=['PurchaseOrder','PurchaseOrderLine','PurchaseDocument','PurchaseDocumentLine','DocumentInbox','DocumentAttachment','MyDataInboundDocument','StoreTransaction','StoreProduct','Product','StockMovement','PurchaseOrderPosting','InvoiceStockPosting','PurchaseOrderPackCorrection','InvoiceStockExclusionEmail','StoreOperatorAudit','SupplierProductLink','Store'];
  const snap=async()=>Object.fromEntries(await Promise.all(tableNames.map(async t=>[t,await f.db.$queryRawUnsafe(`SELECT row_to_json(x) AS row FROM "${t}" x ORDER BY x::text`)])));
  const review=await final();assert.ifError(review.failure);assert.equal(review.result.awaitingInvoice,true);
  const first=await invoice();assert.ifError(first.failure);assert.equal(first.result.status,'INVOICED');
  await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "status"='FINAL',"awaitingInvoice"=FALSE WHERE "id"='pos'`;
  await f.db.$executeRaw`UPDATE "PurchaseOrderLine" SET "invoiceUnit"='PACKAGE',"stockUnitsPerInvoiceUnit"=6 WHERE "id"='line-pos'`;
  await f.db.$executeRaw`DELETE FROM "PurchaseOrderPackCorrection" WHERE "orderId"='pos'`;
  const applied=await correct();assert.equal(applied.correctedProducts,1);
  const valid=await snap(), real=valid.PurchaseOrderPackCorrection[0].row.details;
  assert.equal(valid.StoreProduct.find(x=>x.row.id==='stock').row.currentStock,28);
  assert.equal(valid.StoreProduct.find(x=>x.row.id==='control-stock').row.currentStock,20);
  let replacement;
  if(stage==='STALE_GENERATION')await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "reopenVersion"=1 WHERE "id"='pos'`;
  else if(stage==='CANCELLED_ORDER')await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "status"='CANCELLED' WHERE "id"='pos'`;
  else if(stage==='PENDING_MARKER')replacement='PENDING';
  else if(stage==='INVALID_MARKER')replacement='[{';
  else if(stage==='OBJECT_MARKER')replacement='{"success":true}';
  else if(stage==='NULL_MARKER')replacement=null;
  else if(stage==='INCOMPLETE_ENTRY')replacement='[{"productId":"p"}]';
  else if(stage==='DUPLICATE_ENTRY')replacement=JSON.stringify([...JSON.parse(real),...JSON.parse(real)]);
  if(replacement!==undefined)await f.db.$executeRaw`UPDATE "PurchaseOrderPackCorrection" SET "details"=${replacement} WHERE "orderId"='pos'`;
  const before=await snap();let result,failure;
  try{result=await correct()}catch(e){failure=e}
  const after=await snap();
  console.log('OBSERVED',stage,'status',failure?.status??200,'idempotent',result?.idempotent,'stock',after.StoreProduct.find(x=>x.row.id==='stock').row.currentStock);
  assert.deepEqual(after,before,'replay never mutates any of 18 tables');
  if(stage==='VALID_REPLAY')assert.equal(result?.idempotent,true);
  else assert.equal(failure?.status,409,'invalid restored marker/order must not return success');
  await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "status"='FINAL',"reopenVersion"=0 WHERE "id"='pos'`;
  await f.db.$executeRaw`UPDATE "PurchaseOrderPackCorrection" SET "details"=${real} WHERE "orderId"='pos'`;
  const repaired=await snap();assert.equal((await correct()).idempotent,true);assert.deepEqual(await snap(),repaired);
 }finally{await f.close()}
});
