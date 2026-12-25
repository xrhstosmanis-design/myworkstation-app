import assert from "node:assert/strict";
import test from "node:test";
import {createPurchaseArchiveHandlers} from "../src/routes/purchase-archive.js";

const res=()=>{const r={statusCode:200,body:null,status(c){r.statusCode=c;return r},json(b){r.body=b;return r},sendStatus(c){r.statusCode=c;return r}};return r};
function fakeDb(state){
  const writes=[];
  const tx={
    $queryRaw:async(strings,...v)=>{const sql=strings.join("?");
      if(/FROM "PurchaseOrder"\s+WHERE "id"/.test(sql))return state.orders[v[0]]?[state.orders[v[0]]]:[];
      if(sql.includes('FROM "PurchaseOrderPosting"'))return state.posted?.includes(v[0])?[{}]:[];
      if(sql.includes('FROM "Stocktake"'))return state.countedBefore?.includes(v[0])?[{id:"st"}]:[];
      if(sql.includes('FROM "SupplierPaymentAllocation"'))return state.allocated?.includes(v[1])?[{}]:[];
      if(sql.includes('FROM "PurchaseDocument"'))return state.docs[v[0]]?[state.docs[v[0]]]:[];
      if(sql.includes('FROM "InvoiceStockPosting"'))return [];
      if(sql.includes("to_regclass"))return [{name:state.allocated?"SupplierPaymentAllocation":null}];
      if(sql.includes('JOIN "DocumentInbox"'))return state.inbox?[state.inbox]:[];
      if(sql.includes('FROM "StoreOperatorAudit"'))return state.lastArchive?[{details:state.lastArchive}]:[];
      if(sql.includes('FROM "MyDataInboundDocument"'))return [];
      if(sql.includes("pg_advisory"))return [];
      return [];},
    $executeRaw:async(strings,...v)=>{writes.push(strings.join("?")+"|"+JSON.stringify(v));return 1}};
  return {writes,$queryRaw:async(strings,...v)=>strings.join("?").includes('FROM "Store"')?[{id:"st1"}]:[],$transaction:async fn=>fn(tx)};
}
const owner={role:"OWNER",companyId:"c1",id:"u1"};

test("archive-batch: archives eligible drafts with reason and audit, refuses posted/paid/final",async()=>{
  const db=fakeDb({orders:{o1:{status:"NEW",sourceDocumentId:"d1",awaitingInvoice:false,reopenVersion:0},o2:{status:"FINAL"},o3:{status:"NEW",sourceDocumentId:"d3",awaitingInvoice:false,reopenVersion:0}},
    docs:{d1:{id:"d1",status:"DRAFT",paymentTransactionId:null},d3:{id:"d3",status:"DRAFT",paymentTransactionId:"pay1"}},inbox:{id:"i1",status:"IN_REVIEW"}});
  const h=createPurchaseArchiveHandlers({db}),r=res();
  await h.archiveBatch({user:owner,body:{storeId:"st1",orderIds:["o1","o2","o3"],reason:"προμήθεια τράπεζας"}},r,e=>{throw e});
  assert.equal(r.body.done,1);assert.equal(r.body.refused,2);
  assert.deepEqual(r.body.results.map(x=>x.reason||"ok"),["ok","FINAL_WITH_STOCK","PAID"]);
  assert.ok(db.writes.some(w=>w.includes(`UPDATE "PurchaseOrder" SET "status"='ARCHIVED'`)));
  assert.ok(db.writes.some(w=>w.includes('INSERT INTO "StoreOperatorAudit"')));
  const staff=res();await h.archiveBatch({user:{...owner,staffAccess:true},body:{}},staff,e=>{throw e});assert.equal(staff.statusCode,403);
  const emp=res();await h.archiveBatch({user:{...owner,role:"EMPLOYEE"},body:{}},emp,e=>{throw e});assert.equal(emp.statusCode,403);
});

test("unarchive-batch: restores order, document and previous inbox status",async()=>{
  const db=fakeDb({orders:{o1:{status:"ARCHIVED",sourceDocumentId:"d1"}},docs:{},lastArchive:{previousInbox:{id:"i1",status:"IN_REVIEW"}}});
  const h=createPurchaseArchiveHandlers({db}),r=res();
  await h.unarchiveBatch({user:owner,body:{storeId:"st1",orderIds:["o1"],reason:"λάθος αρχειοθέτηση"}},r,e=>{throw e});
  assert.equal(r.body.done,1);
  assert.ok(db.writes.some(w=>w.includes(`UPDATE "PurchaseOrder" SET "status"=?`)&&w.includes('"NEW"')));
  assert.ok(db.writes.some(w=>w.includes(`UPDATE "PurchaseDocument" SET "status"='DRAFT'`)));
  assert.ok(db.writes.some(w=>w.includes('UPDATE "DocumentInbox"')));
});

test("λίστα 2 §3: final awaiting invoice (no stock) is archived and restored as FINAL; final with stock refused",async()=>{
  const db=fakeDb({orders:{f1:{status:"FINAL",sourceDocumentId:"d1",awaitingInvoice:true,reopenVersion:0},f2:{status:"FINAL",sourceDocumentId:"d2",awaitingInvoice:false,reopenVersion:0}},
    docs:{d1:{id:"d1",status:"DRAFT",paymentTransactionId:null},d2:{id:"d2",status:"APPROVED",paymentTransactionId:null}}});
  const h=createPurchaseArchiveHandlers({db}),r=res();
  await h.archiveBatch({user:owner,body:{storeId:"st1",orderIds:["f1","f2"],reason:"Διπλό POS: ίδιο με myDATA"}},r,e=>{throw e});
  assert.deepEqual(r.body.results.map(x=>x.reason||"ok"),["ok","FINAL_WITH_STOCK"]);
  assert.ok(db.writes.some(w=>w.includes('previousStatus')&&w.includes('FINAL')));
  const back=fakeDb({orders:{f1:{status:"ARCHIVED",sourceDocumentId:"d1"}},docs:{},lastArchive:{previousStatus:"FINAL"}}),r2=res();
  await createPurchaseArchiveHandlers({db:back}).unarchiveBatch({user:owner,body:{storeId:"st1",orderIds:["f1"],reason:"λάθος"}},r2,e=>{throw e});
  assert.equal(r2.body.results[0].status,"FINAL");
  assert.ok(back.writes.some(w=>w.includes(`UPDATE "PurchaseOrder" SET "status"=?`)&&w.includes('"FINAL"')));
});

test("paid drafts: explicit archivePaid, owner only, before a counted stocktake; the payment is never touched",async()=>{
  const draft=id=>({status:"NEW",sourceDocumentId:id,awaitingInvoice:false,reopenVersion:0});
  const make=()=>fakeDb({orders:{o1:draft("d1"),o2:draft("d2"),o3:draft("d3")},countedBefore:["d1","d2"],allocated:["d2"],
    docs:{d1:{id:"d1",status:"DRAFT",paymentTransactionId:"pay1"},d2:{id:"d2",status:"DRAFT",paymentTransactionId:null},d3:{id:"d3",status:"DRAFT",paymentTransactionId:"pay3"}}});
  const run=async(user,extra)=>{const db=make(),r=res();await createPurchaseArchiveHandlers({db}).archiveBatch({user,body:{storeId:"st1",orderIds:["o1","o2","o3"],reason:"πριν από την απογραφή",...extra}},r,e=>{throw e});return {db,reasons:r.body.results.map(x=>x.reason||"ok")}};
  assert.deepEqual((await run(owner,{})).reasons,["PAID","PAID","PAID"]);
  assert.deepEqual((await run({...owner,role:"MANAGER"},{archivePaid:true})).reasons,["PAID_OWNER_ONLY","PAID_OWNER_ONLY","PAID_OWNER_ONLY"]);
  const done=await run(owner,{archivePaid:true});
  assert.deepEqual(done.reasons,["ok","ok","PAID_NOT_BEFORE_STOCKTAKE"]);
  assert.ok(done.db.writes.some(w=>w.includes("paidKept")&&w.includes("pay1")));
  assert.equal(done.db.writes.some(w=>/"StoreTransaction"|"SupplierPayment|"paymentTransactionId"=/.test(w.split("|")[0])),false);
});
