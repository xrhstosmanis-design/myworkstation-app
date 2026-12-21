import assert from "node:assert/strict";
import test from "node:test";
import {createInvoiceNotDuplicateHandlers} from "../src/routes/invoice-not-duplicate.js";
import {acknowledgedDuplicates,NOT_DUPLICATE_EVENT} from "../src/lib/invoice-not-duplicate.js";

const res=()=>{const r={statusCode:200,body:null,status(c){r.statusCode=c;return r},json(b){r.body=b;return r},sendStatus(c){r.statusCode=c;return r}};return r};
function fakeDb({order={id:"o1",storeId:"st1",sourceDocumentId:"d1",invoiceNumber:"01 166479",status:"NEW"},other={id:"d2",documentNumber:"01 170687"},existing=null,ownMark="400000222"}={}){
  const writes=[];
  return {writes,
    $queryRaw:async(strings,...values)=>{const sql=strings.join("?");
      if(sql.includes('FROM "PurchaseOrder" o'))return order?[order]:[];
      if(sql.includes('FROM "PurchaseDocument"'))return other?[other]:[];
      if(sql.includes('FROM "MyDataInboundDocument" m WHERE m."companyId"'))return ownMark?[{mark:ownMark}]:[];
      if(sql.includes('FROM "MyDataInboundDocument"'))return other?[{...other,mark:other.mark||"400000111"}]:[];
      if(sql.includes('FROM "StoreOperatorAudit"'))return existing?[existing]:[];
      return [];},
    $executeRaw:async(strings,...values)=>{writes.push({sql:strings.join("?"),values});return 1}};
}
const owner={role:"OWNER",companyId:"c1",id:"u1"};

test("not-duplicate: owner only, reason required, scoped other document, audit written once",async()=>{
  const db=fakeDb(),h=createInvoiceNotDuplicateHandlers({db});
  let r=res();await h.notDuplicate({params:{orderId:"o1"},user:{...owner,staffAccess:true},body:{}},r,e=>{throw e});assert.equal(r.statusCode,403);
  r=res();await h.notDuplicate({params:{orderId:"o1"},user:{...owner,role:"EMPLOYEE"},body:{}},r,e=>{throw e});assert.equal(r.statusCode,403);
  await assert.rejects(new Promise((ok,ko)=>h.notDuplicate({params:{orderId:"o1"},user:owner,body:{storeId:"st1",otherDocumentId:"d2",reason:"λίγο",mark:"400000222"}},res(),ko).then(ok)));
  r=res();await h.notDuplicate({params:{orderId:"o1"},user:owner,body:{storeId:"st1",otherDocumentId:"d2",reason:"Διαφορετικά τιμολόγια, ίδια Veev",mark:"400000222"}},r,e=>{throw e});
  assert.equal(r.statusCode,201);assert.equal(db.writes.length,1);
  assert.ok(db.writes[0].values.includes(NOT_DUPLICATE_EVENT));
  const details=JSON.parse(db.writes[0].values.find(v=>typeof v==="string"&&v.startsWith("{")));
  assert.equal(details.otherKey,"DOC:d2");assert.equal(details.sourceDocumentId,"d1");assert.equal(details.stockChanged,false);
  const again=fakeDb({existing:{id:"a1"}}),h2=createInvoiceNotDuplicateHandlers({db:again});
  r=res();await h2.notDuplicate({params:{orderId:"o1"},user:owner,body:{storeId:"st1",otherDocumentId:"d2",reason:"Διαφορετικά τιμολόγια, ίδια Veev",mark:"400000222"}},r,e=>{throw e});
  assert.equal(r.body.idempotent,true);assert.equal(again.writes.length,0);
  const missing=fakeDb({other:null}),h3=createInvoiceNotDuplicateHandlers({db:missing});
  r=res();await h3.notDuplicate({params:{orderId:"o1"},user:owner,body:{storeId:"st1",mydataDocumentId:"m9",reason:"Διαφορετικά τιμολόγια",mark:"400000222"}},r,e=>{throw e});
  assert.equal(r.statusCode,404);
});

test("acknowledged pairs work in both directions for two drafts",async()=>{
  const db={$queryRaw:async strings=>strings.join("").includes("to_regclass")?[{name:"StoreOperatorAudit"}]:[{details:{sourceDocumentId:"d1",otherKey:"DOC:d2"}},{details:{sourceDocumentId:"d3",otherKey:"DOC:d1"}},{details:{sourceDocumentId:"d1",otherKey:"MYDATA:m5"}}]};
  assert.equal((await acknowledgedDuplicates({$queryRaw:async()=>[{name:null}]},{companyId:"c1",storeId:"st1",sourceDocumentId:"d1"})).size,0);
  const keys=await acknowledgedDuplicates(db,{companyId:"c1",storeId:"st1",sourceDocumentId:"d1"});
  assert.deepEqual([...keys].sort(),["DOC:d2","DOC:d3","MYDATA:m5"]);
});

test("not-duplicate (λίστα 2 §2): MARK required and must be this original's; same number or same MARK refused",async()=>{
  const body={storeId:"st1",otherDocumentId:"d2",reason:"Διαφορετικά τιμολόγια Μουχαλή"};
  let h=createInvoiceNotDuplicateHandlers({db:fakeDb()});
  await assert.rejects(new Promise((ok,ko)=>h.notDuplicate({params:{orderId:"o1"},user:owner,body},res(),ko).then(ok)));
  let r=res();await h.notDuplicate({params:{orderId:"o1"},user:owner,body:{...body,mark:"499999999"}},r,e=>{throw e});
  assert.equal(r.statusCode,409);assert.match(r.body.error,/MARK/);
  h=createInvoiceNotDuplicateHandlers({db:fakeDb({other:{id:"d2",documentNumber:"01-166479"}})});
  r=res();await h.notDuplicate({params:{orderId:"o1"},user:owner,body:{...body,mark:"400000222"}},r,e=>{throw e});
  assert.equal(r.statusCode,409);assert.match(r.body.error,/ίδιο αριθμό/);
  h=createInvoiceNotDuplicateHandlers({db:fakeDb({other:{id:"d2",documentNumber:"00 190762",mark:"400000222"}})});
  r=res();await h.notDuplicate({params:{orderId:"o1"},user:owner,body:{...body,mark:"400000222"}},r,e=>{throw e});
  assert.equal(r.statusCode,409);assert.match(r.body.error,/ίδιο MARK/);
});
