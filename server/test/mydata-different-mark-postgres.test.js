import test from 'node:test';
import assert from 'node:assert/strict';
import * as common from '../src/lib/invoice-common-draft.js';
import {createStoredMyDataReviewDraft} from '../src/mydata-original.js';
import {invoiceDbFixture,isolatedInvoiceDb,installPurchaseAlertFixture} from './helpers/invoice-common-draft-fixture.js';

// 31/12/2026 (Πανόρμου): a look-alike that is already the draft of ANOTHER myDATA document
// (own, different MARK) must not stop the new draft. Synthetic identities only.
const scope={companyId:'c',storeId:'s',inboxId:'inbox',actorId:'owner'},owner={...scope,allowMissingSupplier:true,includeStoredPdf:true,includeCredits:true};
const skip={skip:!isolatedInvoiceDb()};
const xml='<invoiceDetails><itemDescr>Verified row</itemDescr><quantity>3</quantity><measurementUnit>1</measurementUnit><netValue>3</netValue><vatCategory>2</vatCategory><vatAmount>0.39</vatAmount></invoiceDetails>';
// The new document is 21-ΤΔΑ 6836, 12/10, 3,39 €. "existing" is what is already in the store.
async function fixture({number='21-ΤΔΑ 6835',series='21-ΤΔΑ',documentNumber='6835',type='INVOICE',mark='400015624300001',gross=3.39,newType='1.1',linked=true,status='NEW'}={}){
  const f=await invoiceDbFixture(),run=(...a)=>f.db.$executeRaw(...a);
  await f.seed({mydata:false,payment:false,posLines:1});
  await run`ALTER TABLE "MyDataInboundDocument" ADD COLUMN "totalNet" NUMERIC, ADD COLUMN "totalVat" NUMERIC, ADD COLUMN "currency" TEXT`;
  await run`ALTER TABLE "PurchaseOrderLine" ADD COLUMN "initialUnitCost" NUMERIC`;
  await run`ALTER TABLE "AiReaderJob" ADD COLUMN "localConfidence" NUMERIC, ADD COLUMN "requestedByUserId" TEXT`;
  await run`DELETE FROM "AiReaderJob"`;
  await run`UPDATE "DocumentInbox" SET "status"='RECEIVED',"attachmentId"=NULL`;
  await run`UPDATE "MyDataInboundDocument" SET "totalNet"=3,"totalVat"=0.39,"invoiceType"=${newType},"rawPayload"=jsonb_build_object('source','AADE_MYDATA_PRODUCTION','xml',${xml}::text)`;
  await run`UPDATE "PurchaseOrder" SET "invoiceNumber"=${number},"status"=${status}`;
  await run`UPDATE "PurchaseDocument" SET "documentNumber"=${number},"documentType"=${type},"totalGross"=${gross}`;
  if(linked)await run`INSERT INTO "MyDataInboundDocument"("id","companyId","storeId","inboxId","mark","issuerVat","series","documentNumber","issueDate","invoiceType","totalGross","rawPayload")
    VALUES('m2','c','s','inbox2',${mark},'099999999',${series},${documentNumber},'2026-10-12',${type==='INVOICE'?'1.1':'5.2'},${gross},'{"mydataDraftOrderId":"pos","mydataDraftDocumentId":"d-pos"}')`;
  return f;
}
const drafts=f=>f.db.$queryRaw`SELECT o."id",o."description",d."id" AS "documentId",d."documentType" FROM "PurchaseOrder" o JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" WHERE o."id"<>'pos'`;

for(const [name,options,similar] of [
  ['same supplier, day and amount, other number',{},'21-ΤΔΑ 6835'],
  ['same final digits in another numeric series',{number:'143254530 6836',series:'143254530',documentNumber:'6836',gross:20.09},'143254530 6836'],
  ['credit note with the number of its invoice',{number:'21-ΤΔΑ 6836',documentNumber:'6836',newType:'5.2'},'21-ΤΔΑ 6836'],
  ['invoice after a credit note with the same number',{number:'21-ΤΔΑ 6836',documentNumber:'6836',type:'CREDIT_NOTE',gross:.2},'21-ΤΔΑ 6836'],
])test('another MARK gets its own draft, with a warning: '+name,skip,async()=>{
  const f=await fixture(options);try{
    const before=await f.snapshot(),existing=JSON.stringify(await f.db.$queryRaw`SELECT * FROM "PurchaseOrder" WHERE "id"='pos'`);
    const result=await createStoredMyDataReviewDraft(f.db,owner),[draft,...rest]=await drafts(f);
    assert.equal(result.reconciliationRequired,undefined);assert.equal(rest.length,0);assert.equal(result.purchaseOrderId,draft.id);
    assert.equal(draft.documentType,options.newType==='5.2'?'CREDIT_NOTE':'INVOICE');
    assert.ok(draft.description.includes(`ΠΡΟΣΟΧΗ: μοιάζει με ${similar} (άλλο ΜΑΡΚ)`),draft.description);
    assert.equal(await f.snapshot(),before);assert.equal(JSON.stringify(await f.db.$queryRaw`SELECT * FROM "PurchaseOrder" WHERE "id"='pos'`),existing);
  }finally{await f.close()}
});

test('a value credit with the same number does not stop the invoice',skip,async()=>{
  const f=await fixture({linked:false,status:'ARCHIVED'});try{
    await f.db.$executeRaw`UPDATE "PurchaseDocument" SET "status"='ARCHIVED'`;
    await f.db.$executeRaw`INSERT INTO "PurchaseDocument"("id","companyId","storeId","supplierId","documentType","documentNumber","totalGross","status","sourceType") VALUES('vc','c','s','sup','CREDIT_NOTE','21-ΤΔΑ 6836',0.2,'APPROVED','VALUE_CREDIT')`;
    assert.ok((await createStoredMyDataReviewDraft(f.db,owner)).purchaseOrderId);
    assert.equal((await drafts(f)).length,1);
  }finally{await f.close()}
});

for(const [name,options] of [
  ['the purchase has no MARK of its own (photo at the till)',{linked:false}],
  ['the other myDATA row has the same MARK',{mark:'400015624303633'}],
  ['the other myDATA row has no MARK',{mark:null}],
  ['same number and type under two MARKs is a correction',{number:'21-ΤΔΑ 6836',documentNumber:'6836',gross:9.99}],
  ['credit note without its own MARK',{number:'21-ΤΔΑ 6836',type:'CREDIT_NOTE',gross:.2,linked:false}],
])test('still stops for review: '+name,skip,async()=>{
  const f=await fixture(options);try{
    assert.equal((await createStoredMyDataReviewDraft(f.db,owner)).reconciliationRequired,true);
    assert.equal((await drafts(f)).length,0);
  }finally{await f.close()}
});

test('posting the look-alike still needs the explicit «not a duplicate», and only for that pair',skip,async()=>{
  const f=await fixture({status:'INVOICED'});try{
    await installPurchaseAlertFixture(f.db);
    await createStoredMyDataReviewDraft(f.db,owner);const [draft]=await drafts(f);
    const check=()=>f.db.$transaction(tx=>common.assertInvoiceStockAvailable(tx,{companyId:'c',storeId:'s',sourceDocumentId:draft.documentId,orderId:draft.id}));
    await assert.rejects(check(),e=>e.code==='INVOICE_DUPLICATE_REVIEW_REQUIRED'&&e.duplicateOf.orderId==='pos');
    await f.db.$executeRaw`INSERT INTO "StoreOperatorAudit"("id","companyId","storeId","actorId","eventType","details") VALUES('ack','c','s','owner','INVOICE_NOT_DUPLICATE_CONFIRMED',${JSON.stringify({sourceDocumentId:draft.documentId,otherKey:'DOC:d-pos'})}::jsonb)`;
    await check();
    // Without its own MARK the other purchase is again a possible POS/myDATA pair.
    await f.db.$executeRaw`DELETE FROM "MyDataInboundDocument" WHERE "id"='m2'`;
    await assert.rejects(check(),/δύο ενεργά πρόχειρα/);
  }finally{await f.close()}
});
