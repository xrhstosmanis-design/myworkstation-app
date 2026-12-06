import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {
  resolveRbsCapDriverFiscalProfile,
  buildRbsCapDriverV1Command,
  resolveRbsCapDriverV1PaymentCode
} from "../src/rbs-capdriver-v1.js";

const COMPANY_ENV="RBS_CAP_DRIVER_DRAKOU_COMPANY_ID";
const STORE_ENV="RBS_CAP_DRIVER_DRAKOU_STORE_ID";
const companyId="drakou-fixture-company";
const storeId="drakou-fixture-store";
const identity={companyId,storeId,storeCompanyId:companyId};
const binding={[COMPANY_ENV]:companyId,[STORE_ENV]:storeId};

// Transcribed from the confirmed register departments, not from the mapper.
// The service row has a blank legacy code; its separate record ID is 64.
const confirmed=[
  ["12",1,0],["14",2,0],["45",3,0],["21",4,6],
  ["42",5,13],["15",6,24],["",7,24],["62",8,0],["63",9,0]
];
const water={vatCode:"42",department:5,vatRate:13};
const service={vatCode:"",department:7,vatRate:24};

function withBinding(values,run){
  const previous=new Map([COMPANY_ENV,STORE_ENV].map(key=>[key,process.env[key]]));
  try{
    for(const key of [COMPANY_ENV,STORE_ENV]){
      if(values[key]===undefined)delete process.env[key];
      else process.env[key]=values[key];
    }
    return run();
  }finally{
    for(const [key,value] of previous){
      if(value===undefined)delete process.env[key];
      else process.env[key]=value;
    }
  }
}

test("Drakou accepts the eight confirmed explicit legacy codes with their exact department and VAT",()=>{
  withBinding(binding,()=>{
    for(const [vatCode,department,vatRate] of confirmed.filter(([code])=>code)){
      assert.deepEqual(resolveRbsCapDriverFiscalProfile({...identity,vatCode,department,vatRate}),{department,vatRate});
      assert.deepEqual(resolveRbsCapDriverFiscalProfile({...identity,vatCode:` ${vatCode} `,department:String(department),vatRate:String(vatRate)}),{department,vatRate});
    }
  });
});

test("Drakou accepts a blank service legacy code only at department 7 and VAT 24",()=>{
  withBinding(binding,()=>{
    for(const vatCode of ["","   ",null,undefined]){
      assert.deepEqual(resolveRbsCapDriverFiscalProfile({...identity,...service,vatCode}),{department:7,vatRate:24});
    }
    for(const [department,vatRate] of [[1,0],[2,0],[3,0],[4,6],[5,13],[6,24],[7,0],[7,13],[8,0],[9,0]]){
      assert.throws(()=>resolveRbsCapDriverFiscalProfile({...identity,vatCode:"",department,vatRate}),/do not match/);
    }
  });
});

test("Drakou rejects record ID 64, inherited KAT mappings, unknown codes and wrong pairs",()=>{
  withBinding(binding,()=>{
    for(const wrong of [
      {vatCode:"64",department:7,vatRate:24},
      {vatCode:64,department:7,vatRate:24},
      {vatCode:"7",department:7,vatRate:24},
      {vatCode:"999",department:7,vatRate:24},
      {vatCode:"42",department:2,vatRate:13},
      {vatCode:"45",department:7,vatRate:0},
      {vatCode:"227",department:6,vatRate:24}
    ])assert.throws(()=>resolveRbsCapDriverFiscalProfile({...identity,...wrong}),/do not match/);
    for(const [vatCode,department,vatRate] of confirmed){
      assert.throws(()=>resolveRbsCapDriverFiscalProfile({...identity,vatCode,department:department+1,vatRate}),/do not match/);
      assert.throws(()=>resolveRbsCapDriverFiscalProfile({...identity,vatCode,department,vatRate:vatRate+1}),/do not match/);
    }
  });
});

test("Drakou requires an explicit numeric VAT and rejects coercible empty values, booleans and arrays",()=>{
  withBinding(binding,()=>{
    const invalid=[null,undefined,"","  ",false,true,[],[0],[24],{},"invalid",NaN,Infinity,-Infinity,-1];
    for(const [vatCode,department] of [["12",1],["15",6],["",7]]){
      for(const vatRate of invalid){
        assert.throws(()=>resolveRbsCapDriverFiscalProfile({...identity,vatCode,department,vatRate}),/do not match/);
      }
    }
  });
});

test("missing, partial and blank private configuration leaves the Drakou profile disabled",()=>{
  for(const values of [
    {},{[COMPANY_ENV]:companyId},{[STORE_ENV]:storeId},
    {[COMPANY_ENV]:"",[STORE_ENV]:storeId},
    {[COMPANY_ENV]:companyId,[STORE_ENV]:""},
    {[COMPANY_ENV]:" \t ",[STORE_ENV]:storeId},
    {[COMPANY_ENV]:companyId,[STORE_ENV]:" \n "},
    {[COMPANY_ENV]:"",[STORE_ENV]:""}
  ])withBinding(values,()=>{
    assert.throws(()=>resolveRbsCapDriverFiscalProfile({...identity,...water}),/do not match/);
    assert.throws(()=>resolveRbsCapDriverFiscalProfile({...identity,...service}),/do not match/);
  });
});

test("Drakou requires both exact private scope values and the authenticated store owner",()=>{
  withBinding(binding,()=>{
    for(const scope of [
      {},{companyId},{storeId},{companyId,storeId},
      {...identity,companyId:"another-company"},
      {...identity,storeId:"another-store"},
      {...identity,storeCompanyId:"another-company"},
      {...identity,storeCompanyId:null},
      {...identity,companyId:` ${companyId} `},
      {...identity,storeId:` ${storeId} `}
    ]){
      assert.throws(()=>resolveRbsCapDriverFiscalProfile({...scope,...water}),/do not match/);
      assert.throws(()=>resolveRbsCapDriverFiscalProfile({...scope,...service}),/do not match/);
    }
  });
  withBinding({[COMPANY_ENV]:` \t${companyId}\n`,[STORE_ENV]:` ${storeId} `},()=>{
    assert.deepEqual(resolveRbsCapDriverFiscalProfile({...identity,...water}),{department:5,vatRate:13});
  });
  withBinding({[COMPANY_ENV]:"new-fixture-company",[STORE_ENV]:"new-fixture-store"},()=>{
    assert.throws(()=>resolveRbsCapDriverFiscalProfile({...identity,...water}),/do not match/);
    assert.deepEqual(resolveRbsCapDriverFiscalProfile({companyId:"new-fixture-company",storeId:"new-fixture-store",storeCompanyId:"new-fixture-company",...water}),{department:5,vatRate:13});
  });
});

test("enabling the private Drakou scope preserves default register profiles for other stores",()=>{
  for(const values of [{},binding])withBinding(values,()=>{
    for(const [vatCode,department,vatRate] of [["42",2,13],["45",7,0],["104",8,6],["15",6,24],["17",13,24],["63",21,0]]){
      assert.deepEqual(resolveRbsCapDriverFiscalProfile({companyId:"default-fixture-company",storeId:"default-fixture-store",storeCompanyId:"default-fixture-company",vatCode,department,vatRate}),{department,vatRate});
    }
  });
});

async function checkoutRunner(){
  const source=await readFile(new URL("../src/routes/store-pos.js",import.meta.url),"utf8");
  const statement=source.match(/command=buildRbsCapDriverV1Command\([\s\S]*?codePage:"1253"\}\);/)?.[0];
  assert.ok(statement,"actual checkout command construction must remain available");
  const run=new Function("req","store","body","items","settings","summary","routedTerminalPos","round2",
    "resolveRbsCapDriverFiscalProfile","buildRbsCapDriverV1Command","resolveRbsCapDriverV1PaymentCode",
    `let command;${statement};return command;`);
  return ({method="CASH",scope=identity,items=checkoutItems(),settings={cashCode:"1",cardCode:"2"}}={})=>run(
    {user:{companyId:scope.companyId}},{id:scope.storeId,companyId:scope.storeCompanyId},
    {paymentMethod:method,operationChannel:"COUNTER",items:items.map(()=>({})),companyId:"hostile-body-company",storeId:"hostile-body-store",storeCompanyId:"hostile-body-owner"},
    items,settings,{total:items.length},"DRAKOU-FIXTURE-POS-01",n=>Math.round(n*100)/100,
    resolveRbsCapDriverFiscalProfile,buildRbsCapDriverV1Command,resolveRbsCapDriverV1PaymentCode
  );
}

function checkoutItems(){
  return confirmed.map(([fiscalVatCode,fiscalDepartment,vatRate])=>({
    name:`ΔΟΚΙΜΗ ${fiscalDepartment}`,quantity:1,effectiveUnitPrice:1,
    vatRate,fiscalDepartment,fiscalVatCode,fiscalVatRate:vatRate
  }));
}

for(const method of ["CASH","CARD"]){
  test(`actual checkout ${method} emits all nine confirmed departments and one CP1253 payment command`,async()=>{
    const checkout=await checkoutRunner();
    withBinding(binding,()=>{
      const items=checkoutItems(),before=structuredClone(items);
      const result=checkout({method,items});
      const expected=["HL/",...confirmed.map(([,department,vatRate])=>
        `SL/ΔΟΚΙΜΗ ${department}//1.000/1.00/${department}/${vatRate.toFixed(1)}`),
        `CR/${method==="CASH"?"1":"2"}/9.00/${method==="CASH"?"ΜΕΤΡΗΤΑ":"ΚΑΡΤΑ"}`].join("\r\n");
      assert.equal(result.text,expected);
      assert.equal(result.text.split("\r\n").filter(line=>line.startsWith("SL/")).length,9);
      assert.equal(result.text.split("\r\n").filter(line=>line.startsWith("CR/")).length,1);
      assert.doesNotMatch(result.text,/(?:^|\r\n)(?:CL|ER)\//);
      assert.equal(new TextDecoder("windows-1253",{fatal:true}).decode(result.bytes),expected+"\r\n");
      assert.deepEqual([...result.bytes.slice(0,14)],[0x48,0x4c,0x2f,0x0d,0x0a,0x53,0x4c,0x2f,0xc4,0xcf,0xca,0xc9,0xcc,0xc7]);
      assert.equal(result.bytes.length,expected.length+2);
      assert.equal(result.paymentMethod,method);
      assert.equal(result.externalExecution,true);
      assert.deepEqual(items,before,"command construction must not modify the supplied product values");
    });
  });
}

test("actual checkout rejects foreign identity, record ID 64, VAT mismatch and absent payment settings",async()=>{
  const checkout=await checkoutRunner();
  withBinding(binding,()=>{
    for(const scope of [{...identity,companyId:"another-company"},{...identity,storeId:"another-store"},
      {...identity,storeCompanyId:"another-company"},{companyId,storeId}]){
      assert.throws(()=>checkout({scope}),/do not match/);
    }
    const services=checkoutItems().filter(item=>item.fiscalDepartment===7);
    assert.throws(()=>checkout({items:[{...services[0],fiscalVatCode:"64"}]}),/do not match/);
    const waterItem=checkoutItems().find(item=>item.fiscalDepartment===5);
    assert.throws(()=>checkout({items:[{...waterItem,fiscalVatRate:24}]}),/VAT does not match/);
    for(const method of ["CASH","CARD"]){
      assert.throws(()=>checkout({method,settings:null}),/Δεν έχει επιβεβαιωθεί ο κωδικός πληρωμής/);
    }
  });
  withBinding({},()=>assert.throws(()=>checkout(),/do not match/));
});
