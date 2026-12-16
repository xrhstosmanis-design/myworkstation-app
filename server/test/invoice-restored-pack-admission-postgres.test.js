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



for(const stage of ['FOREIGN_FINAL','FOREIGN_DIRECT','FOREIGN_POSTING','FOREIGN_POSTING_INVOICED','FOREIGN_CORRECTION_MARKER','MISSING_STOCK','LATE_MISSING_STOCK'])test('restored invoice pack admission rejects '+stage+' and repaired state applies once',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await invoiceDbFixture();

 try{
  await f.seed({posLines:1});
  const preview=await common.previewInvoiceReconciliation(f.db,scope);
  await f.db.$transaction(tx=>common.reconcileInvoiceDrafts(tx,scope,confirmed(preview)));
  const {applyPackStockCorrectionInTransaction}=await invoicePackPostingFixture(f.db);
  await installPurchaseAlertFixture(f.db);
  await f.db.$executeRawUnsafe('CREATE TABLE "User" ("id" text PRIMARY KEY)');
  await f.db.$executeRawUnsafe('ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL');
  // Synthetic cross-tenant product ID models a stale mapping: both products are valid parent rows.
  await f.db.$executeRaw`INSERT INTO "Store"("id","companyId","name") VALUES('foreign-store','foreign-company','Isolated other company')`;
  await f.db.$executeRaw`INSERT INTO "Product"("id","companyId","name","salePrice","costPrice") VALUES('foreign-product','foreign-company','Other synthetic product',9,7)`;
  await f.db.$executeRaw`INSERT INTO "StoreProduct"("id","storeId","productId","currentStock","salePrice") VALUES('foreign-stock','foreign-store','foreign-product',100,9)`;
  await f.db.$executeRaw`UPDATE "StoreProduct" SET "salePrice"=3 WHERE "storeId"='s'`;
  await f.db.$executeRaw`UPDATE "StoreProduct" SET "salePrice"=4 WHERE "storeId"='control'`;
  await f.db.$executeRaw`UPDATE "Product" SET "salePrice"=3.5 WHERE "id"='p'`;
  // Stock FK allows lookup of a valid product, but cannot prove same company; exercise the handler scope.
  await f.db.$executeRawUnsafe('ALTER TABLE "StoreProduct" ADD CONSTRAINT "test_product_fk" FOREIGN KEY ("productId") REFERENCES "Product"("id")');
  const routes=await actualHandlers('../src/routes/purchase-order-posting-guard.js',f.db,{applyPackStockCorrectionInTransaction,assertMeasuredPurchasePosting});
  const patch=routes['PATCH /:orderId'];
  const final=()=>invoke(patch,{orderId:'pos'},{status:'FINAL'});
  const invoice=()=>invoke(patch,{orderId:'pos'},{status:'INVOICED'},true);
  const rawRows=async table=>f.db.$queryRawUnsafe(`SELECT row_to_json(t) AS row FROM "${table}" t ORDER BY t::text`);
  const tables=['PurchaseOrder','PurchaseOrderLine','PurchaseDocument','PurchaseDocumentLine','DocumentInbox','DocumentAttachment','MyDataInboundDocument','StoreTransaction','StoreProduct','Product','StockMovement','PurchaseOrderPosting','InvoiceStockPosting','PurchaseOrderPackCorrection','InvoiceStockExclusionEmail','StoreOperatorAudit','SupplierProductLink','Store'];
  const evidence=async()=>Object.fromEntries(await Promise.all(tables.map(async table=>[table,await rawRows(table)])));

  const readGate=async(expected)=>{
    const sql=await readFile(new URL('./restore-pack-admission-invariant.sql',import.meta.url),'utf8');
    const before=await evidence();
    const rows=await f.db.$transaction(async tx=>{
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return tx.$queryRawUnsafe(sql,'c','s',['pos','not-in-scope']);
    });
    const zero={foreign_posting_count:0,foreign_correction_marker_count:0,missing_explicit_pack_balance_count:0};
    assert.deepEqual(rows,[{order_id:'not-in-scope',order_in_scope:false,...zero},{order_id:'pos',order_in_scope:true,...zero,...expected}]);
    assert.deepEqual(await evidence(),before,'preflight read-only');
  };
  const denialGate={
    FOREIGN_FINAL:{order_in_scope:false},FOREIGN_DIRECT:{order_in_scope:false},
    FOREIGN_POSTING:{foreign_posting_count:1},FOREIGN_POSTING_INVOICED:{foreign_posting_count:1},
    FOREIGN_CORRECTION_MARKER:{foreign_correction_marker_count:1},MISSING_STOCK:{missing_explicit_pack_balance_count:1},LATE_MISSING_STOCK:{missing_explicit_pack_balance_count:1}};
  const deny=async(fn,label)=>{
    await readGate(denialGate[label]);
    const before=await evidence();
    let failure,result;try{result=await fn();failure=result?.failure}catch(e){failure=e}
    const after=await evidence();
    console.log('OBSERVED',label,'status='+String(failure?.status??result?.status??200),'movements='+JSON.stringify(after.StockMovement.map(x=>[x.row.storeId,x.row.productId,x.row.movementType,x.row.quantity])),'markers='+after.PurchaseOrderPackCorrection.length);
    assert.equal(failure?.status,409,label+' must fail closed');
    assert.deepEqual(after,before,label+' leaves 18 tables exactly unchanged');
  };
  if(stage==='FOREIGN_FINAL'){
    await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "storeId"='foreign-store' WHERE "id"='pos'`;
    await f.db.$executeRaw`UPDATE "PurchaseDocument" SET "storeId"='foreign-store' WHERE "id"='d-pos'`;
    await deny(final,stage);
    await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "storeId"='s' WHERE "id"='pos'`;
    await f.db.$executeRaw`UPDATE "PurchaseDocument" SET "storeId"='s' WHERE "id"='d-pos'`;
    await readGate({});
    const review=await final();assert.ifError(review.failure);assert.equal(review.result.awaitingInvoice,true);
    const valid=await invoice();assert.ifError(valid.failure);assert.equal(valid.result.status,'INVOICED');
    const after=await evidence();
    assert.equal(after.StoreProduct.find(x=>x.row.storeId==='s').row.currentStock,13);
    assert.equal(after.StoreProduct.find(x=>x.row.storeId==='foreign-store').row.currentStock,100);
    assert.equal(after.PurchaseOrderPosting.length,1);
    const replay=await invoice();assert.ifError(replay.failure);assert.equal(replay.result.idempotent,true);
    assert.deepEqual(await evidence(),after);
    return;
  }
  await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "status"='FINAL',"awaitingInvoice"=FALSE WHERE "id"='pos'`;
  await f.db.$executeRaw`UPDATE "PurchaseOrderLine" SET "invoiceUnit"='PACKAGE',"stockUnitsPerInvoiceUnit"=6 WHERE "id"='line-pos'`;
  await f.db.$executeRaw`INSERT INTO "PurchaseOrderPosting"("orderId","companyId","purchaseDocumentId") VALUES('pos','c','d-pos')`;
  await f.db.$executeRaw`UPDATE "StoreProduct" SET "currentStock"=13 WHERE "storeId"='s' AND "productId"='p'`;
  await f.db.$executeRaw`INSERT INTO "StockMovement"("id","storeId","productId","movementType","quantity","sourceType","sourceId") VALUES('prior','s','p','PURCHASE',3,'PURCHASE_ORDER','pos')`;
  const correct=()=>f.db.$transaction(tx=>applyPackStockCorrectionInTransaction(tx,{orderId:'pos',companyId:'c',userId:'owner',userName:'Fixture owner',req:{user:{tokenType:'STORE_OPERATOR'}}}));
  if(stage==='FOREIGN_DIRECT'){
    await f.db.$executeRaw`INSERT INTO "StoreProduct"("id","storeId","productId","currentStock","salePrice") VALUES('foreign-p','foreign-store','p',9,3)`;
    await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "storeId"='foreign-store' WHERE "id"='pos'`;
    await deny(correct,stage);
    await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "storeId"='s' WHERE "id"='pos'`;
  } else if(stage==='FOREIGN_POSTING_INVOICED'){
    await f.db.$executeRaw`UPDATE "PurchaseOrderPosting" SET "companyId"='foreign-company' WHERE "orderId"='pos'`;
    await deny(invoice,stage);
    await f.db.$executeRaw`UPDATE "PurchaseOrderPosting" SET "companyId"='c' WHERE "orderId"='pos'`;
  } else if(stage==='FOREIGN_CORRECTION_MARKER'){
    await f.db.$executeRaw`INSERT INTO "PurchaseOrderPackCorrection"("orderId","companyId","details") VALUES('pos','foreign-company','restored')`;
    await deny(correct,stage);
    await f.db.$executeRaw`DELETE FROM "PurchaseOrderPackCorrection" WHERE "orderId"='pos'`;
  } else if(stage==='FOREIGN_POSTING'){
    await f.db.$executeRaw`UPDATE "PurchaseOrderPosting" SET "companyId"='foreign-company' WHERE "orderId"='pos'`;
    await deny(correct,stage);
    await f.db.$executeRaw`UPDATE "PurchaseOrderPosting" SET "companyId"='c' WHERE "orderId"='pos'`;
  } else if(stage==='LATE_MISSING_STOCK'){
    await f.db.$executeRaw`INSERT INTO "Product"("id","companyId","name","salePrice","costPrice") VALUES('p2','c','Second synthetic product',4,2)`;
    await f.db.$executeRaw`INSERT INTO "PurchaseOrderLine"("id","orderId","productId","description","quantity","unitCost","netAmount","vatRate","vatAmount","grossAmount","invoiceUnit","stockUnitsPerInvoiceUnit","createdAt") VALUES('line-pos-2','pos','p2','Second synthetic item',2,1,2,13,.26,2.26,'PACKAGE',6,NOW()+INTERVAL '1 day')`;
    await f.db.$executeRaw`INSERT INTO "StockMovement"("id","storeId","productId","movementType","quantity","sourceType","sourceId") VALUES('prior-p2','s','p2','PURCHASE',2,'PURCHASE_ORDER','pos')`;
    await deny(correct,stage);
    await f.db.$executeRaw`INSERT INTO "StoreProduct"("id","storeId","productId","currentStock","salePrice") VALUES('stock-p2','s','p2',7,4)`;
  } else {
    await f.db.$executeRaw`DELETE FROM "StoreProduct" WHERE "id"='stock'`;
    await deny(correct,stage);
    await f.db.$executeRaw`INSERT INTO "StoreProduct"("id","storeId","productId","currentStock","salePrice") VALUES('stock','s','p',13,3)`;
  }
  await readGate({});
  const valid=await correct();assert.equal(valid.correctedProducts,stage==='LATE_MISSING_STOCK'?2:1);
  const fixed=await evidence();
  const expectedMoves=[['s','p','PURCHASE',3],['s','p','PURCHASE_PACK_CORRECTION',15]];
  if(stage==='LATE_MISSING_STOCK'){
    expectedMoves.push(['s','p2','PURCHASE',2],['s','p2','PURCHASE_PACK_CORRECTION',10]);
    assert.equal(fixed.StoreProduct.find(x=>x.row.id==='stock-p2').row.currentStock,17);
  }
  assert.deepEqual(fixed.StockMovement.map(x=>[x.row.storeId,x.row.productId,x.row.movementType,x.row.quantity]).sort((a,b)=>a[3]-b[3]),expectedMoves.sort((a,b)=>a[3]-b[3]));
  // A store may contain multiple products; row order is not a stock identity.
  assert.deepEqual(fixed.StoreProduct.filter(x=>x.row.storeId==='s'&&x.row.productId==='p').map(x=>x.row.currentStock),[28]);
  assert.deepEqual(fixed.StoreProduct.filter(x=>x.row.storeId==='control'&&x.row.productId==='p').map(x=>x.row.currentStock),[20]);
  assert.equal(fixed.StoreProduct.find(x=>x.row.storeId==='foreign-store'&&x.row.productId==='foreign-product').row.currentStock,100);
  if(stage==='FOREIGN_DIRECT')assert.equal(fixed.StoreProduct.find(x=>x.row.id==='foreign-p').row.currentStock,9);
  assert.equal(fixed.PurchaseOrderPackCorrection.length,1);
  assert.equal((await correct()).idempotent,true);
  assert.deepEqual(await evidence(),fixed);
  console.log('SYNTHETIC_PROOF',stage,'reject then repair stock28/control20/foreign100 marker1 replay0');
 }finally{await f.close()}
});
