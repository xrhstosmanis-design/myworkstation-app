import test from 'node:test';
import assert from 'node:assert/strict';
import {createStoredMyDataReviewDraft} from '../src/mydata-original.js';
import {invoiceDbFixture,isolatedInvoiceDb} from './helpers/invoice-common-draft-fixture.js';

// Synthetic identities only. Owner request 28/12/2026: documents before 01/12 that
// were fetched from myDATA but never became drafts (unknown supplier, or PDF already stored).
const xml='<invoiceDetails><itemDescr>Verified row</itemDescr><quantity>3</quantity><measurementUnit>1</measurementUnit><netValue>3</netValue><vatCategory>2</vatCategory><vatAmount>0.39</vatAmount></invoiceDetails>';
const scope={companyId:'c',storeId:'s',inboxId:'inbox',actorId:'owner'};
const owner={...scope,allowMissingSupplier:true,includeStoredPdf:true};
async function received(f,{pdf,supplier}){
  await f.seed({pos:false,mydata:false,payment:false});
  await f.db.$executeRaw`ALTER TABLE "MyDataInboundDocument" ADD COLUMN "totalNet" NUMERIC, ADD COLUMN "totalVat" NUMERIC, ADD COLUMN "currency" TEXT`;
  await f.db.$executeRaw`ALTER TABLE "PurchaseOrderLine" ADD COLUMN "initialUnitCost" NUMERIC`;
  await f.db.$executeRaw`ALTER TABLE "AiReaderJob" ADD COLUMN "localConfidence" NUMERIC, ADD COLUMN "requestedByUserId" TEXT`;
  await f.db.$executeRaw`UPDATE "MyDataInboundDocument" SET "totalNet"=3,"totalVat"=0.39,"rawPayload"=jsonb_build_object('source','AADE_MYDATA_PRODUCTION','xml',${xml}::text)`;
  await f.db.$executeRaw`UPDATE "DocumentInbox" SET "status"='RECEIVED'`;
  await f.db.$executeRaw`DELETE FROM "AiReaderJob"`;
  if(!pdf)await f.db.$executeRaw`UPDATE "DocumentInbox" SET "attachmentId"=NULL`;
  if(!supplier)await f.db.$executeRaw`DELETE FROM "Supplier"`;
}
const orders=f=>f.db.$queryRaw`SELECT o."id",o."status",o."supplierId",o."invoiceNumber",d."status" AS "documentStatus",d."totalGross"::float8 AS gross,
  (SELECT COUNT(*)::int FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id") AS lines FROM "PurchaseOrder" o JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId"`;

for(const [name,setup] of [['stored PDF, unknown supplier',{pdf:true,supplier:false}],['stored PDF, known supplier',{pdf:true,supplier:true}],['no PDF, unknown supplier',{pdf:false,supplier:false}]])
test('owner request makes one review draft: '+name,{skip:!isolatedInvoiceDb()},async()=>{
  const f=await invoiceDbFixture();try{
    await received(f,setup);const before=await f.snapshot();
    // Without the explicit owner request nothing changes.
    await assert.rejects(createStoredMyDataReviewDraft(f.db,scope),setup.pdf?/ροή πρωτοτύπου/:/μοναδικός ενεργός προμηθευτής/);
    assert.equal((await orders(f)).length,0);
    const result=await createStoredMyDataReviewDraft(f.db,owner);
    const [draft,...rest]=await orders(f);assert.equal(rest.length,0);
    assert.equal(result.purchaseOrderId,draft.id);
    assert.deepEqual([draft.status,draft.documentStatus,draft.supplierId,draft.invoiceNumber,draft.gross,draft.lines],
      ['NEW','DRAFT',setup.supplier?'sup':null,'21-ΤΔΑ 6836',3.39,1]);
    assert.equal((await f.db.$queryRaw`SELECT "status" FROM "DocumentInbox"`)[0].status,'IN_REVIEW');
    assert.equal(await f.snapshot(),before,'no stock, movement or payment change');
    // A repeat never makes a second draft.
    await createStoredMyDataReviewDraft(f.db,owner).catch(()=>{});
    assert.equal((await orders(f)).length,1);
  }finally{await f.close()}
});
