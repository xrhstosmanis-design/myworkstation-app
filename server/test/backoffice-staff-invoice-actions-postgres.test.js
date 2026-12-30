import * as shelfLabels from '../src/services/invoice-shelf-labels.js';
import {assertPackFactor} from '../src/lib/pack-factor-guard.js';
import {assertInvoiceMarkup,storableMarkup} from '../src/lib/invoice-markup-limit.js';
import {recordSupplierPurchaseChanges} from '../src/services/purchase-cost-increase-event.js';
import {invoiceTaxonomySchema,saveInvoiceStoreTaxonomy} from "../src/lib/invoice-line-taxonomy.js";
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {z} from 'zod';
import {invoiceDbFixture,invoicePackPostingFixture,isolatedInvoiceDb,installPurchaseAlertFixture} from './helpers/invoice-common-draft-fixture.js';
import {installStaffActionPolicy} from './helpers/backoffice-staff-actions-fixture.js';
import {requireStaffAction,requireStaffOrderAction} from '../src/services/backoffice-staff-access.js';
import * as common from '../src/lib/invoice-common-draft.js';
import {lockEditablePurchaseOrder} from "../src/services/purchase-order-reopen.js";
import {purchasePrintedRounding} from '../src/lib/purchase-printed-rounding.js';
import {measuredPurchaseLineInput} from '../src/lib/assistant-measured-purchase-line.js';

function metadataEditSource(source){
 const start=source.indexOf('router.patch("/:orderId",'),end=source.indexOf('\nfunction invoiceDisplayMarkup(',start);
 assert.ok(start>=0&&end>start,'extract exactly the existing metadata handler before detail-only readers');
 return source.slice(start,end);
}

function assistantTransferSource(source){
 const schema=source.indexOf('const assistantTransferLineSchema=');
 const start=source.indexOf('router.post("/:orderId/assistant-line-transfer",',schema);
 const terminator='\n}catch(error){next(error)}});';
 const end=source.indexOf(terminator,start);
 assert.ok(schema>=0&&start>schema&&end>start,'extract transfer schema and handler before adjacent readers');
 return source.slice(schema,end+terminator.length);
}

test('invoice action harnesses exclude adjacent detail reader exports',async()=>{
 const source=await readFile(new URL('../src/routes/purchase-orders.js',import.meta.url),'utf8');
 for(const extract of [metadataEditSource,assistantTransferSource]){
  assert.doesNotThrow(()=>new Function('router',extract(source)));
 }
});

test('native delegated invoice metadata and canonical approval preserve one posting, actor, control stock and live withdrawal',{skip:!isolatedInvoiceDb(),timeout:90000},async()=>{
 const f=await invoiceDbFixture(),db=f.db;
 try{
  await db.$executeRawUnsafe('ALTER TABLE "Product" ADD COLUMN "active" boolean NOT NULL DEFAULT true');
  await db.$executeRawUnsafe('ALTER TABLE "StoreProduct" ADD COLUMN "active" boolean NOT NULL DEFAULT true');
  await f.seed({posLines:1});const scope={companyId:'c',storeId:'s',inboxId:'inbox'},preview=await common.previewInvoiceReconciliation(db,scope);
  await db.$transaction(tx=>common.reconcileInvoiceDrafts(tx,scope,{posOrderId:'pos',expectedVersion:preview.version,confirmSameInvoice:true,confirmMark:preview.mark,confirmPaymentDiscrepancy:true,reason:'Synthetic original comparison',actorId:'owner'}));
  const user=await installStaffActionPolicy(db,{capabilities:['invoices.read','invoices.edit']});
  await db.$executeRawUnsafe('ALTER TABLE "StockMovement" ADD CONSTRAINT "staff_actor_fk" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")');
  await db.$executeRawUnsafe('ALTER TABLE "PurchaseOrder" ADD COLUMN IF NOT EXISTS "reopenVersion" int DEFAULT 0');
  const source=await readFile(new URL('../src/routes/purchase-orders.js',import.meta.url),'utf8');
  let edit;
  const audit=source.slice(source.indexOf('async function writePurchaseAudit('),source.indexOf('const lineSchema='));
  const deps={router:{patch:(_path,h)=>edit=h},z,prisma:db,id:()=>crypto.randomUUID(),requireStaffOrderAction,
   order:async(companyId,orderId)=>(await db.$queryRaw`SELECT * FROM "PurchaseOrder" WHERE "id"=${orderId} AND "companyId"=${companyId}`)[0],
   editable:()=>{},lockPurchaseSupplierMetadata:async()=>{},supplier:()=>assert.fail('supplier must not change')};
  new Function(...Object.keys(deps),audit+metadataEditSource(source))(...Object.values(deps));
  const invoke=async(handler,capability,body)=>{let result,failure,status=200;const req={params:{orderId:'pos',lineId:'line-pos'},body,user,staffGrant:{capability},get:()=> 'POS2'},res={json:value=>{result=value},status:value=>(status=value,res)};await handler(req,res,error=>failure=error);return {result,failure,status}};
  const before=await f.snapshot();const edited=await invoke(edit,'invoices.edit',{description:'Native reviewed metadata'});assert.ifError(edited.failure);assert.equal(edited.result.ok,true);
  assert.equal(await f.snapshot(),before);assert.equal((await db.$queryRaw`SELECT "description" FROM "PurchaseOrder" WHERE "id"='pos'`)[0].description,'Native reviewed metadata');
  assert.equal((await db.$queryRaw`SELECT "actorId" FROM "StoreOperatorAudit" WHERE "eventType"='PURCHASE_ORDER_DRAFT_UPDATED'`)[0].actorId,'delegated');
  await db.$executeRawUnsafe('ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "initialUnitCost" numeric,ADD COLUMN IF NOT EXISTS "gift" boolean DEFAULT false,ADD COLUMN IF NOT EXISTS "markupPercent" numeric DEFAULT 0,ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz DEFAULT now(),ADD COLUMN IF NOT EXISTS "resolutionStatus" text DEFAULT \'MATCHED\',ADD COLUMN IF NOT EXISTS "ocrReviewReasons" text');
  const calc=source.slice(source.indexOf('function calc('),source.indexOf('async function learnConfirmedLineCorrection('));
  const lineSchema=source.slice(source.indexOf('const lineSchema='),source.indexOf('router.get("/report",'));
  const auditState=source.slice(source.indexOf('const auditLineState='),source.indexOf('async function writePurchaseAudit('));
  const lineStart=source.indexOf('router.patch("/:orderId/lines/:lineId",'),lineEnd=source.indexOf('\nrouter.delete("/:orderId/lines/:lineId",',lineStart);let editLine,transferLines;
  const lineBindings={...deps,assertInvoiceMarkup,storableMarkup,assertPackFactor,invoiceTaxonomySchema,saveInvoiceStoreTaxonomy,router:{patch:(_path,h)=>editLine=h,post:(_path,h)=>transferLines=h},product:async()=>null,n:value=>Number(value||0),purchasePrintedRounding,measuredPurchaseLineInput,lockEditablePurchaseOrder,
   line:async(_company,id)=>(await db.$queryRaw`SELECT * FROM "PurchaseOrderLine" WHERE "id"=${id}`)[0],
   learnConfirmedLineCorrection:()=>assert.fail('store-only staff edit must not change company supplier learning'),learnCentralInvoiceCorrection:()=>assert.fail('store-only staff edit must not change cross-company learning')};
  new Function(...Object.keys(lineBindings),audit+calc+lineSchema+auditState+source.slice(source.indexOf('function purchaseBatchError('),source.indexOf('router.post("/:orderId/lines",'))+source.slice(lineStart,lineEnd)+assistantTransferSource(source))(...Object.values(lineBindings));
  const changedLine=await invoke(editLine,'invoices.edit',{description:'Reviewed store-only line',quantity:3});assert.ifError(changedLine.failure);assert.equal(changedLine.result.ok,true);assert.equal(changedLine.result.mappingLearned,false);assert.equal(changedLine.result.centralLearning.learned,false);assert.equal(await f.snapshot(),before);
  await db.$executeRawUnsafe('CREATE TABLE "ProductCategory" ("id" text,"companyId" text,"active" boolean)');
  await db.$executeRawUnsafe('CREATE TABLE "ProductSubcategory" ("id" text,"categoryId" text,"companyId" text,"active" boolean)');
  await db.$executeRawUnsafe('CREATE TABLE "ManagementVatDepartment" ("id" text,"companyId" text,"active" boolean)');
  await db.$executeRawUnsafe('ALTER TABLE "StoreProduct" ADD COLUMN "categoryIdOverride" text, ADD COLUMN "subcategoryIdOverride" text, ADD COLUMN "vatDepartmentIdOverride" text, ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz');
  await db.$executeRaw`INSERT INTO "ProductCategory" VALUES ('cat','c',true),('foreign','other',true)`;
  await db.$executeRaw`INSERT INTO "ProductSubcategory" VALUES ('sub','cat','c',true)`;
  await db.$executeRaw`INSERT INTO "ManagementVatDepartment" VALUES ('vat','c',true)`;
  const productTaxonomy={categoryId:'cat',subcategoryId:'sub',vatDepartmentId:'vat'};
  assert.equal((await invoke(editLine,'invoices.edit',{productTaxonomy:{...productTaxonomy,categoryId:'foreign'}})).failure?.status,400);
  assert.ifError((await invoke(editLine,'invoices.edit',{productTaxonomy})).failure);
  const taxonomy=await db.$queryRaw`SELECT "storeId","categoryIdOverride","subcategoryIdOverride","vatDepartmentIdOverride" FROM "StoreProduct" ORDER BY "storeId"`;
  assert.deepEqual(taxonomy,[
   {storeId:'control',categoryIdOverride:null,subcategoryIdOverride:null,vatDepartmentIdOverride:null},
   {storeId:'s',categoryIdOverride:'cat',subcategoryIdOverride:'sub',vatDepartmentIdOverride:'vat'}
  ]);
  const beforeApproval=await f.snapshot();
  const [draft]=await db.$queryRaw`SELECT "storeId","sourceDocumentId","reopenVersion" FROM "PurchaseOrder" WHERE "id"='pos'`;
  const rowSnapshot=()=>db.$queryRaw`SELECT "id","description","updatedAt" FROM "PurchaseOrderLine" WHERE "orderId"='pos'`;
  const linesBefore=await rowSnapshot();
  const auditCount=async()=>Number((await db.$queryRaw`SELECT COUNT(*) AS count FROM "StoreOperatorAudit" WHERE "eventType"='INVOICE_LINE_CORRECTED'`)[0].count);
  const auditBefore=await auditCount();
  const payload={...draft,reopenVersion:Number(draft.reopenVersion),snapshot:linesBefore.map(row=>({id:row.id,updatedAt:row.updatedAt.toISOString()})),
    updates:[{id:'line-pos',patch:{description:'Must roll back'}}],additions:[{productId:'missing-product',description:'Invalid second operation'}],deletions:[]};
  const failedTransfer=await invoke(transferLines,'invoices.edit',payload);
  assert.equal(failedTransfer.failure?.status,404);
  assert.deepEqual(await rowSnapshot(),linesBefore);
  assert.equal(await auditCount(),auditBefore);
  const savedTransfer=await invoke(transferLines,'invoices.edit',{...payload,additions:[],updates:[{id:'line-pos',patch:{description:'Reviewed store-only line'}}]});
  assert.ifError(savedTransfer.failure);
  assert.equal(savedTransfer.result.count,1);
  const draftSnapshot=async()=>(await rowSnapshot()).map(row=>({id:row.id,updatedAt:row.updatedAt.toISOString()}));
  const unmatched=await invoke(transferLines,'invoices.edit',{...payload,snapshot:await draftSnapshot(),updates:[],
    additions:[{description:'Reviewed unmatched product',supplierCode:'MANUAL-5',quantity:1,unitCost:5.5,vatRate:13}]});
  assert.ifError(unmatched.failure);
  assert.equal(unmatched.result.count,1);
  const [unmatchedId]=unmatched.result.addedIds;
  assert.deepEqual(await db.$queryRaw`SELECT "orderId","productId","resolutionStatus","supplierCode" FROM "PurchaseOrderLine" WHERE "id"=${unmatchedId}`,
    [{orderId:'pos',productId:null,resolutionStatus:'UNRESOLVED',supplierCode:'MANUAL-5'}]);
  assert.equal(await f.snapshot(),beforeApproval);
  // 28/12/2026: the excise row moves into an unmatched item, which stays unmatched.
  const tax=await invoke(transferLines,'invoices.edit',{...payload,snapshot:await draftSnapshot(),updates:[],
    additions:[{description:'Ειδικός Φόρος Κατανάλωσης',supplierCode:'ΕΦΚ',quantity:1,unitCost:1.3,vatRate:13}]});
  assert.ifError(tax.failure);
  const orderGross=async()=>Number((await db.$queryRaw`SELECT ROUND(SUM("grossAmount")::numeric,4) AS total FROM "PurchaseOrderLine" WHERE "orderId"='pos'`)[0].total),grossBefore=await orderGross();
  const moved=await invoke(transferLines,'invoices.edit',{...payload,snapshot:await draftSnapshot(),updates:[{id:unmatchedId,patch:{exciseTotal:1.3}}],additions:[],deletions:tax.result.addedIds});
  assert.ifError(moved.failure);
  const [taxed]=await db.$queryRaw`SELECT "exciseTotal","netAmount","productId","resolutionStatus" FROM "PurchaseOrderLine" WHERE "id"=${unmatchedId}`;
  assert.deepEqual([Number(taxed.exciseTotal),Number(taxed.netAmount),taxed.productId,taxed.resolutionStatus],[1.3,5.5,null,'UNRESOLVED']);
  assert.equal(await orderGross(),grossBefore);assert.equal(await f.snapshot(),beforeApproval);
  const cleanup=await invoke(transferLines,'invoices.edit',{...payload,snapshot:await draftSnapshot(),updates:[],additions:[],deletions:[unmatchedId]});
  assert.ifError(cleanup.failure);
  const handlers={},router={use:()=>{},post:()=>{},delete:()=>{},patch:(path,h)=>handlers[path]=h};
  await installPurchaseAlertFixture(db);
  const posting=(await readFile(new URL('../src/routes/purchase-order-posting-guard.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace('export default router;','return router;');
  const {applyPackStockCorrectionInTransaction}=await invoicePackPostingFixture(db,requireStaffAction);
  const bindings={recordSupplierPurchaseChanges,applyPackStockCorrectionInTransaction,Router:()=>router,crypto,prisma:db,requireStaffAction,...common,...shelfLabels};new Function(...Object.keys(bindings),posting)(...Object.values(bindings));
  const approve=(status='FINAL')=>invoke(handlers['/:orderId'],'invoices.approve',{status});
  assert.equal((await approve()).failure?.status,403);assert.equal(await f.snapshot(),beforeApproval);
  await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"='["invoices.read","invoices.edit","invoices.approve"]'::jsonb`;
  assert.equal((await approve()).result.awaitingInvoice,true);
  assert.equal(await f.snapshot(),beforeApproval);
  const results=await Promise.all([approve('INVOICED'),approve('INVOICED')]);for(const r of results){assert.ifError(r.failure);assert.equal(r.result.status,'INVOICED')}
  assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) AS count FROM "StockMovement"`)[0].count),1);
  assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) AS count FROM "InvoiceStockPosting"`)[0].count),1);
  assert.equal((await db.$queryRaw`SELECT "createdByUserId" FROM "StockMovement"`)[0].createdByUserId,'delegated');
  const stocks=await db.$queryRaw`SELECT "storeId","currentStock" FROM "StoreProduct" ORDER BY "storeId"`;assert.deepEqual(stocks.map(r=>[r.storeId,Number(r.currentStock)]),[['control',20],['s',13]]);
  assert.equal((await invoke(edit,'invoices.edit',{description:'Forbidden after posting'})).failure?.code,'STAFF_DRAFT_CLOSED');
  const after=await f.snapshot();await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "active"=false`;
  assert.equal((await approve()).failure?.status,403);assert.equal(await f.snapshot(),after);
  assert.equal((await db.$queryRaw`SELECT "role" FROM "User" WHERE "id"='delegated'`)[0].role,'EMPLOYEE');
 }finally{await f.close()}
});
