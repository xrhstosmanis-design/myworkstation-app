import test from 'node:test';
import assert from 'node:assert/strict';
import {findCombinedParts} from '../src/lib/invoice-combined-duplicate.js';
import {assertInvoiceStockAvailable} from '../src/lib/invoice-common-draft.js';
import {invoiceDbFixture,isolatedInvoiceDb} from './helpers/invoice-common-draft-fixture.js';

const line=(productId,pieces)=>({productId,supplierCode:'C'+productId,description:'ITEM '+productId,pieces});
const invoice=(id,totalGross,...lines)=>({id,documentNumber:id,totalGross,lines});
const a=invoice('176625',40.49,line('1',3),line('2',5)),b=invoice('176626',651.49,line('3',10),line('4',60),line('5',10)),c=invoice('176629',182.26,line('6',24),line('7',72));
const all=invoice('2533',874.24,...a.lines,...b.lines,...c.lines);
const ids=parts=>parts&&parts.map(p=>p.id).sort();

test('one photographed purchase equal to several myDATA invoices is found, everything else is left alone',()=>{
 assert.deepEqual(ids(findCombinedParts(all,[a,b,c])),['176625','176626','176629']);
 for(const part of [a,b,c])assert.deepEqual(ids(findCombinedParts(all,[a,b,c],{required:part.id})),['176625','176626','176629']);
 // An unrelated invoice of the same days does not hide it and is never one of its parts.
 const extra=invoice('9',10,line('8',1)),similar=invoice('10',20,line('3',10));
 assert.deepEqual(ids(findCombinedParts(all,[extra,similar,a,b,c])),['176625','176626','176629']);
 assert.equal(findCombinedParts(all,[a,b,c,extra],{required:'9'}),null);
 assert.equal(findCombinedParts(all,[a,b,c,similar],{required:'10'}),null);
 // A missing part, other pieces, other total, a single match or too few products are not proof.
 assert.equal(findCombinedParts(all,[a,b]),null);
 assert.equal(findCombinedParts(all,[a,b,{...c,lines:[line('6',23),line('7',72)]}]),null);
 assert.equal(findCombinedParts({...all,totalGross:874.5},[a,b,c]),null);
 assert.equal(findCombinedParts(all,[{...all,id:'x'}]),null);
 assert.equal(findCombinedParts(invoice('s',2,line('1',2)),[invoice('p',1,line('1',1)),invoice('q',1,line('1',1))]),null);
 // The same product in two parts adds up; unmatched lines are matched by supplier code.
 const p=invoice('p',5,line('1',2),line('2',1)),q=invoice('q',7,line('1',3),line('3',1));
 assert.deepEqual(ids(findCombinedParts(invoice('t',12,line('1',5),line('2',1),line('3',1)),[p,q])),['p','q']);
 assert.deepEqual(ids(findCombinedParts(all,[a,b,{...c,lines:c.lines.map(l=>({...l,productId:null}))}])),['176625','176626','176629']);
});

test('posting stops for both sides, and not without distinct myDATA documents, supplier and dates',{skip:!isolatedInvoiceDb(),timeout:60000},async()=>{
 const f=await invoiceDbFixture();try{
  const {db}=f;
  for(const x of [a,b,c,all]){
   const number=x===all?'2533':'ΤΔΠΤΛ '+x.id;
   await db.$executeRaw`INSERT INTO "PurchaseDocument"("id","companyId","storeId","supplierId","documentType","documentNumber","documentDate","totalGross","status","sourceType","settlementMode") VALUES(${'d-'+x.id},'c','s','sup','INVOICE',${number},'2026-12-18T00:00:00Z'::timestamptz,${x.totalGross},'DRAFT','POS_OCR_DRAFT','CREDIT')`;
   await db.$executeRaw`INSERT INTO "PurchaseOrder"("id","companyId","storeId","supplierId","status","invoiceNumber","sourceType","sourceDocumentId") VALUES(${x.id},'c','s','sup','NEW',${number},'POS_OCR_DRAFT',${'d-'+x.id})`;
   for(const [i,l] of x.lines.entries())await db.$executeRaw`INSERT INTO "PurchaseOrderLine"("id","orderId","productId","supplierCode","description","quantity","unitCost","netAmount","vatRate","vatAmount","grossAmount") VALUES(${x.id+'-'+i},${x.id},${l.productId},${l.supplierCode},${l.description},${l.pieces},1,1,24,.24,1.24)`;
   if(x!==all)await db.$executeRaw`INSERT INTO "MyDataInboundDocument"("id","companyId","storeId","inboxId","mark","issuerVat","series","documentNumber","issueDate","totalGross","rawPayload") VALUES(${'m-'+x.id},'c','s',${'i-'+x.id},${'400016438'+x.id},'099999999','ΤΔΠΤΛ',${x.id},'2026-12-18T00:00:00Z'::timestamptz,${x.totalGross},${JSON.stringify({mydataDraftOrderId:x.id,mydataDraftDocumentId:'d-'+x.id})}::jsonb)`;
  }
  const post=id=>db.$transaction(tx=>assertInvoiceStockAvailable(tx,{companyId:'c',storeId:'s',sourceDocumentId:'d-'+id,orderId:id}));
  const stops=error=>error.status===409&&error.code==='INVOICE_COMBINED_DUPLICATE'&&/2533/.test(error.message)&&/176625/.test(error.message)&&Boolean(error.duplicateOf?.documentId);
  for(const id of ['2533','176625','176626','176629'])await assert.rejects(post(id),stops,id);
  for(const [change,undo] of [
   [`UPDATE "MyDataInboundDocument" SET "rawPayload"='{}' WHERE "id"='m-176625'`,`UPDATE "MyDataInboundDocument" SET "rawPayload"='{"mydataDraftOrderId":"176625"}' WHERE "id"='m-176625'`],
   [`UPDATE "PurchaseDocument" SET "supplierId"='other' WHERE "id"='d-2533'`,`UPDATE "PurchaseDocument" SET "supplierId"='sup' WHERE "id"='d-2533'`],
   [`UPDATE "PurchaseDocument" SET "documentDate"='2026-12-25T00:00:00Z' WHERE "id"='d-2533'`,`UPDATE "PurchaseDocument" SET "documentDate"='2026-12-18T00:00:00Z' WHERE "id"='d-2533'`],
   [`UPDATE "PurchaseOrder" SET "status"='CANCELLED' WHERE "id"='176626'`,`UPDATE "PurchaseOrder" SET "status"='NEW' WHERE "id"='176626'`]
  ]){await db.$executeRawUnsafe(change);await post('2533');await post('176629');await db.$executeRawUnsafe(undo);}
  await assert.rejects(post('2533'),stops);
  // After the photographed one is cancelled the real invoices continue.
  await db.$executeRawUnsafe(`UPDATE "PurchaseOrder" SET "status"='CANCELLED' WHERE "id"='2533'`);
  for(const id of ['176625','176626','176629'])await post(id);
 }finally{await f.close();}
});
