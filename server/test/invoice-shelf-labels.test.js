import test from "node:test";
import assert from "node:assert/strict";
import {JSDOM} from "jsdom";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import crypto from "node:crypto";
import * as shelfLabels from "../src/services/invoice-shelf-labels.js";
import * as common from "../src/lib/invoice-common-draft.js";
import * as reopen from "../src/services/purchase-order-reopen.js";
import {recordSupplierPurchaseChanges} from "../src/services/purchase-cost-increase-event.js";
import {invoiceDbFixture,invoicePackPostingFixture,installPurchaseAlertFixture} from "./helpers/invoice-common-draft-fixture.js";
import {mappingConfirmationUserId} from "../src/lib/supplier-mapping-confirmation-actor.js";
import {previewInvoiceProduct,confirmInvoiceProduct} from "../src/lib/invoice-product-preparation.js";
import {fixture,isolated} from "./helpers/invoice-product-preparation-fixture.js";
import {invoiceShelfLabelReason,readInvoiceShelfLabels,saveInvoiceShelfLabels,readInvoiceCreatedProductIds} from "../src/services/invoice-shelf-labels.js";
import {installInvoiceShelfLabels} from "../../client/src/components/commerce/invoiceShelfLabels.js";

const order = {id:"invoice",companyId:"company",storeId:"store",status:"FINAL",reopenVersion:2};
const barcode = "5201219000118";

test('native production posting route captures prepared NEW while unchanged existing cards remain outside suggestions',{skip:!isolated()},async()=>{
 for(const mode of ['NEW','EXISTING']){
  const f=await invoiceDbFixture();try{
   await f.seed({mydata:false,posLines:1,payment:false});
   await f.db.$executeRawUnsafe('DELETE FROM "MyDataInboundDocument"');
   await reopen.ensurePurchaseOrderReopenSchema(f.db);
   await installPurchaseAlertFixture(f.db);
   await f.db.$executeRaw`UPDATE "Product" SET "salePrice"=2 WHERE "id"='p'`;
   await f.db.$executeRaw`UPDATE "StoreProduct" SET "salePrice"=2 WHERE "id"='stock'`;
   const pack=await invoicePackPostingFixture(f.db);
   await f.db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","actorId","eventType","details") VALUES (${randomUUID()},'c','s','owner','INVOICE_PRODUCT_PREPARED',${JSON.stringify({mode,result:{orderId:'pos',productId:'p'}})}::jsonb)`;
   const handlers={},router={use(){},post(){},delete(){},patch:(path,...callbacks)=>{handlers[path]=callbacks.at(-1)}};
   const deps={Router:()=>router,prisma:f.db,crypto,recordSupplierPurchaseChanges,...common,...reopen,...shelfLabels,applyPackStockCorrectionInTransaction:pack.applyPackStockCorrectionInTransaction};
   const source=readFileSync(new URL('../src/routes/purchase-order-posting-guard.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export default router;','return router;');
   new Function(...Object.keys(deps),source)(...Object.values(deps));
   const call=async status=>{let result,failure;await handlers['/:orderId']({params:{orderId:'pos'},body:{status,expectedReopenVersion:0},user:{id:'owner',companyId:'c',role:'OWNER',fullName:'Fixture owner'}},{json:value=>(result=value)},error=>{failure=error});assert.ifError(failure);return result};
   assert.equal((await call('FINAL')).awaitingInvoice,true);
   assert.equal((await f.db.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "eventType"='INVOICE_SHELF_LABEL_SUGGESTIONS'`).length,0);
   assert.equal((await call('INVOICED')).status,'INVOICED');
   const [capture]=await f.db.$queryRaw`SELECT "details" FROM "StoreOperatorAudit" WHERE "eventType"='INVOICE_SHELF_LABEL_SUGGESTIONS'`;
   assert.deepEqual(capture.details.suggestions,mode==='NEW'?[{productId:'p',reason:'NEW_PRODUCT',previousPrice:null,appliedPrice:2}]:[]);
  }finally{await f.close()}
 }
});

test('native prepared NEW card remains a new invoice label despite its existing zero-stock store card',{skip:!isolated()},async()=>{
 const f=await fixture();try{
  await f.db.$executeRawUnsafe('ALTER TABLE "StoreOperatorAudit" ADD COLUMN "createdAt" timestamptz DEFAULT NOW()');
  const user={id:'owner',companyId:'company',role:'OWNER'};
  const source=readFileSync(new URL('../src/routes/purchase-order-ocr-resolution.js',import.meta.url),'utf8');
  const learning=new Function('id','mappingConfirmationUserId',source.slice(source.indexOf('async function learnSupplierMapping('),source.indexOf('registerInvoiceProductPreparation(router,'))+';return learnSupplierMapping;')(()=>randomUUID(),mappingConfirmationUserId);
  const economics=()=>f.db.$queryRaw`SELECT "quantity","unitCost","netAmount","exciseTotal","vatRate","grossAmount" FROM "PurchaseOrderLine" WHERE "id"='line'`;
  const before=await economics(),proposal=await previewInvoiceProduct(f.db,user,'order','line','store');
  const result=await confirmInvoiceProduct(f.db,user,'order','line',{requestId:randomUUID(),storeId:'store',version:proposal.version,reviewed:true,mode:'NEW',name:proposal.proposal.name,barcode:'9906120600025',categoryId:'cat',subcategoryId:'sub',vatDepartmentId:'vat13',salePrice:2,allowPosPriceChange:true,unit:'PIECE'},learning);
  const posted={id:'order',companyId:'company',storeId:'store',status:'INVOICED',reopenVersion:0};
  const [storeCard]=await f.db.$queryRaw`SELECT "currentStock","salePrice" FROM "StoreProduct" WHERE "storeId"='store' AND "productId"=${result.productId}`;
  assert.equal(Number(storeCard.currentStock),0);assert.equal(Number(storeCard.salePrice),2);
  const created=await readInvoiceCreatedProductIds(f.db,posted);
  assert.deepEqual([...created],[result.productId]);
  const reason=invoiceShelfLabelReason({newAtStore:!storeCard||(!posted.reopenVersion&&created.has(result.productId)),previousPrice:2,appliedPrice:2});
  assert.equal(reason,'NEW_PRODUCT');
  await saveInvoiceShelfLabels(f.db,{order:posted,actor:user,suggestions:[{productId:result.productId,reason,previousPrice:null,appliedPrice:2}]});
  const labels=await readInvoiceShelfLabels(f.db,posted,async()=>({}));
  assert.equal(labels.status,'READY');assert.equal(labels.items.length,1);assert.equal(labels.suggestions.length,1);
  assert.equal(labels.suggestions[0].reason,'NEW_PRODUCT');assert.equal(labels.suggestions[0].barcode,'9906120600025');assert.equal(labels.suggestions[0].price,2);
  assert.equal(labels.items.filter(x=>x.reason==='RETAIL_CHANGED').length,0);
  assert.deepEqual(await economics(),before);
  assert.deepEqual(await f.db.$queryRaw`SELECT "quantity" FROM "StockMovement"`,[]);
  assert.equal(Number((await f.db.$queryRaw`SELECT "currentStock" FROM "StoreProduct" WHERE "productId"=${result.productId}`)[0].currentStock),0);
  assert.deepEqual([...await readInvoiceCreatedProductIds(f.db,{...posted,reopenVersion:1})],[]);
  assert.equal((await readInvoiceShelfLabels(f.db,{...posted,reopenVersion:1},async()=>({}))).status,'NO_CAPTURE');
  assert.equal((await readInvoiceShelfLabels(f.db,posted,async()=>({}))).suggestions[0].reason,'NEW_PRODUCT','original capture remains intact');
 }finally{await f.close()}
});

test('native created-card audit lookup isolates preparation mode and invoice scope while retaining legacy creation',{skip:!isolated()},async()=>{
 const f=await fixture();try{
  const scoped={id:'order',companyId:'company',storeId:'store',reopenVersion:0};
  const prepared=(productId,extra={})=>({mode:'NEW',result:{orderId:'order',productId},...extra});
  const cases=[
   ['valid','company','store','INVOICE_PRODUCT_PREPARED',prepared('prepared')],
   ['legacy','company','store','INVOICE_LINE_PRODUCT_CREATED',{orderId:'order',productId:'legacy'}],
   ['existing','company','store','INVOICE_PRODUCT_PREPARED',prepared('existing',{mode:'EXISTING'})],
   ['tenant','foreign','store','INVOICE_PRODUCT_PREPARED',prepared('foreign-company')],
   ['store','company','control','INVOICE_PRODUCT_PREPARED',prepared('foreign-store')],
   ['order','company','store','INVOICE_PRODUCT_PREPARED',{mode:'NEW',result:{orderId:'another',productId:'foreign-order'}}],
   ['flat','company','store','INVOICE_PRODUCT_PREPARED',{mode:'NEW',orderId:'order',productId:'flat'}],
   ['missing','company','store','INVOICE_PRODUCT_PREPARED',{mode:'NEW',result:{orderId:'order'}}],
   ['blank','company','store','INVOICE_PRODUCT_PREPARED',prepared(' ')],
   ['number','company','store','INVOICE_PRODUCT_PREPARED',prepared(123)],
   ['old-tenant','foreign','store','INVOICE_LINE_PRODUCT_CREATED',{orderId:'order',productId:'old-foreign'}],
   ['old-store','company','control','INVOICE_LINE_PRODUCT_CREATED',{orderId:'order',productId:'old-store'}],
   ['old-order','company','store','INVOICE_LINE_PRODUCT_CREATED',{orderId:'another',productId:'old-order'}]
  ];
  for(const [id,companyId,storeId,eventType,details] of cases)await f.db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","eventType","details") VALUES (${id},${companyId},${storeId},${eventType},${JSON.stringify(details)}::jsonb)`;
  assert.deepEqual([...await readInvoiceCreatedProductIds(f.db,scoped)].sort(),['legacy','prepared']);
  assert.deepEqual([...await readInvoiceCreatedProductIds(f.db,{...scoped,reopenVersion:1})],[]);
  assert.equal(invoiceShelfLabelReason({newAtStore:true,previousPrice:2,appliedPrice:2}),'NEW_PRODUCT','a genuinely absent store card remains new independently of audit');
 }finally{await f.close()}
});

test("invoice shelf suggestions use retail cents, independently of purchase cost",()=>{
  assert.equal(invoiceShelfLabelReason({newAtStore:true,previousPrice:0,appliedPrice:0}),"NEW_PRODUCT");
  assert.equal(invoiceShelfLabelReason({previousPrice:1.75,appliedPrice:2.1}),"RETAIL_CHANGED");
  assert.equal(invoiceShelfLabelReason({previousPrice:1.75,appliedPrice:1.751}),null);
  assert.equal(invoiceShelfLabelReason({previousPrice:1.75,appliedPrice:0}),null);
});

test("snapshot persists store and reopen generation while legacy and deferred invoices stay distinct",async()=>{
  let values, reads=0;
  const db = {
    $executeRaw:async (_sql,...params)=>{values=params;},
    $queryRaw:async (_sql,...params)=>{
      if (!reads++) assert.deepEqual(params,["company","store","INVOICE_SHELF_LABEL_SUGGESTIONS","invoice","2"]);
      else assert.deepEqual(params,["store","store","company","company","invoice"]);
      return [];
    }
  };
  const suggestions=[{productId:"one",reason:"NEW_PRODUCT",previousPrice:null,appliedPrice:0}];
  await saveInvoiceShelfLabels(db,{order,actor:{id:"owner"},suggestions});
  assert.deepEqual(values.slice(1,6),["company","store",null,"owner","INVOICE_SHELF_LABEL_SUGGESTIONS"]);
  assert.deepEqual(JSON.parse(values[6]),{orderId:"invoice",reopenVersion:2,suggestions});
  assert.equal((await readInvoiceShelfLabels(db,order,async()=>({}))).status,"NO_CAPTURE");
  assert.equal((await readInvoiceShelfLabels({}, {...order,awaitingInvoice:true})).status,"NOT_POSTED");
});

test("finalized invoice previews selected labels using a fresh price and blocks missing prices",async()=>{
  const dom=new JSDOM('<div id="invoice"><div class="po-order-toolbar"></div></div>',{url:"https://invoice.invalid"});
  const {window}=dom,{document}=window;
  const modal=document.querySelector("#invoice");
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  let html="", requests=0, price=2;
  const opened=[];
  window.open=()=>{const popup={closed:false,close(){this.closed=true;},document:{open(){},write(body){html=body;},close(){}}};opened.push(popup);return popup;};
  const printed=[];
  const api=async (path,options)=>{
    if (/\/api\/shelf-labels\/stores\/[^/]+\/printed$/.test(path)) { printed.push(JSON.parse(options.body)); return {ok:true}; }
    requests++;
    assert.match(path,/\/invoice\/detail\?storeId=store&shelfLabels=true$/);
    return {storeId:"store",status:"READY",settings:{widthMm:70,heightMm:38},suggestions:[
      {productId:"one",productName:"Νερό",barcode,reason:"RETAIL_CHANGED",previousPrice:1.5,price,unitPrice:{price:price*2,unit:"L"}},
      {productId:"two",productName:"Χωρίς τιμή",barcode:null,reason:"NEW_PRODUCT",price:0}
    ]};
  };
  const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
  try{
    installInvoiceShelfLabels({modal,order,api,isCurrent:()=>true,mayPrint:true});
    modal.querySelector("button").click();
    await tick();
    const dialog=modal.querySelector("dialog");
    assert.equal(dialog.querySelectorAll("input[type=checkbox]:checked").length,1);
    assert.match(dialog.textContent,/Ορίστε τιμή λιανικής/);
    const button=dialog.querySelector("[data-preview]");
    price=2.2;
    button.click();
    await tick();
    assert.equal(opened[0].closed,true);
    assert.match(dialog.textContent,/Οι τιμές ή τα είδη ενημερώθηκαν/);
    dialog.querySelector("input[type=number]").value="2";
    button.click();
    await tick();
    assert.equal(requests,3);
    assert.match(html,/label-image-1/);
    assert.match(html,/4,40.*\/L/);
    assert.equal(opened[1].closed,false);
    // Η εκτύπωση σημειώνεται στην παρακολούθηση ετικετών ραφιού με την τρέχουσα τιμή.
    await tick();
    assert.deepEqual(printed,[{items:[{barcode,cents:220}],source:"INVOICE_LABELS"}]);
  }finally{window.close();}
});

test("three label groups show counts, empty categories and legacy all-items without inventing capture",async()=>{
  const dom=new JSDOM('<div id="invoice"><div class="po-order-toolbar"></div></div>',{url:"https://invoice.invalid"});
  const {window}=dom,modal=window.document.querySelector('#invoice');
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  const rows=[
    {productId:'new',productName:'Νέο',barcode,price:2,reason:'NEW_PRODUCT'},
    {productId:'changed',productName:'Αλλαγμένο',barcode,price:3,reason:'RETAIL_CHANGED'},
    {productId:'unchanged',productName:'Υπόλοιπο',barcode,price:4,reason:null}
  ];
  let response={storeId:'store',status:'READY',items:rows,suggestions:rows.slice(0,2)},opens=0;
  window.open=()=>{opens++;return {closed:false,close(){this.closed=true},document:{open(){},write(){},close(){}}}};
  try {
    installInvoiceShelfLabels({modal,order,api:async()=>response,isCurrent:()=>true,mayPrint:true});
    modal.querySelector('button').click();await new Promise(r=>setTimeout(r,0));
    const group=modal.querySelector('[data-label-group]'),choose=value=>{group.value=value;group.dispatchEvent(new window.Event('change'))};
    assert.deepEqual([...group.options].map(x=>x.textContent),['Όλα τα είδη (3)','Αλλαγές λιανικής (1)','Νέα είδη (1)']);
    assert.equal(modal.querySelectorAll('tbody tr').length,3);
    choose('NEW_PRODUCT');assert.equal(modal.querySelectorAll('tbody tr').length,1);assert.match(modal.querySelector('tbody').textContent,/Νέο/);
    choose('RETAIL_CHANGED');assert.match(modal.querySelector('tbody').textContent,/Αλλαγμένο/);
    modal.querySelector('input[type=number]').value='51';modal.querySelector('[data-preview]').click();await new Promise(r=>setTimeout(r,0));assert.equal(opens,0);assert.match(modal.textContent,/1 έως 50/);
    // A selected captured item disappearing from its category aborts printing.
    modal.querySelector('input[type=number]').value='1';response={...response,items:rows.map(x=>({...x,reason:null})),suggestions:[]};
    modal.querySelector('[data-preview]').click();await new Promise(r=>setTimeout(r,0));
    assert.match(modal.textContent,/Οι τιμές ή τα είδη ενημερώθηκαν/);assert.equal(modal.querySelectorAll('tbody tr').length,0);assert.equal(modal.querySelector('[data-preview]').disabled,true);
    modal.querySelector('dialog').remove();response={...response,status:'NO_CAPTURE'};
    modal.querySelector('button').click();await new Promise(r=>setTimeout(r,0));
    const legacy=modal.querySelector('[data-label-group]');assert.equal(legacy.value,'ALL');assert.equal(legacy.options[1].disabled,true);assert.equal(legacy.options[2].disabled,true);assert.equal(modal.querySelectorAll('tbody tr').length,3);assert.match(modal.textContent,/Δεν υπάρχει ιστορική/);
  } finally {window.close();}
});

test("changed store rejects delayed label read before opening a dialog",async()=>{
  const dom=new JSDOM('<div id="invoice"><div class="po-order-toolbar"></div></div>');
  const {window}=dom,modal=window.document.querySelector('#invoice');let resolve,active=true;
  try {installInvoiceShelfLabels({modal,order,api:()=>new Promise(r=>resolve=r),isCurrent:()=>active,mayPrint:true});modal.querySelector('button').click();active=false;resolve({storeId:'store',suggestions:[]});await new Promise(r=>setTimeout(r,0));assert.equal(modal.querySelector('dialog'),null);}finally{window.close();}
});

test('native finalized and legacy invoice groups use invoice membership, current store prices and barcode-specific exceptions',{skip:!isolated()},async()=>{
 const f=await fixture();try{
  await f.db.$executeRawUnsafe('ALTER TABLE "StoreOperatorAudit" ADD COLUMN "createdAt" timestamptz DEFAULT NOW()');
  for (const sql of `INSERT INTO "Product"("id","companyId","name","unit","salePrice","capacity","active") VALUES('new','company','New','LITER',2,0.5,true),('changed','company','Changed','PIECE',3,1,true),('unchanged','company','Unchanged','PIECE',4,1,true),('outside','company','Not in invoice','PIECE',8,1,true),('foreign','foreign','Foreign','PIECE',9,1,true); INSERT INTO "StoreProduct"("id","storeId","productId","salePrice","currentStock","active") VALUES('sp-new','store','new',2.2,0,true),('sp-changed','store','changed',3.3,0,true),('sp-unchanged','store','unchanged',4.4,0,true),('sp-outside','store','outside',8,0,true),('sp-foreign','store','foreign',9,0,true); INSERT INTO "ProductBarcode"("id","productId","barcode","unitMultiplier","salePrice") VALUES('b-new','new','5201219000118',1,NULL),('b-changed','changed','5200000000001',1,NULL),('b-special','changed','5200000000018',2,7),('b-unchanged','unchanged','5200000000025',1,NULL); INSERT INTO "PurchaseOrderLine"("id","orderId","productId") VALUES('ln-new','order','new'),('ln-changed','order','changed'),('ln-unchanged','order','unchanged'),('ln-foreign','order','foreign')`.split(';').map(x=>x.trim()).filter(Boolean)) await f.db.$executeRawUnsafe(sql);
  const finalOrder={...order,id:'order',reopenVersion:0};
  const readSettings=async(companyId,storeId)=>{assert.equal(companyId,'company');assert.equal(storeId,'store');return {widthMm:60,heightMm:38}};
  const legacy=await readInvoiceShelfLabels(f.db,finalOrder,readSettings);assert.equal(legacy.status,'NO_CAPTURE');assert.equal(legacy.items.length,4);assert.deepEqual(legacy.suggestions,[]);assert.ok(legacy.items.every(x=>!x.reason));assert.ok(!legacy.items.some(x=>['foreign','outside'].includes(x.productId)));
  await saveInvoiceShelfLabels(f.db,{order:finalOrder,actor:{id:'owner'},suggestions:[{productId:'new',reason:'NEW_PRODUCT',previousPrice:null,appliedPrice:2.2},{productId:'changed',reason:'RETAIL_CHANGED',previousPrice:3,appliedPrice:3.3}]});
  const current=await readInvoiceShelfLabels(f.db,finalOrder,readSettings);assert.equal(current.status,'READY');assert.equal(current.items.length,4);assert.equal(current.suggestions.length,2);assert.equal(current.suggestions.filter(x=>x.reason==='NEW_PRODUCT').length,1);assert.equal(current.suggestions.filter(x=>x.reason==='RETAIL_CHANGED').length,1);
  assert.equal(current.items.find(x=>x.barcode==='5200000000018').reason,null);assert.equal(current.items.find(x=>x.barcode==='5200000000018').price,7);assert.equal(current.items.find(x=>x.productId==='new').unitPrice.price,4.4);
  await f.db.$executeRaw`UPDATE "StoreProduct" SET "salePrice"=2.7 WHERE "id"='sp-new'`;
  assert.equal((await readInvoiceShelfLabels(f.db,finalOrder,readSettings)).items.find(x=>x.productId==='new').price,2.7);
  assert.equal((await readInvoiceShelfLabels(f.db,{...finalOrder,reopenVersion:1},readSettings)).status,'NO_CAPTURE');
  assert.deepEqual((await readInvoiceShelfLabels(f.db,{...finalOrder,awaitingInvoice:true},readSettings)).items,[]);
  assert.equal((await f.db.$queryRaw`SELECT * FROM "StockMovement"`).length,0);
 } finally {await f.close();}
});
