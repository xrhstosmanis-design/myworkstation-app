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


for(const stage of ['FINAL','INVOICED','PACK_CORRECTION'])test('restored stale product mapping cannot cross company at '+stage+'; repaired mapping posts once',{skip:!isolatedInvoiceDb()},async()=>{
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
  const readInvariant=async expectedInvalid=>{
    const sql = await readFile(new URL('./restore-product-mapping-invariant.sql',import.meta.url),'utf8');
    const before=await evidence();
    const rows=await f.db.$transaction(async tx=>{
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return tx.$queryRawUnsafe(sql,'c','s',['pos','not-in-scope']);
    });
    assert.deepEqual(rows,[{order_id:'not-in-scope',order_in_scope:false,line_count:0,mapped_count:0,invalid_mapping_count:0},{order_id:'pos',order_in_scope:true,line_count:1,mapped_count:1,invalid_mapping_count:expectedInvalid}]);
    assert.deepEqual(await evidence(),before,'invariant query read-only');
  };
  const changeMapping=productId=>f.db.$executeRaw`UPDATE "PurchaseOrderLine" SET "productId"=${productId} WHERE "id"='line-pos'`;
  const blocked=async(fn,label)=>{
    const before=await evidence(); const result=await fn(); const after=await evidence();
    console.log(`OBSERVED ${label} status=${result.failure?.status??result.status} handler=${result.result?.status??'none'} stock=${JSON.stringify(after.StoreProduct.map(x=>[x.row.storeId,x.row.productId,x.row.currentStock]))}`);
    assert.equal(result.failure?.status,409,label+' rejects restore drift');
    assert.deepEqual(after,before,label+' unchanged '+tables.length+' tables');
  };
  if(stage==='PACK_CORRECTION'){
    // Legacy FINAL posting already committed with three units; simulate restored line mapping drift before pack correction.
    await f.db.$executeRaw`UPDATE "PurchaseOrder" SET "status"='FINAL',"awaitingInvoice"=FALSE WHERE "id"='pos'`;
    await f.db.$executeRaw`UPDATE "PurchaseOrderLine" SET "invoiceUnit"='PACKAGE',"stockUnitsPerInvoiceUnit"=6 WHERE "id"='line-pos'`;
    await f.db.$executeRaw`INSERT INTO "PurchaseOrderPosting"("orderId","companyId","purchaseDocumentId") VALUES('pos','c','d-pos')`;
    await f.db.$executeRaw`UPDATE "StoreProduct" SET "currentStock"=13 WHERE "storeId"='s' AND "productId"='p'`;
    await f.db.$executeRaw`INSERT INTO "StockMovement"("id","storeId","productId","movementType","quantity","sourceType","sourceId") VALUES('prior','s','p','PURCHASE',3,'PURCHASE_ORDER','pos')`;
    const correct=()=>f.db.$transaction(tx=>applyPackStockCorrectionInTransaction(tx,{orderId:'pos',companyId:'c',userId:'operator',userName:'Fixture actor',req:{user:{tokenType:'STORE_OPERATOR'}}}));
    await changeMapping('foreign-product');
    await readInvariant(1);
    const before=await evidence();
    let failure,result;try{result=await correct()}catch(e){failure=e};
    const after=await evidence();
    console.log(`OBSERVED foreign before pack correction status=${failure?.status??200} movements=${JSON.stringify(after.StockMovement.map(x=>[x.row.productId,x.row.movementType,x.row.quantity]))}`);
    assert.equal(failure?.status,409);
    assert.deepEqual(after,before,'foreign pack correction rolls back marker and movements');
    await changeMapping('p');
    await readInvariant(0);
    const valid=await correct();assert.equal(valid.correctedProducts,1);
    const fixed=await evidence();
    assert.deepEqual(fixed.StockMovement.map(x=>[x.row.productId,x.row.movementType,x.row.quantity]).sort((a,b)=>a[2]-b[2]),[['p','PURCHASE',3],['p','PURCHASE_PACK_CORRECTION',15]]);
    assert.equal(fixed.StoreProduct.find(x=>x.row.storeId==='s').row.currentStock,28);
    assert.equal(fixed.StoreProduct.find(x=>x.row.storeId==='foreign-store').row.currentStock,100);
    assert.equal(fixed.PurchaseOrderPackCorrection.length,1);
    assert.equal((await correct()).idempotent,true);
    assert.deepEqual(await evidence(),fixed);
    console.log('SYNTHETIC_PROOF legacy correction foreign HOLD then valid +15 target28 foreign100 marker1 replay0');
    return;
  }
  if(stage==='FINAL'){
    await changeMapping('foreign-product');
    await readInvariant(1);
    await blocked(final,'foreign before FINAL');
    await changeMapping('p');
    await readInvariant(0);
  }
  const review=await final();assert.ifError(review.failure);assert.equal(review.result.awaitingInvoice,true);
  if(stage==='INVOICED'){
    await changeMapping('foreign-product');
    await readInvariant(1);
    await blocked(invoice,'foreign before INVOICED');
    await changeMapping('p');
    await readInvariant(0);
  }
  const before=await evidence();
  const valid=await invoice();assert.ifError(valid.failure);assert.equal(valid.result.status,'INVOICED');
  const after=await evidence();
  for(const name of ['PurchaseOrderLine','DocumentInbox','DocumentAttachment','MyDataInboundDocument','StoreTransaction','Store'])assert.deepEqual(after[name],before[name],name+' must stay unchanged');
  const posted=after.PurchaseDocument.find(r=>r.row.id==='pos').row;
  assert.deepEqual([posted.status,posted.totalNet,posted.totalVat,posted.totalGross,posted.createdByUserId],['APPROVED',3,.39,3.39,null]);
  assert.deepEqual(after.StockMovement.map(r=>[r.row.productId,r.row.movementType,r.row.quantity,r.row.createdByUserId]),[['p','PURCHASE',3,null]]);
  assert.deepEqual(after.StoreProduct.map(r=>[r.row.storeId,r.row.productId,r.row.currentStock,r.row.salePrice]).sort((a,b)=>a[0].localeCompare(b[0])),[['control','p',20,4],['foreign-store','foreign-product',100,9],['s','p',13,3]]);
  assert.deepEqual(after.Product.find(r=>r.row.id==='foreign-product'),before.Product.find(r=>r.row.id==='foreign-product'));
  assert.equal(after.PurchaseOrderPosting.length,1);assert.equal(after.InvoiceStockPosting.length,1);
  const replay=await invoice();assert.ifError(replay.failure);assert.equal(replay.result.idempotent,true);
  assert.deepEqual(await evidence(),after,'replay must preserve 18-table exact snapshot');
  console.log('SYNTHETIC_PROOF foreign mapping HOLD before FINAL and INVOICED,18tables unchanged; valid local mapping gross3.39 stock10->13 control20 foreign100 one posting replay0');
 }finally{await f.close()}
});
