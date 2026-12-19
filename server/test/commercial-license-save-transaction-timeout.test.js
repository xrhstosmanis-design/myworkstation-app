import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("commercial license save keeps one atomic transaction with a timeout sized for the full module catalog",()=>{
  const source=fs.readFileSync(new URL("../src/routes/platform-admin.js",import.meta.url),"utf8");
  const start=source.indexOf("const updated=await prisma.$transaction(async tx=>{");
  assert.ok(start>0);
  const end=source.indexOf("COMMERCIAL_LICENSE_UPDATED",start);
  const block=source.slice(start,end);
  assert.match(block,/for\(const module of body\.modules\)/);
  assert.match(block,/\},\{maxWait:10000,timeout:30000\}\);/);
});
