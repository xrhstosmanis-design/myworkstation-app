import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read=path=>fs.readFileSync(new URL(path,import.meta.url),"utf8");

test("Super Admin per-store paid modules dialog uses the existing store-module API and only sellable modules",()=>{
  const ui=read("../../client/src/components/platform/StorePaidModulesManager.jsx");
  assert.match(ui,/\/api\/platform\/store-modules\/companies\/\$\{encodeURIComponent\(company\.id\)\}\/stores\/\$\{encodeURIComponent\(store\.id\)\}/);
  assert.match(ui,/method:"PUT"/);
  assert.match(ui,/moduleKey:module\.key,active:draft\.active,monthlyPrice:price/);
  assert.match(ui,/module\.commercialReady&&module\.key!=="CORE"&&!module\.requiresTechnicalActivation/);
  assert.match(ui,/result\.store\?\.id===store\.id/,"late responses from another store are ignored");
  const app=read("../../client/src/components/platform/PlatformAdminApp.jsx");
  assert.match(app,/setPaidModulesTarget\(\{company:storeCompany,store\}\)/);
  assert.match(app,/<StorePaidModulesManager key=/);
  // Τα πλωτά κουμπιά Video Events/Διασυνδέσεις δεν πρέπει να καλύπτουν το παράθυρο (LIVE εύρημα 20/12).
  assert.match(app,/!paidModulesTarget&&!videoConnectionManager&&/);
  assert.match(app,/!paidModulesTarget&&!fiscalIntegrations&&/);
  const route=read("../src/routes/platform-store-modules.js");
  assert.match(route,/isSuperAdmin\(req\.user\)\?next\(\):res\.status\(403\)/,"API remains Super Admin only");
});
