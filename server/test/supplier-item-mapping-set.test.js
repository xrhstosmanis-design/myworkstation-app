import assert from "node:assert/strict";
import test from "node:test";
import {createSupplierItemMappingSetHandler,normalizeSupplierItemCode} from "../src/routes/supplier-item-mapping-set.js";

const res=()=>{const r={statusCode:200,body:null,status(c){r.statusCode=c;return r},json(b){r.body=b;return r},sendStatus(c){r.statusCode=c;return r}};return r};
function fakeDb(state){
  const writes=[];
  const tx={
    $queryRaw:async(strings,...v)=>{const sql=strings.join("?");
      if(sql.includes('FROM "Supplier"'))return state.suppliers.includes(v[0])?[{id:v[0]}]:[];
      if(sql.includes('FROM "Product"'))return state.products[v[0]]?[{id:v[0],name:state.products[v[0]]}]:[];
      if(sql.includes('FROM "SupplierProductMapping"'))return state.mappings[`${v[1]}|${v[2]}`]?[state.mappings[`${v[1]}|${v[2]}`]]:[];
      return [];},
    $executeRaw:async(strings,...v)=>{writes.push(strings.join("?"));return 1}};
  return {writes,$queryRaw:async strings=>strings.join("?").includes('FROM "Store"')?[{id:"st1"}]:[],$transaction:async fn=>fn(tx)};
}
const owner={role:"OWNER",companyId:"c1",id:"u1"};

test("mapping set: new, change product, unchanged, refused; audited; codes normalized like invoice approval",async()=>{
  assert.equal(normalizeSupplierItemCode(" ab 12 "),"AB12");
  const db=fakeDb({suppliers:["s1"],products:{p1:"ΝΕΡΟ",p2:"ΧΥΜΟΣ"},mappings:{"s1|X1":{id:"m1",productId:"p1",unitsPerPackage:null},"s1|X2":{id:"m2",productId:"p2",unitsPerPackage:"6"}}});
  const r=res();
  await createSupplierItemMappingSetHandler({db})({user:owner,body:{storeId:"st1",reason:"διόρθωση κωδικών",mappings:[
    {supplierId:"s1",supplierItemCode:"n 9",productId:"p1"},{supplierId:"s1",supplierItemCode:"x1",productId:"p2"},
    {supplierId:"s1",supplierItemCode:"X2",productId:"p2"},{supplierId:"s9",supplierItemCode:"A",productId:"p1"},{supplierId:"s1",supplierItemCode:"B",productId:"p9"}]}},r,e=>{throw e});
  assert.equal(r.body.done,2);assert.equal(r.body.unchanged,1);assert.equal(r.body.refused,2);
  assert.equal(r.body.results[0].supplierItemCode,"N9");assert.equal(r.body.results[0].created,true);
  assert.equal(r.body.results[1].previousProductId,"p1");
  assert.equal(db.writes.filter(w=>w.includes('INSERT INTO "StoreOperatorAudit"')).length,3,"an explicitly confirmed unchanged mapping is recorded too");
  assert.equal(db.writes.filter(w=>w.includes('INSERT INTO "SupplierProductMapping"')).length,1);
  assert.equal(db.writes.filter(w=>w.includes('UPDATE "SupplierProductMapping"')).length,1);
});

test("mapping set: duplicate codes rejected, staff/POS refused",async()=>{
  const db=fakeDb({suppliers:["s1"],products:{p1:"Α"},mappings:{}});
  const d=res();await createSupplierItemMappingSetHandler({db})({user:owner,body:{storeId:"st1",reason:"δοκιμή",mappings:[{supplierId:"s1",supplierItemCode:"a 1",productId:"p1"},{supplierId:"s1",supplierItemCode:"A1",productId:"p1"}]}},d,e=>{throw e});
  assert.equal(d.statusCode,400);
  const s=res();await createSupplierItemMappingSetHandler({db})({user:{...owner,staffAccess:true},body:{}},s,e=>{throw e});assert.equal(s.statusCode,403);
  const p=res();await createSupplierItemMappingSetHandler({db})({user:{...owner,tokenType:"STORE_OPERATOR"},body:{}},p,e=>{throw e});assert.equal(p.statusCode,403);
});
