import test from 'node:test';
import assert from 'node:assert/strict';
import {lineEvidenceCandidates} from '../src/lib/invoice-line-evidence.js';
import {assertInvoiceStockAvailable} from '../src/lib/invoice-common-draft.js';
import {invoiceDbFixture,isolatedInvoiceDb} from './helpers/invoice-common-draft-fixture.js';

// ΜΟΥΧΑΛΗΣ 00 190762 (3/12) and 01 166479 (9/12): six flavours each, same price, same total, four in common.
const flavours={a:['SOUR APPLE','GRAPE','MANGO','CHERRY','X MANGO','X STRAWBERRY'],b:['CHERRY','GRAPE','SOUR APPLE','WATERMELON','X BLUEBERRY','MANGO']};
const identity={a:{series:'00',number:'190762',date:'2026-12-03',mark:'400016260231225'},b:{series:'01',number:'166479',date:'2026-12-09',mark:'400016327577328'}};
test('two look-alike purchases that each match their own myDATA document are not duplicates, any header doubt still blocks',{skip:!isolatedInvoiceDb(),timeout:60000},async()=>{
 const f=await invoiceDbFixture();try{
  const {db}=f;
  for(const id of ['a','b']){const x=identity[id],number=x.series+' '+x.number;
   await db.$executeRaw`INSERT INTO "PurchaseDocument"("id","companyId","storeId","supplierId","documentType","documentNumber","documentDate","totalGross","status","sourceType","settlementMode") VALUES(${'d-'+id},'c','s','sup','INVOICE',${number},${new Date(x.date)},95.16,'DRAFT','POS_OCR_DRAFT','CREDIT')`;
   await db.$executeRaw`INSERT INTO "PurchaseOrder"("id","companyId","storeId","supplierId","status","invoiceNumber","sourceType","sourceDocumentId") VALUES(${id},'c','s','sup','NEW',${number},'POS_OCR_DRAFT',${'d-'+id})`;
   for(const [i,name] of flavours[id].entries())await db.$executeRaw`INSERT INTO "PurchaseOrderLine"("id","orderId","productId","supplierCode","description","quantity","unitCost","netAmount","vatRate","vatAmount","grossAmount") VALUES(${id+i},${id},'p',${name},${'VEEV ONE '+name},6,2.131667,12.79,24,3.07,15.86)`;
   await db.$executeRaw`INSERT INTO "MyDataInboundDocument"("id","companyId","storeId","inboxId","mark","issuerVat","series","documentNumber","issueDate","totalGross","rawPayload") VALUES(${'m-'+id},'c','s',${'i-'+id},${x.mark},'099999999',${x.series},${x.number},${new Date(x.date)},95.16,${JSON.stringify({mydataDraftOrderId:id,mydataDraftDocumentId:'d-'+id})}::jsonb)`;
  }
  const row=async id=>(await db.$queryRaw`SELECT * FROM "MyDataInboundDocument" WHERE "id"=${'m-'+id}`)[0];
  const candidates=async id=>(await lineEvidenceCandidates(db,await row(id))).map(c=>c.orderId);
  const post=id=>db.$transaction(tx=>assertInvoiceStockAvailable(tx,{companyId:'c',storeId:'s',sourceDocumentId:'d-'+id}));
  const blocked=error=>error.code==='INVOICE_LINE_IDENTITY_REVIEW';
  assert.deepEqual(await candidates('a'),[]);assert.deepEqual(await candidates('b'),[]);
  await post('a');await post('b');
  // Every doubt restores the review: wrong number, date or total, no own myDATA document, the same MARK.
  for(const [change,undo] of [
   [`UPDATE "PurchaseDocument" SET "documentNumber"='166470' WHERE "id"='d-b'`,`UPDATE "PurchaseDocument" SET "documentNumber"='01 166479' WHERE "id"='d-b'`],
   [`UPDATE "PurchaseDocument" SET "documentDate"='2026-12-03T00:00:00Z' WHERE "id"='d-b'`,`UPDATE "PurchaseDocument" SET "documentDate"='2026-12-09T00:00:00Z' WHERE "id"='d-b'`],
   [`UPDATE "PurchaseDocument" SET "totalGross"=90 WHERE "id"='d-b'`,`UPDATE "PurchaseDocument" SET "totalGross"=95.16 WHERE "id"='d-b'`],
   [`UPDATE "MyDataInboundDocument" SET "rawPayload"='{}' WHERE "id"='m-b'`,`UPDATE "MyDataInboundDocument" SET "rawPayload"='{"mydataDraftOrderId":"b"}' WHERE "id"='m-b'`],
   [`UPDATE "MyDataInboundDocument" SET "mark"='400016260231225' WHERE "id"='m-b'`,`UPDATE "MyDataInboundDocument" SET "mark"='400016327577328' WHERE "id"='m-b'`]
  ]){
   await db.$executeRawUnsafe(change);
   assert.deepEqual(await candidates('a'),['b'],change);await assert.rejects(post('a'),blocked,change);
   await db.$executeRawUnsafe(undo);
  }
  assert.deepEqual(await candidates('a'),[]);
 }finally{await f.close();}
});
