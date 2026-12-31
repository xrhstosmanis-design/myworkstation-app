import test from "node:test";
import assert from "node:assert/strict";
import {recordSetupFeeOnce,setupFeeToRecord,storeSetupFees,SETUP_FEE_EVENT} from "../src/services/store-module-setup-fee.js";
import {initialSetupFee} from "../../client/src/components/platform/store-module-pricing.js";
import {moduleCatalog} from "../src/services/module-catalog.js";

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

test("31/12: a store agreed at 0 € never gets the 1.500 € back by itself",()=>{
  const claude=moduleCatalog.find(module=>module.key==="CLAUDE_CONNECTOR");
  assert.equal(initialSetupFee({...claude,configured:true,monthlyPrice:0}),"0");
  assert.equal(initialSetupFee({...claude,configured:true,monthlyPrice:100}),"0");
  assert.equal(initialSetupFee({...claude,configured:false}),"1500");
  assert.equal(initialSetupFee({key:"X",configured:true}),"");
  assert.equal(initialSetupFee({key:"X",configured:true,setupFeeEur:50}),"50");
  assert.equal(setupFeeToRecord(claude,undefined),null);
  assert.equal(setupFeeToRecord(claude,0),null);
  assert.equal(setupFeeToRecord(claude,1500),1500);
  assert.equal(setupFeeToRecord({setupFeeEur:50},undefined),50);
  assert.equal(setupFeeToRecord({setupFeeEur:50},0),0);
  assert.equal(setupFeeToRecord(undefined,1500),null);
});
