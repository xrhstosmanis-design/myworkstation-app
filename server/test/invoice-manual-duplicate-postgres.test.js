import test from "node:test";
import assert from "node:assert/strict";
import {assertInvoiceStockAvailable} from "../src/lib/invoice-common-draft.js";
import {manualDuplicateError} from "../src/lib/invoice-manual-duplicate.js";
import {invoiceDbFixture,isolatedInvoiceDb} from "./helpers/invoice-common-draft-fixture.js";

const native={skip:!isolatedInvoiceDb()};
const order=async(db,{id,number=null,gross=107.07,status="NEW",source=null,date="2026-12-24",supplier="sup",store="s",type="INVOICE"})=>{
 if(source)await db.$executeRaw`INSERT INTO "PurchaseDocument"("id","companyId","storeId","supplierId","documentType","documentNumber","documentDate","totalGross","status","sourceType","purchaseOrderId") VALUES(${source},'c',${store},${supplier},${type},${number},${new Date(date)},${gross},'DRAFT','POS_OCR_DRAFT',${id})`;
 await db.$executeRaw`INSERT INTO "PurchaseOrder"("id","companyId","storeId","supplierId","status","invoiceNumber","sourceType","sourceDocumentId","createdAt") VALUES(${id},'c',${store},${supplier},${status},${number},${source?"POS_OCR_DRAFT":null},${source},${new Date(date)})`;
 await db.$executeRaw`INSERT INTO "PurchaseOrderLine"("id","orderId","productId","description","quantity","unitCost","netAmount","vatRate","vatAmount","grossAmount") VALUES(${"l-"+id},${id},'p','ΕΙΔΟΣ',1,${gross},${gross},0,0,${gross})`;
};
const check=(db,orderId,sourceDocumentId)=>db.$transaction(tx=>assertInvoiceStockAvailable(tx,{companyId:"c",storeId:"s",sourceDocumentId,orderId,allowReopenedOrder:true}));
const scenario=async(manual,original,extra=()=>{})=>{
 const f=await invoiceDbFixture();
 try{
  await order(f.db,{id:"manual",...manual});await order(f.db,{id:"mydata",source:"d-mydata",...original});await extra(f.db);
  const run=async(id,source)=>{try{await check(f.db,id,source);return null}catch(error){return error}};
  return {fromMyData:await run("mydata","d-mydata"),fromManual:await run("manual","manual")};
 }finally{await f.close()}
};

test("a manual invoice and its myDATA original are one invoice in both directions",native,async()=>{
 for(const [manual,original] of [
  [{number:"32735",status:"INVOICED"},{number:"0 32735"}],
  [{number:"6305",status:"INVOICED",gross:67.48},{number:"ΤΔΑ 6305",gross:67.47}],
  [{number:null,status:"INVOICED",gross:80,date:"2026-12-28"},{number:"ΤΑV1_ 4598",gross:80,date:"2026-12-28"}]
 ]){
  const {fromMyData,fromManual}=await scenario(manual,original);
  assert.equal(fromMyData?.code,"INVOICE_DUPLICATE_REVIEW_REQUIRED",original.number);assert.equal(fromMyData.status,409);
  assert.equal(fromMyData.duplicateOf.orderId,"manual");
  assert.equal(fromManual?.duplicateOf?.orderId,"mydata",original.number);
 }
});

test("different invoices of the same supplier still pass",native,async()=>{
 for(const [label,manual,original] of [
  ["other number",{number:"32734",status:"INVOICED"},{number:"0 32735"}],
  ["other total",{number:"32735",status:"INVOICED",gross:107.20},{number:"0 32735"}],
  ["other printed series",{number:"ΠΤΔ 100",status:"INVOICED"},{number:"ΤΔΑ 100"}],
  ["no number, another week",{number:null,status:"INVOICED",date:"2026-12-17"},{number:"0 32735"}],
  ["number reused next year",{number:"32735",status:"INVOICED",date:"2025-12-24"},{number:"0 32735"}],
  ["credit note",{number:"32735",status:"INVOICED"},{number:"0 32735",type:"CREDIT_NOTE"}],
  ["cancelled",{number:"32735",status:"CANCELLED"},{number:"0 32735"}],
  ["archived",{number:"32735",status:"ARCHIVED"},{number:"0 32735"}],
  ["other store",{number:"32735",status:"INVOICED",store:"control"},{number:"0 32735"}],
  ["other supplier",{number:"32735",status:"INVOICED",supplier:"sup2"},{number:"0 32735"}]
 ]){
  const f=await scenario(manual,original,db=>db.$executeRawUnsafe(`INSERT INTO "Supplier"("id","companyId","taxId","name") VALUES('sup2','c','088888888','Other')`));
  assert.equal(f.fromMyData,null,label);
 }
});

test("the owner's explicit «not a duplicate» releases only that pair",native,async()=>{
 const {fromMyData}=await scenario({number:"32735",status:"INVOICED"},{number:"0 32735"},async db=>{
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT,"storeId" TEXT,"operatorId" TEXT,"actorId" TEXT,"eventType" TEXT,"details" JSONB,"createdAt" TIMESTAMPTZ DEFAULT NOW())`);
  await db.$executeRaw`INSERT INTO "StoreOperatorAudit"("id","companyId","storeId","actorId","eventType","details") VALUES('a','c','s','u','INVOICE_NOT_DUPLICATE_CONFIRMED',${JSON.stringify({sourceDocumentId:"d-mydata",otherKey:"DOC:manual"})}::jsonb)`;
 });
 assert.equal(fromMyData,null);
});

test("the message names the other invoice and says what to do",()=>{
 const row={id:"o",status:"INVOICED",invoiceNumber:"32735",createdAt:"2026-12-24T08:04:00Z",gross:"107.07"};
 assert.match(manualDuplicateError(row).message,/το 32735 της 24\/12\/2026 \(107,07 €\).*έχει ήδη περαστεί χειροκίνητα.*μην το περάσεις ξανά/);
 assert.match(manualDuplicateError({...row,invoiceNumber:null}).message,/χωρίς αριθμό τιμολογίου.*συμπλήρωσε πρώτα τον αριθμό/);
 assert.match(manualDuplicateError({...row,status:"NEW",sourceDocumentId:"d"}).message,/περιμένει ως πρόχειρο από το myDATA/);
});
