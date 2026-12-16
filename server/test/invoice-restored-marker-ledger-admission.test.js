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


for(const stage of ['MISSING_MARKER','MISSING_MOVEMENT','WRONG_QUANTITY','DUPLICATE_MOVEMENT','FOREIGN_STORE','EMPTY_MARKER','VALID_REPLAY','REOPEN_VALID','REOPEN_INVALID'])test('pack correction active ledger admission: '+stage,{skip:!isolatedInvoiceDb()},async()=>{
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
  const valid=await snap();
  assert.equal(valid.StoreProduct.find(x=>x.row.id==='stock').row.currentStock,28);
  assert.equal(valid.StoreProduct.find(x=>x.row.id==='control-stock').row.currentStock,20);
  let expectedVersion=0;
  if(stage==='MISSING_MARKER')await f.db.$executeRaw`DELETE FROM "PurchaseOrderPackCorrection" WHERE "orderId"='pos'`;
  if(stage==='MISSING_MOVEMENT')await f.db.$executeRaw`DELETE FROM "StockMovement" WHERE "movementType"='PURCHASE_PACK_CORRECTION'`;
  if(stage==='WRONG_QUANTITY')await f.db.$executeRaw`UPDATE "StockMovement" SET "quantity"=14 WHERE "movementType"='PURCHASE_PACK_CORRECTION'`;
  if(stage==='DUPLICATE_MOVEMENT')await f.db.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId") SELECT 'duplicate',"storeId","productId","movementType","quantity","unitCost","sourceType","sourceId" FROM "StockMovement" WHERE "movementType"='PURCHASE_PACK_CORRECTION'`;
  if(stage==='FOREIGN_STORE')await f.db.$executeRaw`UPDATE "StockMovement" SET "storeId"=(SELECT "storeId" FROM "StoreProduct" WHERE "id"='control-stock') WHERE "movementType"='PURCHASE_PACK_CORRECTION'`;
  if(stage==='EMPTY_MARKER')await f.db.$executeRaw`UPDATE "PurchaseOrderPackCorrection" SET "details"='[]' WHERE "orderId"='pos'`;
  if(stage.startsWith('REOPEN_')){
    expectedVersion=1;
    await f.db.$executeRawUnsafe('CREATE TABLE "PurchaseOrderReopenAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"orderId" text NOT NULL,"orderVersion" integer NOT NULL)');
    await f.db.$executeRawUnsafe('CREATE TABLE "PurchaseOrderReopenMovement" ("movementId" text PRIMARY KEY,"reopenId" text NOT NULL REFERENCES "PurchaseOrderReopenAudit"("id"),"companyId" text NOT NULL,"orderId" text NOT NULL,"reversalMovementId" text NOT NULL UNIQUE)');
    await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "reopenVersion"=1 WHERE "id"='pos'`;
    await f.db.$executeRaw`INSERT INTO "PurchaseOrderReopenAudit" VALUES ('reopen','c','s','pos',1)`;
    await f.db.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId") SELECT 'reversal',"storeId","productId",'PURCHASE_REOPEN',-"quantity","unitCost",'PURCHASE_ORDER_REOPEN','reopen' FROM "StockMovement" WHERE "movementType"='PURCHASE_PACK_CORRECTION'`;
    await f.db.$executeRaw`INSERT INTO "PurchaseOrderReopenMovement" SELECT "id",'reopen','c','pos','reversal' FROM "StockMovement" WHERE "movementType"='PURCHASE_PACK_CORRECTION'`;
    if(stage==='REOPEN_INVALID')await f.db.$executeRaw`UPDATE "StockMovement" SET "quantity"=-14 WHERE "id"='reversal'`;
    await f.db.$executeRaw`DELETE FROM "PurchaseOrderPackCorrection" WHERE "orderId"='pos'`;
    await f.db.$executeRaw`UPDATE "StoreProduct" SET "currentStock"=13 WHERE "id"='stock'`;
    tableNames.push('PurchaseOrderReopenAudit','PurchaseOrderReopenMovement');
  }
  const before=await snap();let result,failure;
  try{result=await correct(expectedVersion)}catch(e){failure=e}
  const after=await snap();
  const stock=after.StoreProduct.find(x=>x.row.id==='stock').row.currentStock;
  console.log('OBSERVED',stage,'status',failure?.status??200,'idempotent',result?.idempotent,'stock',stock);
  if(stage==='REOPEN_VALID'){
    assert.ifError(failure);assert.equal(result?.correctedProducts,1);assert.equal(stock,28);
    assert.equal((await correct(expectedVersion)).idempotent,true);assert.deepEqual(await snap(),after);
  }else{
    assert.deepEqual(after,before,'replay never mutates any fixture table');
    if(stage==='VALID_REPLAY')assert.equal(result?.idempotent,true);
    else assert.equal(failure?.status,409,'inconsistent active ledger must not return success');
  }
 }finally{await f.close()}
});
