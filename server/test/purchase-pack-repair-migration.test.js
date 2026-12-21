import assert from "node:assert/strict";
import test from "node:test";
import {migratePurchasePackRepairMarkers,PACK_REPAIR_EVENT} from "../scripts/migrate-purchase-pack-repair-markers.js";

function fakeDb({exists=true,rows=[],verifyOk=true}={}){
  const calls=[];
  const tx={$executeRawUnsafe:async(sql,...v)=>{calls.push(["x",sql,v]);return 1},
    $queryRawUnsafe:async(sql,...v)=>{calls.push(["q",sql,v]);
      if(sql.includes('SELECT r.* FROM "PurchasePackRepair"'))return rows;
      if(sql.includes('COUNT(*)::int AS total'))return [{total:rows.length+2,ok:verifyOk?rows.length+2:rows.length+1}];
      return [];}};
  return {calls,
    $queryRawUnsafe:async sql=>sql.includes("to_regclass")?[{name:exists?'"PurchasePackRepair"':null}]:[],
    $transaction:async fn=>fn(tx)};
}
const row=i=>({lineId:"L"+i,orderId:"O",companyId:"C",storeId:"S",productId:"P",oldFactor:"1",newFactor:"10",stockDelta:"9",pieceCost:"3.7",costUpdated:true,companyMappingUpdated:false,centralLearned:true,actorId:"admin",createdAt:new Date("2026-12-20T21:43:29Z")});

test("no relation → nothing to do",async()=>{
  const db=fakeDb({exists:false});
  assert.deepEqual(await migratePurchasePackRepairMarkers(db,{log(){}}),{migrated:0,dropped:false});
  assert.equal(db.calls.length,0);
});

test("copies missing markers with their original time, verifies every line, then drops the relation",async()=>{
  const db=fakeDb({rows:[row(1),row(2)]});
  const r=await migratePurchasePackRepairMarkers(db,{log(){}});
  assert.deepEqual(r,{migrated:2,verified:4,dropped:true});
  const inserts=db.calls.filter(c=>c[1].startsWith('INSERT INTO "StoreOperatorAudit"'));
  assert.equal(inserts.length,2);
  assert.equal(inserts[0][2][4],PACK_REPAIR_EVENT);
  assert.equal(JSON.parse(inserts[0][2][5]).lineId,"L1");
  assert.equal(inserts[0][2][6].toISOString(),"2026-12-20T21:43:29.000Z");
  assert.ok(db.calls.findIndex(c=>c[1].startsWith('DROP TABLE'))>db.calls.findIndex(c=>c[1].includes('COUNT(*)::int AS total')));
});

test("an unverified copy keeps the relation (no DROP)",async()=>{
  const db=fakeDb({rows:[row(1)],verifyOk:false});
  await assert.rejects(migratePurchasePackRepairMarkers(db,{log(){}}),/incomplete/);
  assert.equal(db.calls.some(c=>c[1].startsWith('DROP TABLE')),false);
});
