import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {buildOperatorAnomalies,resolveAnomalyRange} from "../src/lib/operator-anomalies.js";
import {moduleCatalog,ownerRestrictedModuleKeys} from "../src/services/module-catalog.js";

const row=(name,items,extra={})=>({operatorId:`id-${name}`,operatorName:name,items,removalsCount:0,removalsValue:0,cancelsCount:0,cancelsValue:0,priceDownsCount:0,priceDownsValue:0,returnsCount:0,returnsValue:0,discounts:0,...extra});

test("flags an operator whose voids are at least twice the rest of the store",()=>{
  const result=buildOperatorAnomalies([
    row("Α",1000,{removalsCount:20,removalsValue:60}),
    row("Β",1000,{removalsCount:80,removalsValue:400}),
    row("Γ",1000,{removalsCount:20,removalsValue:50})
  ]);
  const b=result.operators.find(o=>o.operatorName==="Β");
  assert.equal(b.needsReview,true);
  assert.equal(b.flags[0].category,"voids");
  assert.equal(b.metrics.voids.ratePer100,8);
  assert.equal(b.metrics.voids.othersRatePer100,2);
  assert.equal(result.flaggedCount,1);
  assert.equal(result.operators[0].operatorName,"Β","flagged operators are listed first");
});

test("cart cancels and item removals are judged together (habit, not anomaly)",()=>{
  const result=buildOperatorAnomalies([
    row("Ακυρώνει καλάθι",1000,{cancelsCount:40,cancelsValue:150,removalsCount:5}),
    row("Αφαιρεί είδος",1000,{removalsCount:45,removalsValue:160})
  ]);
  assert.equal(result.flaggedCount,0);
  const a=result.operators.find(o=>o.operatorName==="Ακυρώνει καλάθι");
  assert.equal(a.metrics.voids.count,45);
  assert.equal(a.metrics.voids.cancels.count,40);
});

test("small counts and low activity never raise a flag",()=>{
  const few=buildOperatorAnomalies([row("Α",1000,{returnsCount:4,returnsValue:40}),row("Β",1000)]);
  assert.equal(few.flaggedCount,0,"below minCount");
  const lowActivity=buildOperatorAnomalies([row("Α",20,{priceDownsCount:10,priceDownsValue:10}),row("Β",1000)]);
  assert.equal(lowActivity.flaggedCount,0,"below minItems");
});

test("a flag when the others have none is explained in plain Greek",()=>{
  const result=buildOperatorAnomalies([row("Α",500,{priceDownsCount:6,priceDownsValue:12}),row("Β",500)]);
  const flag=result.operators[0].flags[0];
  assert.equal(flag.category,"priceDowns");
  assert.match(flag.text,/οι υπόλοιποι χειριστές δεν έχουν καμία/);
  assert.match(result.notice,/Δεν αποδεικνύουν/);
});

test("range defaults to the last 7 Athens days and is bounded",()=>{
  assert.deepEqual(resolveAnomalyRange({},new Date("2026-12-19T06:00:00Z")),{from:"2026-12-13",to:"2026-12-19",days:7});
  assert.match(resolveAnomalyRange({from:"2026-12-10",to:"2026-12-01"}).error,/μετά το τέλος/);
  assert.match(resolveAnomalyRange({from:"2026-01-01",to:"2026-12-01"}).error,/έως 92/);
});

test("module is sellable per store, owner-only, and the route is read-only and store scoped",()=>{
  const module=moduleCatalog.find(m=>m.key==="OPERATOR_ANOMALIES");
  assert.ok(module);
  assert.equal(module.commercialReady,true);
  assert.ok(ownerRestrictedModuleKeys.includes("OPERATOR_ANOMALIES"));
  const route=fs.readFileSync(new URL("../src/routes/operator-anomalies.js",import.meta.url),"utf8");
  assert.match(route,/requireStoreModule\(OPERATOR_ANOMALIES_MODULE\)/);
  assert.match(route,/a\."storeId"=\$\{storeId\} AND a\."companyId"=\$\{companyId\}/);
  assert.match(route,/staffAccess===true\|\|req\.user\?\.tokenType==="STORE_OPERATOR"/);
  assert.doesNotMatch(route,/\$executeRaw|INSERT|UPDATE|DELETE/);
  const index=fs.readFileSync(new URL("../src/index.js",import.meta.url),"utf8");
  assert.match(index,/app\.use\("\/api\/commerce",auth,commerceTenantGuard,operatorAnomaliesRoutes\)/);
  const hub=fs.readFileSync(new URL("../../client/src/components/commerce/CommerceHub.jsx",import.meta.url),"utf8");
  assert.match(hub,/<OperatorAnomaliesPanel key=\{storeId\} api=\{api\} storeId=\{storeId\}\/>/);
});
