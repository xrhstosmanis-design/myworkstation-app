import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {readDailyOperatorAnomaliesSupplement,validateOperatorAnomaliesDaily,operatorAnomaliesDailyText} from "../src/services/operator-anomalies-daily.js";
import {buildOperatorAnomalies} from "../src/lib/operator-anomalies.js";

const scope={companyId:"c1",storeId:"s1",fromDay:"2026-12-18",toDay:"2026-12-18"};
const window={from:new Date("2026-12-18T05:00:00Z"),to:new Date("2026-12-19T05:00:00Z"),now:new Date("2026-12-19T06:00:00Z")};
const row=(name,items,removalsCount)=>({operatorId:name,operatorName:name,items,removalsCount,removalsValue:removalsCount,cancelsCount:0,cancelsValue:0,priceDownsCount:0,priceDownsValue:0,returnsCount:0,returnsValue:0,discounts:0});
function fakeDb({companyModule=null,storeRow=null,license="ACTIVE"}={}){
  const calls=[];
  return {calls,
    $executeRawUnsafe:async sql=>{calls.push(sql)},
    company:{findUnique:async()=>({active:true,licenseStatus:license,subscriptionEndsAt:null,modules:companyModule?[companyModule]:[]})},
    $queryRaw:async()=>storeRow?[storeRow]:[]};
}

test("no supplement when the paid module is not active for the store",async()=>{
  let read=false;
  assert.equal(await readDailyOperatorAnomaliesSupplement(fakeDb(),{...scope,...window},async()=>{read=true;return []}),null);
  assert.equal(read,false,"anomaly rows are not read without the module");
  assert.equal(await readDailyOperatorAnomaliesSupplement(fakeDb({companyModule:{active:true},license:"SUSPENDED"}),{...scope,...window},async()=>[]),null);
  // store setting overrides an active company module
  assert.equal(await readDailyOperatorAnomaliesSupplement(fakeDb({companyModule:{active:true},storeRow:{active:false}}),{...scope,...window},async()=>[]),null);
});

test("active module adds a validated, fingerprinted text section that names only flagged operators",async()=>{
  let args;
  const supplement=await readDailyOperatorAnomaliesSupplement(fakeDb({storeRow:{active:true}}),{...scope,...window},async(_db,a)=>{args=a;return [row("Άννα",100,20),row("Βασίλης",100,2),row("Γιώργος",100,3)]});
  assert.equal(args.fromAt,window.from);assert.equal(args.toAt,window.to);assert.equal(args.storeId,"s1");assert.equal(args.companyId,"c1");
  assert.equal(validateOperatorAnomaliesDaily(supplement,scope).text,supplement.text);
  assert.match(supplement.text,/ΑΣΥΝΗΘΙΣΤΕΣ ΚΙΝΗΣΕΙΣ ΧΕΙΡΙΣΤΩΝ · 2026-12-18/);
  assert.match(supplement.text,/Άννα · 100 είδη/);
  assert.doesNotMatch(supplement.text,/Βασίλης|Γιώργος/);
  assert.match(supplement.text,/Δεν αποδεικνύουν λάθος/);
  assert.throws(()=>validateOperatorAnomaliesDaily({...supplement,text:supplement.text+"x"},scope));
  assert.throws(()=>validateOperatorAnomaliesDaily(supplement,{...scope,storeId:"other"}));
});

test("calm day and read failure never produce a fake zero or break the cash report",async()=>{
  assert.match(operatorAnomaliesDailyText(buildOperatorAnomalies([row("Α",100,2),row("Β",100,2)]),scope),/Δεν βρέθηκαν ασυνήθιστες κινήσεις/);
  const db=fakeDb({companyModule:{active:true}});
  const failed=await readDailyOperatorAnomaliesSupplement(db,{...scope,...window},async()=>{throw new Error("db")});
  assert.match(failed.text,/δεν ήταν διαθέσιμος/);
  assert.ok(db.calls.includes("ROLLBACK TO SAVEPOINT operator_anomalies_daily"));
});

test("daily email wiring: daily only, not in morning notice, appended after cash text",()=>{
  const read=p=>fs.readFileSync(new URL(p,import.meta.url),"utf8");
  assert.match(read("../src/services/automatic-report-eligibility.js"),/scope\.frequency==='DAILY'&&!needsNotice\)\{const supplement=await readDailyOperatorAnomaliesSupplement/);
  const payload=read("../src/services/automatic-report-cash-payload.js");
  assert.match(payload,/check\(p\.frequency==='DAILY','Operator anomalies supplement requires daily report\.'\)/);
  assert.match(payload,/\.\.\.\(operatorAnomaliesDaily\?\{operatorAnomaliesDaily\}:\{\}\)/);
  const adapter=read("../src/services/automatic-report-mail-adapter.js");
  assert.match(adapter,/content\.operatorAnomaliesDaily\)\{if\(customText\|\|p\.frequency!=='DAILY'\)fail\(\)/);
  assert.match(adapter,/\.\.\.\(content\.operatorAnomaliesDaily\?\[content\.operatorAnomaliesDaily\.text\]:\[\]\)/);
});
