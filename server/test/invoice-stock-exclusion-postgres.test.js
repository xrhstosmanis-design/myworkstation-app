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

test('deferred pack posting with stock-exclusion preserves financial originals and enqueues once; invalid/replay cannot alter snapshot',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await invoiceDbFixture();
 try{
  await f.seed({posLines:1});
  const preview=await common.previewInvoiceReconciliation(f.db,scope);
  await f.db.$transaction(tx=>common.reconcileInvoiceDrafts(tx,scope,confirmed(preview)));
  const {applyPackStockCorrectionInTransaction}=await invoicePackPostingFixture(f.db);
  await installPurchaseAlertFixture(f.db);
  await f.db.$executeRawUnsafe('CREATE TABLE "User" ("id" text PRIMARY KEY)');
  await f.db.$executeRawUnsafe('ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL');
  // Split original 3 packs into 2 included + 1 excluded; financial quantity and gross are unchanged.
  await f.db.$executeRaw`UPDATE "PurchaseOrderLine" SET "invoiceUnit"='PACKAGE',"stockUnitsPerInvoiceUnit"=6,"quantity"=2,"netAmount"=2,"vatAmount"=.26,"grossAmount"=2.26 WHERE "id"='line-pos'`;
  await f.db.$executeRaw`INSERT INTO "PurchaseOrderLine"("id","orderId","productId","supplierCode","description","quantity","unitCost","netAmount","vatRate","vatAmount","grossAmount","invoiceUnit","stockUnitsPerInvoiceUnit") VALUES('line-excluded','pos','p','CODE','Isolated printed row, kept financial only',1,1,1,13,.13,1.13,'PACKAGE',6)`;
  await f.db.$executeRaw`UPDATE "StoreProduct" SET "salePrice"=3 WHERE "storeId"='s'`;
  await f.db.$executeRaw`UPDATE "StoreProduct" SET "salePrice"=4 WHERE "storeId"='control'`;
  await f.db.$executeRaw`UPDATE "Product" SET "salePrice"=3.5 WHERE "id"='p'`;
  const routes=await actualHandlers('../src/routes/purchase-order-posting-guard.js',f.db,{applyPackStockCorrectionInTransaction,assertMeasuredPurchasePosting});
  const patch=routes['PATCH /:orderId'];
  const review=await invoke(patch,{orderId:'pos'},{status:'FINAL'});
  assert.ifError(review.failure);assert.equal(review.result.awaitingInvoice,true);
  const post=excludeStockLineIds=>invoke(patch,{orderId:'pos'},{status:'INVOICED',excludeStockLineIds},true);
  const rawRows=async table=>f.db.$queryRawUnsafe(`SELECT row_to_json(t) AS row FROM "${table}" t ORDER BY t::text`);
  const evidence=async()=>Object.fromEntries(await Promise.all(
   ['PurchaseOrder','PurchaseOrderLine','PurchaseDocument','PurchaseDocumentLine','DocumentInbox','DocumentAttachment','MyDataInboundDocument','StoreTransaction','StoreProduct','Product','StockMovement','PurchaseOrderPosting','InvoiceStockPosting','PurchaseOrderPackCorrection','InvoiceStockExclusionEmail','StoreOperatorAudit','SupplierProductLink'].map(async table=>[table,await rawRows(table)])));
  const before=await evidence();
  const invalid=await post(['not-an-invoice-line']);
  assert.equal(invalid.failure?.status,400);
  assert.deepEqual(await evidence(),before,'invalid exclusion rolls back finance, stock, posting, audit and pending mail writes');
  const valid=await post(['line-excluded']);
  assert.ifError(valid.failure);assert.equal(valid.result.status,'INVOICED');
  const after=await evidence();
  for(const name of ['PurchaseOrderLine','DocumentInbox','DocumentAttachment','MyDataInboundDocument','StoreTransaction'])assert.deepEqual(after[name],before[name],name+' must stay unchanged');
  const original=rows=>rows.find(r=>r.row.id==='d-pos');
  assert.deepEqual(original(after.PurchaseDocument),original(before.PurchaseDocument),'original draft document unchanged');
  const posted=after.PurchaseDocument.find(r=>r.row.id==='pos').row;
  assert.deepEqual([posted.status,posted.totalNet,posted.totalVat,posted.totalGross,posted.createdByUserId],['APPROVED',3,.39,3.39,null]);
  const postedRows=after.PurchaseDocumentLine.filter(r=>r.row.purchaseDocumentId==='pos').map(r=>[r.row.quantity,r.row.grossAmount]).sort((a,b)=>a[0]-b[0]);
  assert.deepEqual(postedRows,[[1,1.13],[2,2.26]],'excluded line remains on the financial document');
  assert.deepEqual(after.StockMovement.map(r=>[r.row.movementType,r.row.quantity,r.row.createdByUserId]).sort((a,b)=>a[1]-b[1]),[['PURCHASE',2,null],['PURCHASE_PACK_CORRECTION',10,null]]);
  assert.deepEqual(after.StoreProduct.map(r=>[r.row.storeId,r.row.currentStock,r.row.salePrice]).sort((a,b)=>a[0].localeCompare(b[0])),[['control',20,4],['s',22,3]]);
  assert.equal(after.Product.find(r=>r.row.id==='p').row.salePrice,3.5);
  assert.equal(after.PurchaseOrderPosting.length,1);assert.equal(after.InvoiceStockPosting.length,1);
  assert.equal(after.PurchaseOrderPackCorrection.length,1);assert.equal(after.PurchaseOrderPackCorrection[0].row.correctedByUserId,'operator');
  const pending=after.InvoiceStockExclusionEmail;
  assert.equal(pending.length,1);
  assert.deepEqual([pending[0].row.companyId,pending[0].row.storeId,pending[0].row.orderId,pending[0].row.attempts,pending[0].row.sentAt],['c','s','pos',0,null]);
  assert.equal(pending[0].row.payload.stockLineCount,1);
  assert.deepEqual(pending[0].row.payload.excludedLines,[{code:'CODE',description:'Isolated printed row, kept financial only',quantity:1,unit:'ΚΙΒ'}]);
  const event=after.StoreOperatorAudit.filter(r=>r.row.eventType==='INVOICE_STOCK_LINES_EXCLUDED');
  assert.equal(event.length,1);assert.equal(event[0].row.actorId,'operator');assert.equal(event[0].row.operatorId,'operator');
  assert.deepEqual(event[0].row.details.excludedStockLineIds,['line-excluded']);
  // Changing exclusion flags on replay must not restate the completed posting or send another event.
  const replay=await post(['line-pos']);assert.ifError(replay.failure);assert.equal(replay.result.idempotent,true);
  assert.deepEqual(await evidence(),after,'replay must preserve 17-table exact snapshot');
  console.log('SYNTHETIC_PROOF invalid_exclusion_400 rollback=17tables financial=3.39 rows=2 movements=[+2,+10] stock=22 control=20 outbox=1_pending audit=1 replay_delta=0 no_provider');
 }finally{await f.close()}
});
