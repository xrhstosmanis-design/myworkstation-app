import test from "node:test";
import assert from "node:assert/strict";
import {centralSalesProductTotals} from "../../client/src/components/cloud/central-sales-totals.js";

test("central sales totals combine the same pack across stores and preserve other sizes",()=>{
  const results=centralSalesProductTotals([
    {id:"a",products:[
      {productId:"a330",name:"Coca Cola 330 ml",barcode:"5449000000996",sku:"101",quantity:100,amount:150},
      {productId:"a500",name:"Coca Cola 500 ml",barcode:"5449000054227",sku:"102",quantity:122,amount:244}
    ]},
    {id:"b",products:[
      {productId:"b330",name:"Coca Cola 330 ml",barcode:"05449000000996",sku:"201",quantity:12,amount:18}
    ]}
  ]);
  assert.deepEqual(results.map(({name,sku,quantity,amount})=>({name,sku,quantity,amount})),[
    {name:"Coca Cola 330 ml",sku:null,quantity:112,amount:168},
    {name:"Coca Cola 500 ml",sku:"102",quantity:122,amount:244}
  ]);
});

test("store descriptions and local codes alone never merge distinct products",()=>{
  const stores=["a","b"].map(id=>({id,products:[
    {productId:null,name:"Coca Cola",barcode:null,quantity:1,amount:1},
    {productId:id,name:"Coca Cola",barcode:"1234",quantity:2,amount:2}
  ]}));
  assert.equal(centralSalesProductTotals(stores).length,4);
});
