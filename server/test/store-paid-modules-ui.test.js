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

test("store list keeps space above the floating launchers for any number of stores",()=>{
  const app=read("../../client/src/components/platform/PlatformAdminApp.jsx");
  assert.match(app,/className="platform-security-dialog" style=\{\{paddingBottom:storeListLauncherPadding\(storeCompany\)\}\}/);
  const fn=app.match(/export function storeListLauncherPadding\([\s\S]*?\n\}/)[0].replace("export ","");
  const pad=new Function(`${fn};return storeListLauncherPadding;`)();
  assert.equal(pad({stores:[1,2,3]},true),"396px");
  assert.equal(pad({stores:[]},false),undefined);
  assert.equal(pad({stores:[1,2,3]},false),"228px");
  assert.equal(pad({stores:[1]},false),"170px");
  assert.equal(pad({stores:new Array(8).fill(0)},false),"508px");
});

test("narrow screens stack Video Events above Διασυνδέσεις instead of overlapping",()=>{
  const app=read("../../client/src/components/platform/PlatformAdminApp.jsx");
  assert.match(app,/className="platform-video-events-launcher" style=\{\{[^}]*"--launcher-rows":storeCompany\.stores\.length\}\}/);
  const css=read("../../client/src/components/platform/platform-admin.css");
  assert.match(css,/@media \(max-width:720px\)\{\.platform-video-events-launcher\{[^}]*bottom:calc\(32px \+ var\(--launcher-rows,1\) \* 50px\)!important/);
});
