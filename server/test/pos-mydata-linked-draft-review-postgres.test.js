import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {invoiceDbFixture,isolatedInvoiceDb} from './helpers/invoice-common-draft-fixture.js';
import {assertNoUnresolvedInbound} from '../src/lib/invoice-common-draft.js';
import {findMyDataPurchase} from '../src/lib/mydata-pos-receipt.js';
import {findCompetingPosDraftReview} from '../src/lib/pos-invoice-duplicate-review.js';
import {linkedMyDataDraftReview} from '../src/lib/pos-unpaid-mydata-review.js';

// Shape of the 21/12/2026 Ριζαρείου case: a provider without PDF, so myDATA
// created a stored-XML draft (sourceType POS_OCR_DRAFT, no attachment/job).
async function storedXmlFixture({paid=false}={}){
 const f=await invoiceDbFixture();
 await f.db.$executeRawUnsafe('CREATE TABLE "SupplierPaymentAllocation"("id" text,"companyId" text,"purchaseDocumentId" text,"settlementId" text)');
 await f.db.$executeRawUnsafe('CREATE TABLE "SupplierPaymentSettlement"("id" text,"companyId" text,"transactionId" text,"status" text)');
 await f.db.$executeRawUnsafe(`INSERT INTO "DocumentInbox"("id","companyId","storeId","attachmentId","status") VALUES('inbox','c','s',NULL,'IN_REVIEW')`);
 const raw=JSON.stringify({mydataViewerProvider:'AADE_STORED_XML',mydataDraftDocumentId:'d-x',mydataDraftOrderId:'o-x'});
 await f.db.$executeRaw`INSERT INTO "MyDataInboundDocument"("id","companyId","storeId","inboxId","mark","issuerVat","counterpartVat","series","documentNumber","issueDate","totalGross","rawPayload") VALUES('m','c','s','inbox','400016461555510','099999999','088888888','Β','9605',${new Date('2026-12-21')},7.5,${raw}::jsonb)`;
 await f.db.$executeRaw`INSERT INTO "PurchaseDocument"("id","companyId","storeId","supplierId","documentType","documentNumber","documentDate","totalGross","status","sourceType","purchaseOrderId","paymentTransactionId","settlementMode") VALUES('d-x','c','s','sup','INVOICE','Β 9605',${new Date('2026-12-21')},7.5,'DRAFT','POS_OCR_DRAFT','o-x',${paid?'payment':null},${paid?'PAID':null})`;
 await f.db.$executeRaw`INSERT INTO "PurchaseOrder"("id","companyId","storeId","supplierId","status","invoiceNumber","description","sourceType","sourceDocumentId") VALUES('o-x','c','s','sup','NEW','Β 9605','myDATA','POS_OCR_DRAFT','d-x')`;
 await f.db.$executeRaw`INSERT INTO "PurchaseOrderLine"("id","orderId","productId","supplierCode","description","quantity","unitCost","netAmount","vatRate","vatAmount","grossAmount") VALUES('l-x','o-x',NULL,'000MOSTR','MOGU MOGU STRAWBERRY 320ml',6,1.106667,6.64,13,.86,7.5)`;
 if(paid)await f.db.$executeRaw`INSERT INTO "StoreTransaction"("id","companyId","storeId","supplierId","type","amount","invoiceDocumentNumber") VALUES('payment','c','s','sup','SUPPLIER_PAYMENT',7.5,'Β 9605')`;
 return f;
}
const base={companyId:'c',storeId:'s',supplierId:'sup',supplierTaxId:'099999999',documentType:'INVOICE',totalGross:7.5};

// Mirrors the order of checks in POST /ai-reader/fast-duplicate-check.
async function precheck(db,identity){
 try{await assertNoUnresolvedInbound(db,identity)}catch(e){return 'UNRESOLVED:'+e.code}
 let match;try{match=await findMyDataPurchase(db,identity)}catch(e){return 'MYDATA:'+e.code}
 if(match)return 'MATCHED';
 const competing=await findCompetingPosDraftReview(db,identity);
 if(!competing)return 'CLEAR';
 const proposal=await linkedMyDataDraftReview(db,identity,competing);
 return proposal?'PROPOSAL:'+proposal.canonicalDocumentNumber+'|'+proposal.canonicalDocumentDate:'409';
}

test('canonical identity and the Latin-B printed series match the stored-XML myDATA draft',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await storedXmlFixture();try{
  for(const documentNumber of ['Β 9605','9605','Β9605','B9605','B 9605'])assert.equal(await precheck(f.db,{...base,documentNumber,documentDate:'2026-12-21'}),'MATCHED',documentNumber);
 }finally{await f.close()}
});

test('reaching the competing review against its own myDATA draft yields the confirmation proposal, not a dead-end 409',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await storedXmlFixture();try{
  const draft=await findCompetingPosDraftReview(f.db,{...base,documentNumber:'B 9605',documentDate:'2026-12-21'});
  assert.equal(draft?.id,'d-x');
  const proposal=await linkedMyDataDraftReview(f.db,{...base,documentNumber:'B 9605',documentDate:'2026-12-21'},draft);
  assert.equal(proposal.myDataHeaderReviewRequired,true);
  assert.equal(proposal.canonicalDocumentNumber,'Β 9605');
  assert.equal(proposal.canonicalDocumentDate,'2026-12-21');
  assert.equal(proposal.myDataMark,'400016461555510');
  // The POS then repeats the exact precheck with the canonical values.
  assert.equal(await precheck(f.db,{...base,documentNumber:proposal.canonicalDocumentNumber,documentDate:proposal.canonicalDocumentDate}),'MATCHED');
 }finally{await f.close()}
});

test('no proposal when the draft is already paid, for another amount, or not linked to myDATA',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await storedXmlFixture({paid:true});try{
  const id={...base,documentNumber:'B 9605',documentDate:'2026-12-21'};
  assert.equal(await linkedMyDataDraftReview(f.db,id,{id:'d-x'}),null,'paid');
  assert.equal(await linkedMyDataDraftReview(f.db,{...id,totalGross:9.5},{id:'d-x'}),null,'amount');
  assert.equal(await linkedMyDataDraftReview(f.db,id,{id:'other'}),null,'unlinked');
  assert.equal(await linkedMyDataDraftReview(f.db,{...id,supplierTaxId:'011111111'},{id:'d-x'}),null,'supplier');
 }finally{await f.close()}
});

test('the duplicate-check route returns the proposal before the review 409',async()=>{
 const source=await readFile(new URL('../src/routes/commerce-pos-v244.js',import.meta.url),'utf8');
 const at=source.indexOf('linkedMyDataDraftReview(prisma,identity,competingDraft)');
 assert.ok(at>0&&at<source.indexOf('code:"INVOICE_DUPLICATE_REVIEW_REQUIRED"'));
});

test('Latin look-alike series compare equal to the Greek myDATA series; different series stay different',async()=>{
 const {sameInvoiceNumber,invoiceNumberParts}=await import('../src/lib/invoice-common-draft.js');
 for(const v of ['B9605','B 9605','b-9605','Β 9605'])assert.equal(sameInvoiceNumber(v,'Β','9605'),true,v);
 for(const v of ['A 9605','ΤΔΑ 9605','C 9605'])assert.equal(sameInvoiceNumber(v,'Β','9605'),false,v);
 assert.deepEqual(invoiceNumberParts('TDA-1 006836'),invoiceNumberParts('ΤDΑ-1 6836'));
 assert.equal(invoiceNumberParts('ΑΝΕΥX 12').series,'ΑΝΕΥΧ');
 assert.equal(sameInvoiceNumber('9605','Β','9605'),true,'number without series still matches');
});
