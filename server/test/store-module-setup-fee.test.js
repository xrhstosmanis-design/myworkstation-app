import test from "node:test";
import assert from "node:assert/strict";
import {recordSetupFeeOnce,storeSetupFees,SETUP_FEE_EVENT} from "../src/services/store-module-setup-fee.js";

function fakeTx(prior=[]){
  const writes=[];
  return {writes,
    $queryRaw:async(strings,...v)=>{const sql=strings.join("?");
      if(sql.includes("to_regclass"))return [{name:"StoreOperatorAudit"}];
      if(sql.includes("LIMIT 1"))return prior.some(p=>p.details.moduleKey===v[2])?[{}]:[];
      return prior;},
    $executeRaw:async(strings,...v)=>{writes.push(v);prior.push({details:JSON.parse(v[6]),createdAt:new Date("2026-12-21T08:00:00Z")});return 1}};
}
const store={id:"st1",companyId:"c1"};

test("setup fee is recorded once per store and module; later toggles do not charge again",async()=>{
  const tx=fakeTx();
  assert.equal(await recordSetupFeeOnce(tx,{store,moduleKey:"CLAUDE_CONNECTOR",amount:1500,actorId:"sa"}),true);
  assert.equal(await recordSetupFeeOnce(tx,{store,moduleKey:"CLAUDE_CONNECTOR",amount:1500,actorId:"sa"}),false);
  assert.equal(tx.writes.length,1);assert.equal(tx.writes[0][5],SETUP_FEE_EVENT);
  const fees=await storeSetupFees(tx,"st1");
  assert.equal(fees.get("CLAUDE_CONNECTOR").amount,1500);
});
