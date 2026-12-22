import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {ONLINE_ACTOR_FUNCTION_SQL} from "../src/online-actor-function.js";

// 22/12/2026: two startup scripts installed different bodies of the same
// function; a crashed deploy left the unreviewed one and blocked every start.
test("the single online actor function body matches the reviewed lifecycle manifest",async()=>{
  const manifest=JSON.parse(await readFile(new URL("../../ops/backup/lifecycle/manifest.json",import.meta.url),"utf8"));
  const reviewed=manifest.tables.flatMap(t=>t.existingTriggers||[]).find(t=>t.name==="mws_preserve_online_transaction_actor_trg");
  const body=ONLINE_ACTOR_FUNCTION_SQL.slice(ONLINE_ACTOR_FUNCTION_SQL.indexOf("$$")+2,ONLINE_ACTOR_FUNCTION_SQL.lastIndexOf("$$"));
  assert.equal(createHash("sha256").update(body).digest("hex"),reviewed.bodySha256);
});

test("every installer uses the shared definition and it is restored before the guard check",async()=>{
  for(const file of ["../src/online-transaction-actor-fix.js","../src/kat-online-ordering-bootstrap.js","../scripts/restore-online-actor-function.js"]){
    const source=await readFile(new URL(file,import.meta.url),"utf8");
    assert.ok(source.includes("ONLINE_ACTOR_FUNCTION_SQL"),file);
    assert.equal(source.includes("CREATE OR REPLACE FUNCTION mws_preserve_online_transaction_actor"),false,file);
  }
  const start=JSON.parse(await readFile(new URL("../../package.json",import.meta.url),"utf8")).scripts.start;
  assert.ok(start.indexOf("restore-online-actor-function.js")>=0&&start.indexOf("restore-online-actor-function.js")<start.indexOf("ensure-pos-cash-paper-schema.js"));
});
