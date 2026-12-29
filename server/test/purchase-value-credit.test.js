import assert from "node:assert/strict";
import test from "node:test";
import {createPurchaseValueCreditHandler,valueCreditId} from "../src/routes/purchase-value-credit.js";

const res=()=>{const r={statusCode:200,body:null,status(c){r.statusCode=c;return r},json(b){r.body=b;return r},sendStatus(c){r.statusCode=c;return r}};return r};
function fakeDb(state){
  const writes=[];
  const tx={
    $queryRaw:async(strings,...v)=>{const sql=strings.join("?");
      if(/FROM "PurchaseOrder"\s+WHERE "id"/.test(sql))return state.orders[v[0]]?[state.orders[v[0]]]:[];
      if(sql.includes('FROM "PurchaseOrderPosting"'))return [];
      if(sql.includes('FROM "MyDataInboundDocument"'))return state.mydata||[];
      if(sql.includes('"documentType"=\'CREDIT_NOTE\' AND "status"=\'APPROVED\''))return state.twin?[{}]:[];
      if(sql.includes('FROM "PurchaseDocument" WHERE "id"=? AND "companyId"=?')&&!sql.includes('"storeId"'))return state.done?.includes(v[0])?[{id:v[0]}]:[];
      if(sql.includes('FROM "PurchaseDocument"'))return state.docs[v[0]]?[state.docs[v[0]]]:[];
      return [];},
    $executeRaw:async(strings,...v)=>{writes.push({sql:strings.join("?"),v});return 1}};
  return {writes,$queryRaw:async(strings)=>strings.join("?").includes('FROM "Store"')?[{id:"st1"}]:[],$transaction:async fn=>fn(tx)};
}
const owner={role:"OWNER",companyId:"c1",id:"u1"};
const credit={id:"d1",documentType:"CREDIT_NOTE",documentNumber:"ΠΙΣΤ 9",documentDate:new Date("2026-12-10"),supplierId:"s1",totalNet:10,totalVat:2.4,totalGross:12.4,status:"DRAFT",paymentTransactionId:null};

test("value-only credit: lineless approved credit note, draft archived, no stock writes",async()=>{
  const db=fakeDb({orders:{k1:{status:"NEW",sourceDocumentId:"d1",awaitingInvoice:false,reopenVersion:0},i1:{status:"NEW",sourceDocumentId:"d2",awaitingInvoice:false,reopenVersion:0}},
    docs:{d1:credit,d2:{...credit,id:"d2",documentType:"INVOICE"}}});
  const r=res();
  await createPurchaseValueCreditHandler({db})({user:owner,body:{storeId:"st1",orderIds:["k1","i1"],reason:"έκπτωση τζίρου",category:"TURNOVER_DISCOUNT"}},r,e=>{throw e});
  assert.equal(r.body.done,1);assert.deepEqual(r.body.results.map(x=>x.reason||"ok"),["ok","NOT_CREDIT_NOTE"]);
  assert.equal(r.body.results[0].creditDocumentId,valueCreditId("c1","d1"));
  const insert=db.writes.find(w=>w.sql.includes('INSERT INTO "PurchaseDocument"'));
  assert.ok(insert.sql.includes("'VALUE_CREDIT','APPROVED'"));assert.ok(insert.sql.includes("'CREDIT_NOTE'"));
  assert.ok(db.writes.some(w=>w.sql.includes(`UPDATE "PurchaseOrder" SET "status"='ARCHIVED'`)));
  assert.ok(!db.writes.some(w=>/StockMovement|StoreProduct|PurchaseDocumentLine/.test(w.sql)));
  assert.ok(db.writes.some(w=>w.sql.includes("'PURCHASE_VALUE_CREDIT_POSTED'")));
});

test("value-only credit: idempotent replay, duplicate number refused, staff refused",async()=>{
  const orders={k1:{status:"NEW",sourceDocumentId:"d1",awaitingInvoice:false,reopenVersion:0}};
  const again=fakeDb({orders,docs:{d1:credit},done:[valueCreditId("c1","d1")]}),r1=res();
  await createPurchaseValueCreditHandler({db:again})({user:owner,body:{storeId:"st1",orderIds:["k1"],reason:"έκπτωση",category:"TURNOVER_DISCOUNT"}},r1,e=>{throw e});
  assert.equal(r1.body.results[0].idempotent,true);assert.equal(again.writes.length,0);
  const twin=fakeDb({orders,docs:{d1:credit},twin:true}),r2=res();
  await createPurchaseValueCreditHandler({db:twin})({user:owner,body:{storeId:"st1",orderIds:["k1"],reason:"έκπτωση",category:"TURNOVER_DISCOUNT"}},r2,e=>{throw e});
  assert.equal(r2.body.results[0].reason,"ALREADY_POSTED");assert.equal(twin.writes.length,0);
  const s=res();await createPurchaseValueCreditHandler({db:twin})({user:{...owner,staffAccess:true},body:{}},s,e=>{throw e});assert.equal(s.statusCode,403);
});

test("value-only credit: header with only the total takes net and VAT from its own myDATA record, never from a different total",async()=>{
  const run=async mydata=>{const db=fakeDb({orders:{k1:{status:"NEW",sourceDocumentId:"d1",awaitingInvoice:false,reopenVersion:0}},docs:{d1:{...credit,totalNet:0,totalVat:0}},mydata}),r=res();
    await createPurchaseValueCreditHandler({db})({user:owner,body:{storeId:"st1",orderIds:["k1"],reason:"χωρίς απόθεμα",category:"OTHER"}},r,e=>{throw e});
    return {r:r.body.results[0],insert:db.writes.find(w=>w.sql.includes('INSERT INTO "PurchaseDocument"'))}};
  const ok=await run([{totalNet:"10.00",totalVat:"2.40",totalGross:"12.40"}]);
  assert.equal(ok.r.ok,true);assert.deepEqual(ok.insert.v.filter(v=>typeof v==="number"),[10,2.4,12.4]);
  for(const bad of [[],[{totalNet:20,totalVat:4.8,totalGross:24.8}],[{totalNet:1,totalVat:1,totalGross:12.4}]])assert.equal((await run(bad)).r.reason,"BAD_AMOUNTS");
});
