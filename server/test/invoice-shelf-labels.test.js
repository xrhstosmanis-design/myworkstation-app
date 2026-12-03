import test from "node:test";
import assert from "node:assert/strict";
import {JSDOM} from "jsdom";
import {invoiceShelfLabelReason,readInvoiceShelfLabels,saveInvoiceShelfLabels} from "../src/services/invoice-shelf-labels.js";
import {installInvoiceShelfLabels} from "../../client/src/components/commerce/invoiceShelfLabels.js";

const order = {id:"invoice",companyId:"company",storeId:"store",status:"FINAL",reopenVersion:2};
const barcode = "5201219000118";

test("invoice shelf suggestions use retail cents, independently of purchase cost",()=>{
  assert.equal(invoiceShelfLabelReason({newAtStore:true,previousPrice:0,appliedPrice:0}),"NEW_PRODUCT");
  assert.equal(invoiceShelfLabelReason({previousPrice:1.75,appliedPrice:2.1}),"RETAIL_CHANGED");
  assert.equal(invoiceShelfLabelReason({previousPrice:1.75,appliedPrice:1.751}),null);
  assert.equal(invoiceShelfLabelReason({previousPrice:1.75,appliedPrice:0}),null);
});

test("snapshot persists store and reopen generation while legacy and deferred invoices stay distinct",async()=>{
  let values;
  const db = {
    $executeRaw:async (_sql,...params)=>{values=params;},
    $queryRaw:async (_sql,...params)=>{
      assert.deepEqual(params,["company","store","INVOICE_SHELF_LABEL_SUGGESTIONS","invoice","2"]);
      return [];
    }
  };
  const suggestions=[{productId:"one",reason:"NEW_PRODUCT",previousPrice:null,appliedPrice:0}];
  await saveInvoiceShelfLabels(db,{order,actor:{id:"owner"},suggestions});
  assert.deepEqual(values.slice(1,6),["company","store",null,"owner","INVOICE_SHELF_LABEL_SUGGESTIONS"]);
  assert.deepEqual(JSON.parse(values[6]),{orderId:"invoice",reopenVersion:2,suggestions});
  assert.equal((await readInvoiceShelfLabels(db,order)).status,"NO_CAPTURE");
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
  const api=async path=>{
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
  }finally{window.close();}
});
