import assert from 'node:assert/strict';
import test from 'node:test';
import {dispatchPurchaseCostAlert} from '../src/services/purchase-cost-alert-email.js';
import {recordSupplierPurchaseChanges} from '../src/services/purchase-cost-increase-event.js';
import {invoiceDbFixture,installPurchaseAlertFixture,isolatedInvoiceDb} from './helpers/invoice-common-draft-fixture.js';

const scope={companyId:'c',storeId:'s',actorId:'owner',supplierId:'sup',documentId:'latest'};

async function addInvoice(db,id,date,{storeId='s',supplierId='sup'}={}){
  await db.$executeRaw`INSERT INTO "PurchaseOrder" ("id","companyId","storeId","supplierId","status")
    VALUES (${id},'c',${storeId},${supplierId},'FINAL')`;
  await db.$executeRaw`INSERT INTO "PurchaseDocument" ("id","companyId","storeId","supplierId","documentType","documentDate","status","sourceType")
    VALUES (${id},'c',${storeId},${supplierId},'INVOICE',${date}::date,'APPROVED','PURCHASE_ORDER')`;
}

async function addLine(db,documentId,productId,{list,discount=0,net,unit='PIECE',factor=1,quantity=1,gift=false,row=1}){
  await db.$executeRaw`INSERT INTO "PurchaseOrderLine"
    ("id","orderId","productId","quantity","unitCost","discount1","netAmount","invoiceUnit","stockUnitsPerInvoiceUnit","gift")
    VALUES (${`${documentId}-${productId}-${row}`},${documentId},${productId},${quantity},${list},${discount},${net},${unit},${factor},${gift})`;
}

test('native cost alerts require a higher recorded final price on the same unit, supplier and store', {skip:!isolatedInvoiceDb()},async()=>{
  const {db,close,snapshot}=await invoiceDbFixture();
  try {
    await installPurchaseAlertFixture(db);
    await addInvoice(db,'old','2026-11-01');
    await addInvoice(db,'latest','2026-12-01');
    await addInvoice(db,'future','2026-12-02');
    await addInvoice(db,'other-store','2026-11-29',{storeId:'control'});
    await db.$executeRaw`INSERT INTO "Supplier" ("id","companyId","name") VALUES ('other','c','Other supplier')`;
    await addInvoice(db,'other-supplier','2026-11-30',{supplierId:'other'});

    const examples={
      unchanged:[{list:10,discount:20,net:8},{list:8,net:8}],
      cheaper:[{list:10,discount:20,net:8},{list:7.5,net:7.5}],
      dearer:[{list:10,discount:20,net:8},{list:10,discount:10,net:9}],
      betterDiscount:[{list:10,discount:20,net:8},{list:12,discount:25,net:9}],
      shorterPack:[{list:192,net:192,unit:'PACKAGE',factor:24},{list:108,net:108,unit:'PACKAGE',factor:12}],
      samePackPrice:[{list:192,net:192,unit:'PACKAGE',factor:24},{list:96,net:96,unit:'PACKAGE',factor:12}],
      multipleLines:[{list:8,net:16,quantity:2},{list:6,net:6}],
      printedNet:[{list:10,discount:20,net:8},{list:10,discount:20,net:8.04}],
      uncertainUnit:[{list:10,discount:20,net:8,unit:'PACKAGE',factor:null},{list:9,net:9}],
      firstPurchase:[null,{list:9,net:9}]
    };
    for(const [productId,[prior,current]] of Object.entries(examples)){
      await db.$executeRaw`INSERT INTO "Product" ("id","companyId","name","costPrice") VALUES (${productId},'c',${productId},1)`;
      if(prior)await addLine(db,'old',productId,prior);
      await addLine(db,'latest',productId,current);
    }
    for(const invoice of ['future','other-store','other-supplier']){
      await addLine(db,invoice,'dearer',{list:99,net:99});
      await addLine(db,invoice,'firstPurchase',{list:1,net:1});
    }
    await addLine(db,'latest','dearer',{list:1,net:0,gift:true,row:2});
    await addLine(db,'latest','multipleLines',{list:9,net:27,quantity:3,row:2});
    const before=await snapshot();
    for(let i=0;i<2;i++)await db.$transaction(tx=>recordSupplierPurchaseChanges(tx,scope));
    const events=await db.$queryRaw`SELECT "eventType","details" FROM "StoreOperatorAudit" ORDER BY "details"->>'productId'`;
    const price=events.filter(row=>row.eventType==='PURCHASE_COST_INCREASED');
    assert.deepEqual(price.map(({details:{productId,previousCost,newCost,emailStatus}})=>[productId,previousCost,newCost,emailStatus]),[
      ['betterDiscount',8,9,'PENDING'],['dearer',8,9,'PENDING'],['multipleLines',8,8.25,'PENDING'],
      ['printedNet',8,8.04,'PENDING'],['shorterPack',8,9,'PENDING']
    ]);
    const discounts=events.filter(row=>row.eventType==='SUPPLIER_DISCOUNT_REDUCED');
    assert.deepEqual(discounts.map(({details})=>details.productId),['cheaper','dearer','uncertainUnit','unchanged']);
    assert.ok(discounts.every(({details})=>details.emailStatus==='NOT_APPLICABLE'));
    assert.equal(await snapshot(),before);
  } finally {await close()}
});

test('native dispatch ignores discount-only and unverified historical pending events', {skip:!isolatedInvoiceDb()},async()=>{
  const {db,close}=await invoiceDbFixture();
  try {
    await installPurchaseAlertFixture(db);
    await db.$executeRaw`CREATE TABLE "Company" ("id" text PRIMARY KEY,"active" boolean)`;
    await db.$executeRaw`INSERT INTO "Company" VALUES ('c',true)`;
    await db.$executeRaw`CREATE TABLE "User" ("id" text PRIMARY KEY,"companyId" text,"email" text,"role" text,"mustChangePassword" boolean)`;
    await db.$executeRaw`INSERT INTO "User" VALUES ('owner','c','owner@example.test','OWNER',false)`;
    await db.$executeRaw`CREATE TABLE "BackofficeStaffAccount" ("userId" text,"companyId" text,"active" boolean)`;
    await db.$executeRaw`CREATE TABLE "BackofficeStaffGrant" ("userId" text,"companyId" text,"storeId" text,"active" boolean,"profile" text)`;
    const fixtures=[
      ['legacy-discount','SUPPLIER_DISCOUNT_REDUCED',{previousDiscount:20,newDiscount:0}],
      ['legacy-order','PURCHASE_COST_INCREASED',{source:'PURCHASE_ORDER',previousCost:8,newCost:9}],
      ['same-final','PURCHASE_COST_INCREASED',{source:'PURCHASE_ORDER',costBasis:'INVOICE_FINAL_UNIT_NET',previousCost:8,newCost:8}],
      ['lower-final','PURCHASE_COST_INCREASED',{source:'PURCHASE_ORDER',costBasis:'INVOICE_FINAL_UNIT_NET',previousCost:8,newCost:7}],
      ['higher-final','PURCHASE_COST_INCREASED',{source:'PURCHASE_ORDER',costBasis:'INVOICE_FINAL_UNIT_NET',previousCost:8,newCost:9,previousDiscount:25}],
      ['manual','PURCHASE_COST_INCREASED',{source:'PRODUCT_CARD',previousCost:8,newCost:9}]
    ];
    for(const [id,eventType,fields] of fixtures){
      const details=JSON.stringify({...fields,emailStatus:'PENDING',productName:id,description:id});
      await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","actorId","eventType","details")
        VALUES (${id},'c','s','owner',${eventType},${details}::jsonb)`;
    }
    const sent=[];
    const send=message=>{sent.push(message);return {accepted:[message.to],messageId:'synthetic-message-id'}};
    assert.equal(await dispatchPurchaseCostAlert(db,send),true);
    assert.equal(await dispatchPurchaseCostAlert(db,send),true);
    assert.equal(await dispatchPurchaseCostAlert(db,send),false);
    assert.deepEqual(sent.map(message=>message.text).sort(),['higher-final','manual']);
    assert.ok(sent.every(message=>message.to==='owner@example.test'&&message.subject.endsWith('Αύξηση τελικής τιμής αγοράς')));
  } finally {await close()}
});
