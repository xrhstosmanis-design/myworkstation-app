import assert from "node:assert/strict";
import test from "node:test";
import {previewPackRepair,applyPackRepair,registerPurchasePackRepair,previewCountReversal,applyCountReversal} from "../src/services/purchase-pack-repair.js";

const baseRow={lineId:"L1",orderId:"O1",productId:"P1",supplierCode:"014",description:"TEREA AMBER",quantity:2,netAmount:74,exciseTotal:0,
  stockUnitsPerInvoiceUnit:1,companyId:"C1",storeId:"S1",supplierId:"SUP1",status:"INVOICED",invoiceNumber:"03ΤΔΑ 1",postedAt:"2026-11-24T00:00:00Z",
  productName:"TEREA AMBER",costPrice:37,productSalePrice:4,storeSalePrice:null,costPriceOverride:null,posted:true,repaired:false};

function fakeDb(rows){
  const calls=[];
  const tx={
    calls,
    $queryRaw:async(strings,...values)=>{const sql=strings.join("?");calls.push(["q",sql,values]);
      if(sql.includes('FROM "StoreOperatorAudit"'))return tx.repairedLines?.has(values.at(-1))?[{"?column?":1}]:[];
      if(sql.includes('SELECT "stockUnitsPerInvoiceUnit"'))return [{stockUnitsPerInvoiceUnit:1}];
      if(sql.includes("pg_advisory_xact_lock"))return [{locked:false}];
      if(sql.includes('FROM "Supplier"'))return [];
      return [];},
    $executeRaw:async(strings,...values)=>{calls.push(["x",strings.join("?"),values]);return 1}
  };
  return {calls,
    $executeRawUnsafe:async()=>0,
    $queryRaw:async(strings)=>strings.join("?").includes('FROM "PurchaseOrderLine" l')?rows:[],
    $transaction:async fn=>fn(tx)};
}

test("Preview adds the missing units and the per-piece cost, and replaces a cost above retail",async()=>{
  const p=await previewPackRepair(fakeDb([baseRow]),{items:[{lineId:"L1",factor:10}]});
  const l=p.lines[0];
  assert.equal(l.ok,true);
  assert.equal(l.stockDelta,18);
  assert.equal(l.pieceCost,3.7);
  assert.equal(l.updatesProductCost,true);
  assert.equal(p.summary.stockUnitsAdded,18);
  assert.match(p.hash,/^[a-f0-9]{64}$/);
});

test("Preview refuses lines already repaired, unposted, not approved or already with a pack size",async()=>{
  const rows=[{...baseRow,lineId:"A",repaired:true},{...baseRow,lineId:"B",posted:false},{...baseRow,lineId:"C",status:"NEW"},{...baseRow,lineId:"D",stockUnitsPerInvoiceUnit:10}];
  const p=await previewPackRepair(fakeDb(rows),{items:["A","B","C","D","E"].map(lineId=>({lineId,factor:10}))});
  assert.deepEqual(p.lines.map(l=>l.reason),["ALREADY_REPAIRED","NO_STOCK_POSTING","NOT_APPROVED","PACK_ALREADY_SET","NOT_FOUND"]);
  assert.equal(p.summary.accepted,0);
});

test("Only the newest corrected line of a product sets its cost, and a correct cost is kept",async()=>{
  const rows=[{...baseRow,lineId:"OLD",postedAt:"2026-11-20T00:00:00Z"},{...baseRow,lineId:"NEW",postedAt:"2026-11-28T00:00:00Z"},
    {...baseRow,lineId:"OK",productId:"P2",costPrice:3.7}];
  const p=await previewPackRepair(fakeDb(rows),{items:["OLD","NEW","OK"].map(lineId=>({lineId,factor:10}))});
  const by=Object.fromEntries(p.lines.map(l=>[l.lineId,l]));
  assert.equal(by.OLD.updatesProductCost,false);
  assert.equal(by.NEW.updatesProductCost,true);
  assert.equal(by.OK.updatesProductCost,false);
});

test("Apply needs the preview's hash and writes stock, line, mapping and an idempotent movement",async()=>{
  const db=fakeDb([baseRow]);
  await assert.rejects(()=>applyPackRepair(db,{id:"admin",isSuperAdmin:true},{items:[{lineId:"L1",factor:10}],confirm:true,previewHash:"0".repeat(64)}),/άλλαξαν/);
  const p=await previewPackRepair(db,{items:[{lineId:"L1",factor:10}]});
  const r=await applyPackRepair(db,{id:"admin",isSuperAdmin:true},{items:[{lineId:"L1",factor:10}],confirm:true,previewHash:p.hash});
  assert.equal(r.results[0].stockDelta,18);
  const sql=db.calls.map(c=>c[1]).join("\n");
  assert.match(sql,/UPDATE "PurchaseOrderLine" SET "stockUnitsPerInvoiceUnit"/);
  assert.match(sql,/UPDATE "StoreProduct" SET "currentStock"="currentStock"\+/);
  assert.match(sql,/'PURCHASE_PACK_CORRECTION'/);
  assert.match(sql,/UPDATE "SupplierProductMapping" SET "unitsPerPackage"/);
  assert.match(sql,/UPDATE "Product" SET "costPrice"/);
  const movement=db.calls.find(c=>c[1].includes('INSERT INTO "StockMovement"'));
  assert.equal(movement[2].at(-1),"pack-repair:L1");
});

test("Platform Super Admin (owner role) may use the repair; a support-access token may not",async()=>{
  const routes={};const router={post:(path,...h)=>{routes[path]=h}};
  registerPurchasePackRepair(router,fakeDb([baseRow]));
  const [guard]=routes["/purchase-pack-repair/preview"];
  const run=user=>{let status=200,next=false;guard({user},{status(s){status=s;return this},json(){return this}},()=>{next=true});return {status,next}};
  assert.deepEqual(run({role:"OWNER",isSuperAdmin:true}),{status:200,next:true});
  assert.deepEqual(run({role:"OWNER",isSuperAdmin:true,supportContext:{companyId:"C1"}}),{status:403,next:false});
});

test("An invoice deliberately booked without stock gets the pack size on the line only",async()=>{
  const db=fakeDb([{...baseRow,posted:false,stockExcluded:true}]),items=[{lineId:"L1",factor:10}];
  const p=await previewPackRepair(db,{items});
  assert.equal(p.lines[0].ok,true);assert.equal(p.lines[0].excluded,true);assert.equal(p.lines[0].stockDelta,0);assert.equal(p.lines[0].pieceCost,3.7);assert.equal(p.lines[0].updatesProductCost,false);
  assert.equal(p.summary.stockExcludedLines,1);assert.equal(p.summary.awaitingInvoiceLines,0);
  await applyPackRepair(db,{id:"admin"},{items,confirm:true,previewHash:p.hash});
  const sql=db.calls.map(c=>c[1]).join("\n");
  assert.match(sql,/UPDATE "PurchaseOrderLine" SET "stockUnitsPerInvoiceUnit"/);
  assert.doesNotMatch(sql,/"currentStock"="currentStock"\+|INSERT INTO "StockMovement"|UPDATE "Product" SET/);
});

test("An approved invoice awaiting its original gets the pack size on the line only, without stock",async()=>{
  const row={...baseRow,status:"FINAL",awaitingInvoice:true,hasPosting:false,posted:false};
  const db=fakeDb([row]);
  const p=await previewPackRepair(db,{items:[{lineId:"L1",factor:10}]});
  assert.equal(p.lines[0].ok,true);assert.equal(p.lines[0].lineOnly,true);assert.equal(p.lines[0].stockDelta,0);assert.equal(p.lines[0].updatesProductCost,false);
  assert.equal(p.summary.awaitingInvoiceLines,1);
  await applyPackRepair(db,{id:"admin",isSuperAdmin:true},{items:[{lineId:"L1",factor:10}],confirm:true,previewHash:p.hash});
  const sql=db.calls.map(c=>c[1]).join("\n");
  assert.match(sql,/UPDATE "PurchaseOrderLine" SET "stockUnitsPerInvoiceUnit"/);
  assert.doesNotMatch(sql,/"currentStock"="currentStock"\+/);
  assert.doesNotMatch(sql,/INSERT INTO "StockMovement"/);
});

test("A FINAL order that is not awaiting its invoice and has no stock posting stays refused",async()=>{
  const p=await previewPackRepair(fakeDb([{...baseRow,status:"FINAL",awaitingInvoice:false,hasPosting:false,posted:false}]),{items:[{lineId:"L1",factor:10}]});
  assert.equal(p.lines[0].reason,"NO_STOCK_POSTING");
});

// 21/12/2026: no runtime relation (the lifecycle check refuses deploys for an unreviewed table).
test("Markers go to the reviewed StoreOperatorAudit; an already repaired line is skipped without writes",async()=>{
  const db=fakeDb([baseRow]);
  const p=await previewPackRepair(db,{items:[{lineId:"L1",factor:10}]});
  await applyPackRepair(db,{id:"admin",isSuperAdmin:true},{items:[{lineId:"L1",factor:10}],confirm:true,previewHash:p.hash});
  const sql=db.calls.map(c=>c[1]).join("\n");
  assert.doesNotMatch(sql,/PurchasePackRepair/);
  const marker=db.calls.find(c=>c[1].includes('INSERT INTO "StoreOperatorAudit"'));
  assert.ok(marker); assert.ok(marker[2].includes("PURCHASE_PACK_REPAIR"));
  assert.equal(JSON.parse(marker[2].find(v=>typeof v==="string"&&v.startsWith("{"))).lineId,"L1");
  assert.match(sql,/UPDATE "StoreOperatorAudit" SET "details"="details"\|\|/);
  const again=fakeDb([baseRow]);
  const p2=await previewPackRepair(again,{items:[{lineId:"L1",factor:10}]});
  const tx=await new Promise(r=>again.$transaction(async t=>{r(t)}));tx.repairedLines=new Set(["L1"]);
  const r=await applyPackRepair(again,{id:"admin",isSuperAdmin:true},{items:[{lineId:"L1",factor:10}],confirm:true,previewHash:p2.hash});
  assert.equal(r.results[0].skipped,"ALREADY_REPAIRED");
  assert.doesNotMatch(again.calls.map(c=>c[1]).join("\n"),/INSERT INTO "StockMovement"|INSERT INTO "StoreOperatorAudit"/);
});

test("A product counted in a later stocktake keeps its counted stock: only line, cost and learning change",async()=>{
  const db=fakeDb([{...baseRow,countedAfterPosting:true}]);
  const p=await previewPackRepair(db,{items:[{lineId:"L1",factor:10}]});
  const l=p.lines[0];
  assert.equal(l.ok,true);assert.equal(l.counted,true);assert.equal(l.lineOnly,true);assert.equal(l.stockDelta,0);
  assert.equal(l.updatesProductCost,true);
  assert.equal(p.summary.stockUnitsAdded,0);assert.equal(p.summary.countedLines,1);assert.equal(p.summary.awaitingInvoiceLines,0);
  const r=await applyPackRepair(db,{id:"admin"},{items:[{lineId:"L1",factor:10}],confirm:true,previewHash:p.hash});
  assert.equal(r.results[0].counted,true);
  const writes=db.calls.filter(c=>c[0]==="x").map(c=>c[1]);
  assert.ok(!writes.some(sql=>sql.includes('"currentStock"="currentStock"+')));
  assert.ok(!writes.some(sql=>sql.includes('INSERT INTO "StockMovement"')));
  assert.ok(writes.some(sql=>sql.includes('UPDATE "PurchaseOrderLine" SET "stockUnitsPerInvoiceUnit"')));
  assert.ok(writes.some(sql=>sql.includes('UPDATE "Product" SET "costPrice"')));
  const differentHash=(await previewPackRepair(fakeDb([baseRow]),{items:[{lineId:"L1",factor:10}]})).hash;
  assert.notEqual(differentHash,p.hash);
});

function reversalDb(rows){
  const calls=[],reversed=new Set();
  const tx={$queryRaw:async(strings,...values)=>{const sql=strings.join("?");calls.push(["q",sql,values]);
      if(sql.includes("pg_advisory_xact_lock"))return [{locked:false}];
      if(sql.includes('"eventType"=?')&&sql.includes("LIMIT 1"))return reversed.has(values.at(-1))?[{"?column?":1}]:[];
      return [];},
    $executeRaw:async(strings,...values)=>{const sql=strings.join("?");calls.push(["x",sql,values]);if(sql.includes('INSERT INTO "StoreOperatorAudit"'))reversed.add(JSON.parse(values.at(-1)).lineId);return 1}};
  return {calls,reversed,$executeRawUnsafe:async()=>0,
    $queryRaw:async(strings)=>strings.join("?").includes('FROM "StoreOperatorAudit" a')?rows.filter(r=>!reversed.has(r.lineId)):[],
    $transaction:async fn=>fn(tx)};
}
const counted={markerId:"M1",companyId:"C1",storeId:"S1",storeName:"Διαδόχου",lineId:"L1",orderId:"O1",productId:"P1",productName:"COCA",invoiceNumber:"14239",addedQuantity:"23.0000",unitCost:"0.9"};

test("Count reversal removes exactly the pieces added on top of a later stocktake, once, after the preview hash",async()=>{
  const db=reversalDb([counted,{...counted,markerId:"M2",lineId:"L2",storeId:"S2",storeName:"ΚΑΤ",addedQuantity:"48"}]);
  const p=await previewCountReversal(db);
  assert.equal(p.summary.lines,2);assert.equal(p.summary.units,71);
  assert.deepEqual(p.summary.byStore,{"Διαδόχου":{lines:1,units:23},"ΚΑΤ":{lines:1,units:48}});
  await assert.rejects(()=>applyCountReversal(db,{id:"admin"},{confirm:true,previewHash:"0".repeat(64)}),/άλλαξαν/);
  await assert.rejects(()=>applyCountReversal(db,{id:"admin"},{previewHash:p.hash}));
  const r=await applyCountReversal(db,{id:"admin"},{confirm:true,previewHash:p.hash});
  assert.deepEqual(r.results.map(x=>x.stockDelta),[-23,-48]);
  const writes=db.calls.filter(c=>c[0]==="x");
  const stock=writes.filter(c=>c[1].includes('"currentStock"="currentStock"-'));
  assert.deepEqual(stock.map(c=>c[2][0]),[23,48]);
  const moves=writes.filter(c=>c[1].includes('INSERT INTO "StockMovement"'));
  assert.deepEqual(moves.map(c=>c[2].at(-1)),["pack-repair-count-reversal:L1","pack-repair-count-reversal:L2"]);
  assert.ok(moves.every(c=>c[2][3]<0));
  const again=await previewCountReversal(db);assert.equal(again.summary.lines,0);
});

test("Count reversal routes are platform-only",async()=>{
  const routes={};const router={post:(path,...h)=>{routes[path]=h}};
  registerPurchasePackRepair(router,reversalDb([]));
  for(const path of ["/purchase-pack-repair/count-reversal/preview","/purchase-pack-repair/count-reversal/apply"]){
    const [guard]=routes[path];let status=0;
    guard({user:{supportContext:{storeId:"s"}}},{status:c=>{status=c;return {json:()=>{}}}},()=>{});assert.equal(status,403);
  }
});
