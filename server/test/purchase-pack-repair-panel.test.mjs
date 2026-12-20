import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {build} from "esbuild";

test("Pack repair list accepts JSON and lineId,factor lines, and the panel is in Platform Admin tools",async()=>{
  const out=await build({entryPoints:[new URL("../../client/src/components/platform/PurchasePackRepairPanel.jsx",import.meta.url).pathname],bundle:false,write:false,format:"esm",loader:{".jsx":"jsx"},jsx:"transform"});
  const code=out.outputFiles[0].text.replace(/^import .*$/m,"const React={createElement(){}};const useState=v=>[v,()=>{}];");
  const mod=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
  assert.deepEqual(mod.parsePackRepairList('[{"lineId":"a","factor":10}]'),[{lineId:"a",factor:10}]);
  assert.deepEqual(mod.parsePackRepairList("a,10\nb;24\n\n c 6 "),[{lineId:"a",factor:10},{lineId:"b",factor:24},{lineId:"c",factor:6}]);
  const app=fs.readFileSync(new URL("../../client/src/components/platform/PlatformAdminApp.jsx",import.meta.url),"utf8");
  assert.match(app,/<PurchasePackRepairPanel request=\{request\}\/>/);
});
