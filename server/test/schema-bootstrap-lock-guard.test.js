import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runSchemaBootstrap,pairedTriggerReplacement} from "../src/hot-table-schema.js";

// Incident 20/12/2026: startup DROP TRIGGER on "AiReaderJob" waited behind a
// long read query, the DDL lock queued every request and POS stopped.

const DROP='DROP TRIGGER IF EXISTS trg_mws_preserve_ai_reader_lines ON "AiReaderJob"';
const CREATE='CREATE TRIGGER trg_mws_preserve_ai_reader_lines BEFORE UPDATE OF "resultJson" ON "AiReaderJob" FOR EACH ROW EXECUTE FUNCTION mws_preserve_ai_reader_lines()';
const LIVE_DEF='CREATE TRIGGER trg_mws_preserve_ai_reader_lines BEFORE UPDATE OF "resultJson" ON public."AiReaderJob" FOR EACH ROW EXECUTE FUNCTION mws_preserve_ai_reader_lines()';

function fakeClient({triggerDefs=[],columnPresent=true}={}){
  const log=[];
  const tx={
    $executeRawUnsafe:async sql=>{log.push(sql);return 0},
    $queryRaw:async strings=>{
      const text=strings.join("?");
      if(text.includes("pg_get_triggerdef")){log.push("PROBE_TRIGGER");return triggerDefs.map(def=>({def}))}
      log.push("PROBE_COLUMN");return [{present:columnPresent}];
    }
  };
  const client={...tx,transactions:0,$transaction:async(fn,options)=>{
    client.transactions++;assert.ok(options.maxWait>0&&options.timeout>0);log.push("BEGIN");const r=await fn(tx);log.push("COMMIT");return r;
  }};
  return {client,log};
}

test("an identical live trigger is not dropped or re-created (no lock on the hot table)",async()=>{
  const {client,log}=fakeClient({triggerDefs:[LIVE_DEF]});
  await runSchemaBootstrap(client,[DROP,CREATE]);
  assert.ok(!log.includes(DROP)&&!log.includes(CREATE));
  assert.deepEqual(log,["BEGIN","SET LOCAL lock_timeout='5s'","PROBE_TRIGGER","COMMIT"]);
});

test("a missing or changed trigger is replaced atomically under lock_timeout",async()=>{
  for(const triggerDefs of [[],[LIVE_DEF.replace("BEFORE UPDATE","AFTER UPDATE")]]){
    const {client,log}=fakeClient({triggerDefs});
    await runSchemaBootstrap(client,[DROP,CREATE],{lockTimeout:"3s"});
    const replace=log.slice(log.lastIndexOf("BEGIN"));
    assert.deepEqual(replace,["BEGIN","SET LOCAL lock_timeout='3s'",DROP,CREATE,"COMMIT"]);
  }
});

test("every other statement keeps its exact SQL and runs with lock_timeout",async()=>{
  const fn='CREATE OR REPLACE FUNCTION f() RETURNS trigger AS $$ BEGIN RETURN NEW; END; $$ LANGUAGE plpgsql';
  const {client,log}=fakeClient({columnPresent:false});
  await runSchemaBootstrap(client,[fn,'ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "supplierName" TEXT']);
  assert.deepEqual(log,[
    "BEGIN","SET LOCAL lock_timeout='5s'",fn,"COMMIT",
    "BEGIN","SET LOCAL lock_timeout='5s'","PROBE_COLUMN",'ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "supplierName" TEXT',"COMMIT"
  ]);
});

test("present StoreTransaction route columns are probed, not altered",async()=>{
  for(const sql of ['ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "supplierName" TEXT','ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "sourceType" TEXT','ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "subtractFromShift" BOOLEAN NOT NULL DEFAULT false']){
    const {client,log}=fakeClient({columnPresent:true});
    await runSchemaBootstrap(client,[sql]);
    assert.ok(!log.includes(sql),sql);
  }
});

test("a lock timeout propagates instead of being swallowed",async()=>{
  const error=Object.assign(new Error("canceling statement due to lock timeout"),{code:"55P03"});
  const {client}=fakeClient({triggerDefs:[]});
  const failing={...client,$transaction:async fn=>fn({$executeRawUnsafe:async sql=>{if(sql===DROP)throw error;return 0},$queryRaw:async()=>[]})};
  await assert.rejects(runSchemaBootstrap(failing,[DROP,CREATE]),e=>e===error);
});

test("only a matching DROP+CREATE pair for the same trigger and table is treated as a pair",()=>{
  assert.ok(pairedTriggerReplacement([DROP,CREATE],0));
  assert.equal(pairedTriggerReplacement([DROP,CREATE.replace('"AiReaderJob"','"Other"')],0),null);
  assert.equal(pairedTriggerReplacement([DROP,CREATE.replace("trg_mws_preserve_ai_reader_lines BEFORE","trg_other BEFORE")],0),null);
  assert.equal(pairedTriggerReplacement([DROP],0),null);
});

test("startup and route bootstraps use the guarded runner for the hot tables",async()=>{
  const files={
    "../src/supplier-item-learning-bootstrap.js":"runSchemaBootstrap(prisma,statements)",
    "../src/supplier-control-bootstrap.js":"runSchemaBootstrap(prisma,alters",
    "../src/routes/pilot-report.js":"runSchemaBootstrap(prisma,tableStatements",
    "../src/routes/cash-control.js":"runSchemaBootstrap(prisma,tableStatements",
    "../src/routes/owner-shifts.js":"runSchemaBootstrap(prisma,tx"
  };
  for(const [file,needle] of Object.entries(files)){
    const source=await readFile(new URL(file,import.meta.url),"utf8");
    assert.ok(source.includes(needle),file);
  }
});

test("live trigger definitions printed by Postgres match the source statements",async()=>{
  const {triggerAlreadyInstalled}=await import("../src/hot-table-schema.js");
  const cases=[
    ['DROP TRIGGER IF EXISTS mws_preserve_online_transaction_actor_trg ON "StoreTransaction"','\n    CREATE TRIGGER mws_preserve_online_transaction_actor_trg\n    BEFORE UPDATE ON "StoreTransaction"\n    FOR EACH ROW EXECUTE FUNCTION mws_preserve_online_transaction_actor()\n  ','CREATE TRIGGER mws_preserve_online_transaction_actor_trg BEFORE UPDATE ON public."StoreTransaction" FOR EACH ROW EXECUTE FUNCTION mws_preserve_online_transaction_actor()'],
    ['DROP TRIGGER IF EXISTS "mws_live_stocktake_expected_after_movement" ON "StockMovement"','CREATE TRIGGER "mws_live_stocktake_expected_after_movement" AFTER INSERT ON "StockMovement" FOR EACH ROW EXECUTE FUNCTION "mws_adjust_live_stocktake_expected"()','CREATE TRIGGER mws_live_stocktake_expected_after_movement AFTER INSERT ON public."StockMovement" FOR EACH ROW EXECUTE FUNCTION mws_adjust_live_stocktake_expected()'],
    ['DROP TRIGGER IF EXISTS "CashShiftSession_video_event" ON "CashShiftSession"','CREATE TRIGGER "CashShiftSession_video_event" AFTER INSERT OR UPDATE OF "status" ON "CashShiftSession" FOR EACH ROW EXECUTE FUNCTION "captureVideoOperationalEvent"()','CREATE TRIGGER "CashShiftSession_video_event" AFTER INSERT OR UPDATE OF status ON public."CashShiftSession" FOR EACH ROW EXECUTE FUNCTION "captureVideoOperationalEvent"()']
  ];
  for(const [drop,create,live] of cases){
    const pair=pairedTriggerReplacement([drop,create],0);assert.ok(pair,drop);
    assert.equal(await triggerAlreadyInstalled({$queryRaw:async()=>[{def:live}]},pair),true,drop);
    assert.equal(await triggerAlreadyInstalled({$queryRaw:async()=>[{def:live.replace("AFTER INSERT","BEFORE INSERT").replace("BEFORE UPDATE","AFTER UPDATE")}]},pair),false,drop);
  }
});

test("other startup trigger bootstraps no longer drop hot-table triggers unconditionally",async()=>{
  for(const file of ["../src/online-transaction-actor-fix.js","../src/kat-online-ordering-bootstrap.js","../src/routes/store-preparation.js","../src/video-events-bootstrap.js"]){
    const source=await readFile(new URL(file,import.meta.url),"utf8");
    assert.ok(source.includes("replaceTriggerIfChanged("),file);
    assert.equal(/\$executeRawUnsafe\(`DROP TRIGGER/.test(source),false,file);
  }
  const owner=await readFile(new URL("../src/owner-product-bootstrap.js",import.meta.url),"utf8");
  assert.ok(owner.includes("runSchemaBootstrap(prisma,statements)"));
});
