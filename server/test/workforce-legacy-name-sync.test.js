import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {syncLegacyEmployeeName} from "../src/services/workforce-legacy-name-sync.js";

function fakeTx(count){
  const calls={updateMany:[],raw:[]};
  return {calls,tx:{
    employee:{updateMany:async args=>{calls.updateMany.push(args);return {count}}},
    $executeRaw:async(strings,...values)=>{calls.raw.push({sql:strings.join("?"),values});return 1}
  }};
}

test("rename of a Workforce card reaches the linked legacy Employee and POS credential in its base store",async()=>{
  const {tx,calls}=fakeTx(1);
  const changed=await syncLegacyEmployeeName(tx,{legacyEmployeeId:"emp-1",baseStoreId:"store-1",fullName:" ΤΣΙΤΣΙΚΑ ΕΛΕΝΗ "});
  assert.equal(changed,true);
  assert.deepEqual(calls.updateMany[0],{where:{id:"emp-1",storeId:"store-1",NOT:{fullName:"ΤΣΙΤΣΙΚΑ ΕΛΕΝΗ"}},data:{fullName:"ΤΣΙΤΣΙΚΑ ΕΛΕΝΗ"}});
  assert.equal(calls.raw.length,1);
  assert.match(calls.raw[0].sql,/UPDATE "StoreOperatorCredential" SET "displayName"=/);
  assert.match(calls.raw[0].sql,/"employeeId"=\? AND "storeId"=\?/);
  assert.deepEqual(calls.raw[0].values,["ΤΣΙΤΣΙΚΑ ΕΛΕΝΗ","emp-1","store-1","ΤΣΙΤΣΙΚΑ ΕΛΕΝΗ"]);
});

test("unchanged name or a legacy row outside the base store changes nothing else",async()=>{
  const {tx,calls}=fakeTx(0);
  assert.equal(await syncLegacyEmployeeName(tx,{legacyEmployeeId:"emp-1",baseStoreId:"store-1",fullName:"ΙΔΙΟ ΟΝΟΜΑ"}),false);
  assert.equal(calls.raw.length,0);
});

test("cards without a legacy link or name are skipped",async()=>{
  const {tx,calls}=fakeTx(1);
  assert.equal(await syncLegacyEmployeeName(tx,{legacyEmployeeId:null,baseStoreId:"store-1",fullName:"Χ"}),false);
  assert.equal(await syncLegacyEmployeeName(tx,{legacyEmployeeId:"emp-1",baseStoreId:"store-1",fullName:"  "}),false);
  assert.equal(calls.updateMany.length,0);
});

test("the Workforce employee update route calls the name sync inside its transaction",()=>{
  const route=fs.readFileSync(new URL("../src/routes/platform-workforce-v2-employees.js",import.meta.url),"utf8");
  assert.match(route,/import \{syncLegacyEmployeeName\} from "\.\.\/services\/workforce-legacy-name-sync\.js"/);
  assert.match(route,/findUnique\(\{where:\{id:existing\.id\},include:employeeInclude\}\);\s*await syncLegacyEmployeeName\(tx,result\);/);
});
