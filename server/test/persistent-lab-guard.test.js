import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {TARGET, validateLabConfig, inspectLab, applyPlatformSchemaOnly, assertNormalStartupAllowed} from "../src/persistent-lab-guard.js";
import {ensurePlatformSchemaOnly} from "../src/platform-schema-only.js";

const revision = "a".repeat(40);
const env = () => ({
  RENDER_SERVICE_ID: TARGET.serviceId, RENDER_SERVICE_NAME: TARGET.serviceName,
  RENDER_GIT_COMMIT: revision, MWS_LAB_APPROVED_REVISION: revision,
  DATABASE_URL: "postgresql://" + TARGET.databaseUser + ":synthetic-unit-test-only@" + TARGET.databaseHost + "/" + TARGET.databaseName,
  JWT_SECRET: "synthetic-secret-never-used-outside-tests-123"
});
test("normal entrypoint refuses the dedicated LAB before startup hooks; unrelated runtime remains unchanged", () => {
  const markers=[
    {RENDER_SERVICE_ID:TARGET.serviceId},
    {RENDER_SERVICE_NAME:TARGET.serviceName},
    {MWS_LAB_APPROVED_REVISION:""},
    {MWS_LAB_APPROVED_SCOPE_SHA256:"f".repeat(64)},
    {MWS_LAB_APPROVED_ACTION:"platform-schema-only:"+revision},
    {DATABASE_URL:"postgresql://other:synthetic-secret@"+TARGET.databaseHost+"/unknown"},
    {DATABASE_URL:"postgresql://other:synthetic-secret@"+TARGET.databaseHost+".example.invalid/unknown"},
    {DATABASE_URL:"postgresql://other:synthetic-secret@unrelated.invalid/"+TARGET.databaseName},
    {DATABASE_URL:"postgresql://"+TARGET.databaseUser+":synthetic-secret@unrelated.invalid/unknown"}
  ];
  for (const marker of markers) {
    assert.throws(()=>assertNormalStartupAllowed(marker),
      error=>error.code==="LAB_NORMAL_STARTUP_FORBIDDEN" && !error.message.includes("synthetic-secret"));
  }
  assert.doesNotThrow(()=>assertNormalStartupAllowed({RENDER_SERVICE_ID:"srv-other",RENDER_SERVICE_NAME:"other",DATABASE_URL:"postgresql://other:synthetic@other.invalid/other"}));
  assert.doesNotThrow(()=>validateLabConfig(env(),"inspect")); // Standalone guard still accepts its original approved operation.
});
test("actual first application import stops synthetic ESM provider/worker/seed module callbacks", () => {
  const index=readFileSync(new URL("../src/index.js",import.meta.url),"utf8");
  const imports=index.split("\n").filter(line=>line.startsWith("import "));
  assert.equal(imports[0], 'import "dotenv/config";');
  assert.equal(imports[1], 'import "./persistent-lab-normal-start-barrier.js";');
  const barrier=new URL("../src/persistent-lab-normal-start-barrier.js",import.meta.url).href;
  // Each downstream synthetic module has a top-level side-effect; no application or DB is loaded.
  const source= 'import '+JSON.stringify(barrier)+';\n'+["provider","worker","seed"].map(name=>
    'import '+JSON.stringify("data:text/javascript,"+encodeURIComponent('console.log("'+name+'-called")'))+';').join("\n");
  const childEnv={PATH:process.env.PATH||""};
  const run=patch=>spawnSync(process.execPath,["--input-type=module","-e",source],{env:{...childEnv,...patch},encoding:"utf8"});
  const blocked=run({RENDER_SERVICE_ID:TARGET.serviceId});
  assert.notEqual(blocked.status,0);
  assert.match(blocked.stderr,/LAB_NORMAL_STARTUP_FORBIDDEN/);
  assert.doesNotMatch(blocked.stdout,/provider-called|worker-called|seed-called/);
  const control=run({RENDER_SERVICE_ID:"srv-synthetic-unrelated"});
  assert.equal(control.status,0,control.stderr);
  assert.equal(control.stdout.trim(),"provider-called\nworker-called\nseed-called");
});
test("guard pins one service, internal DB host, DB user/name and exact approved Git revision", () => {
  const validated = validateLabConfig(env(), "inspect");
  assert.equal(validated.revision, revision);
  const checks = [
    {RENDER_SERVICE_ID: "srv-production"},
    {RENDER_SERVICE_NAME: "myworkstation-app"},
    {MWS_LAB_APPROVED_REVISION: "b".repeat(40)},
    {RENDER_GIT_COMMIT: "main", MWS_LAB_APPROVED_REVISION: "main"},
    {DATABASE_URL: "postgresql://myworkstation:fake@dpg-d9isee7avr4c73bdglog-a/myworkstation"},
    {DATABASE_URL: env().DATABASE_URL.replace(TARGET.databaseHost, TARGET.databaseHost + ".example.org")},
    {DATABASE_URL: env().DATABASE_URL.replace(TARGET.databaseName, "myworkstation")},
    {DATABASE_URL: env().DATABASE_URL.replace(TARGET.databaseUser, "postgres")},
    {DATABASE_URL: env().DATABASE_URL.replace(TARGET.databaseHost, TARGET.databaseHost + ":5433")},
    {DATABASE_URL: env().DATABASE_URL + "?host=localhost"},
    {DATABASE_URL: env().DATABASE_URL + "?schema=other"},
    {DATABASE_URL: env().DATABASE_URL + "?schema=public&schema=public"},
    {DATABASE_URL: env().DATABASE_URL + "?sslmode=disable"},
    {DATABASE_URL: env().DATABASE_URL + "?options=-c%20search_path=other"},
    {DATABASE_URL: env().DATABASE_URL + "#anything"},
    {DATABASE_URL: "not-a-url-secret"}
  ];
  for (const patch of checks) {
    assert.throws(() => validateLabConfig({...env(), ...patch}, "inspect"),
      error => error.name === "LabSafetyError" && !error.message.includes("synthetic-unit-test-only") &&
        !error.message.includes("not-a-url-secret"), JSON.stringify(Object.keys(patch)));
  }
  assert.doesNotThrow(() => validateLabConfig({...env(), DATABASE_URL: env().DATABASE_URL + "?schema=public&sslmode=require"}, "inspect"));
  for (const action of ["serve", "reset", "seed", "restore", undefined])
    assert.throws(() => validateLabConfig(env(), action), /LAB_ACTION_NOT_SUPPORTED/);
});
// Captured from isolated synthetic PostgreSQL after the exact schema-only DDL.
// This catalog-only fixture contains no identities or tenant data.
const readyCatalog = JSON.parse(readFileSync(new URL("./fixtures/persistent-lab-ready-catalog.synthetic.json",import.meta.url),"utf8"));
function mockDb({database=TARGET.databaseName, role=TARGET.databaseUser, withOwner=true, changeAfterSchema=false, catalogMode="ready"}={}) {
  const trace=[], transactional = [];
  let schemaApplied=false;
  const db = {
    trace, transactional,
    async $transaction(fn, options) {
      let readOnly=false;
      let catalogQuery=0;
      const tx={
        async $queryRaw(parts) {
          const sql=parts.join("?");
          assert.equal(readOnly,true);
          assert.match(sql,/pg_catalog\./);
          trace.push("catalog:"+catalogQuery);
          const rows=structuredClone(readyCatalog[catalogQuery++]);
          assert.ok(rows);
          if(catalogMode==="missing-index" && catalogQuery===2) return rows.filter(r=>r.name!=="UserSession_expiresAt_idx");
          if(catalogMode==="nullable-version" && catalogQuery===1) return rows.map(r=>r.relation==="User"&&r.column_name==="sessionVersion"?{...r,not_null:false}:r);
          return rows;
        },
        async $executeRawUnsafe(sql) {
          trace.push(sql);
          if(sql === "SET TRANSACTION READ ONLY") readOnly=true;
        },
        async $queryRawUnsafe(sql) {
          trace.push(sql);
          if(sql.startsWith("SELECT current_database")) return [{database,role,schema:"public",readonly:readOnly?"on":"off"}];
          if(sql.includes("FROM pg_catalog.pg_class c")) return ["Company","Store","User","Employee","Product","Sale","PurchaseOrder"].map(name=>({name,compatible:true}));
          if(sql.includes('FROM "public"."Company"')) return [{id:"synthetic-company"}];
          if(sql.includes('FROM "public"."Store"')) return [{id:"synthetic-store",companyId:"synthetic-company"}];
          if(sql.includes('FROM "public"."User"')) return [
            {id:"synthetic-admin",role:"SUPER_ADMIN",companyId:"synthetic-company",mustChangePassword:false,sessionVersion:0},
            ...(withOwner?[{id:"synthetic-owner",role:schemaApplied&&changeAfterSchema?"MANAGER":"OWNER",companyId:"synthetic-company",mustChangePassword:false,sessionVersion:0}]:[])
          ];
          if(sql.includes('FROM "public"."Employee"')) return [];
          if(sql.includes('FROM "public"."Product"')) return [{id:"synthetic-product",companyId:"synthetic-company"}];
          if(sql.includes('FROM "public"."Sale"') || sql.includes('FROM "public"."PurchaseOrder"')) return [];
          assert.fail("unexpected SQL");
        },
        markSchemaApplied(){schemaApplied=true;}
      };
      try {const result=await fn(tx); transactional.push("commit"); return result;}
      catch(error){transactional.push("rollback"); throw error;}
    }
  };
  return db;
}
test("inspect uses only fixed projections inside a read-only bounded transaction and returns a digest not identity rows", async () => {
  const db=mockDb();
  const result=await inspectLab(db,validateLabConfig(env(),"inspect"));
  assert.equal(result.readOnly,true);
  assert.match(result.scopeSha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(result.counts,{companies:1,stores:1,users:2,employees:0,products:1,sales:0,purchaseOrders:0});
  assert.equal(db.trace[0],"SET TRANSACTION READ ONLY");
  assert.equal(db.trace.length,12);
  assert.doesNotMatch(JSON.stringify(result),/synthetic-owner|synthetic-company|secret|postgresql:/);
  assert.equal((await inspectLab(mockDb(),validateLabConfig(env(),"inspect"))).scopeSha256,result.scopeSha256);
});
test("wrong reported database identity stops before any data projections; missing existing roles blocks", async () => {
  const db=mockDb({database:"myworkstation"});
  await assert.rejects(inspectLab(db,validateLabConfig(env(),"inspect")),/LAB_DATABASE_IDENTITY_MISMATCH/);
  assert(!db.trace.some(sql=>sql.includes('FROM "public"."Company"')));
  await assert.rejects(inspectLab(mockDb({withOwner:false}),validateLabConfig(env(),"inspect")),/LAB_EXISTING_ROLES_MISSING/);
});
test("verify requires independently approved fingerprint and stable secret; changed scope fails", async () => {
  assert.throws(()=>validateLabConfig(env(),"verify"),/LAB_SCOPE_NOT_APPROVED/);
  const baseline=await inspectLab(mockDb(),validateLabConfig(env(),"inspect"));
  const approved={...env(),MWS_LAB_APPROVED_SCOPE_SHA256:baseline.scopeSha256};
  assert.throws(()=>validateLabConfig({...approved,JWT_SECRET:"short"},"verify"),/LAB_STABLE_AUTH_SECRET_MISSING/);
  assert.equal((await inspectLab(mockDb(),validateLabConfig(approved,"verify"))).scopeSha256,baseline.scopeSha256);
  await assert.rejects(inspectLab(mockDb(),validateLabConfig({...approved,MWS_LAB_APPROVED_SCOPE_SHA256:"f".repeat(64)},"verify")),/LAB_SCOPE_CHANGED/);
  assert.throws(()=>validateLabConfig(approved,"platform-schema-only"),/LAB_SCHEMA_ACTION_NOT_APPROVED/);
});
test("verify refuses missing or incompatible catalog before business fingerprint",async()=>{
  const base=await inspectLab(mockDb(),validateLabConfig(env(),"inspect"));
  const approved={...env(),MWS_LAB_APPROVED_SCOPE_SHA256:base.scopeSha256};
  for(const [catalogMode,code] of [["missing-index","LAB_PLATFORM_SCHEMA_INCOMPLETE"],["nullable-version","LAB_PLATFORM_SCHEMA_INCOMPATIBLE"]]){
    const db=mockDb({catalogMode});
    await assert.rejects(inspectLab(db,validateLabConfig(approved,"verify")),new RegExp(code));
    assert.deepEqual(db.transactional,["rollback"]);
    assert.equal(db.trace.filter(sql=>sql.startsWith("catalog:")).length,4);
    assert.ok(!db.trace.some(sql=>sql.includes('FROM "public"."Company"')));
  }
});
// Only synthetic catalog rows. No real DB/client is constructed.
function mockSchemaCatalog(installedByRelation={}) {
  const statements=[], relations=[];
  return {
    statements, relations,
    async $queryRaw(parts, ...values) {
      assert.equal(values.length,1);
      const query=parts.join("?");
      assert.match(query,/pg_catalog\.pg_attribute/);
      assert.match(query,/pg_catalog\.to_regclass\(\?\)/);
      assert.match(query,/attnum > 0 AND NOT attisdropped/);
      relations.push(values[0]);
      return (installedByRelation[values[0]] || []).map(name=>({name}));
    },
    async $executeRawUnsafe(sql) {statements.push(sql);}
  };
}
const allPlatformColumns={
  '"Company"':["active","plan","trialEndsAt","licenseStatus","subscriptionStartsAt","subscriptionEndsAt","autoRenew","commercialNotes"],
  '"Store"':["responsibleEmail","cashCloseEmailEnabled"],
  '"User"':["mustChangePassword","totpSecret","totpEnabled","totpRecoveryCodes","sessionVersion"],
  '"PilotStoreProfile"':["loginTestedAt","shiftOpenTestedAt","shiftCloseTestedAt","kioskUnaffectedAt"]
};
test("platform schema-only does not seed or write DML, and normal data phase stays outside the extracted function", async () => {
  const db=mockSchemaCatalog(), {statements, relations}=db;
  await ensurePlatformSchemaOnly(db);
  assert.deepEqual(relations,Object.keys(allPlatformColumns));
  assert.equal(statements.length,37);
  for(const sql of statements) assert.match(sql.trim(),/^(ALTER TYPE|ALTER TABLE|CREATE TABLE|CREATE (?:UNIQUE )?INDEX) /);
  assert(!statements.some(sql=>/^\s*(INSERT|UPDATE|DELETE|TRUNCATE|DROP)\s/i.test(sql)));
});
test("schema-only avoids all no-op ADD COLUMN locks when columns already exist", async () => {
  const db=mockSchemaCatalog(allPlatformColumns);
  const missingDb=mockSchemaCatalog();
  await ensurePlatformSchemaOnly(db);
  await ensurePlatformSchemaOnly(missingDb);
  assert.deepEqual(db.relations,Object.keys(allPlatformColumns));
  assert.equal(db.statements.length,18);
  assert.deepEqual(db.statements,missingDb.statements.filter(sql=>!sql.includes("ADD COLUMN IF NOT EXISTS")));
});
test("schema-only adds only absent columns, preserves DDL order and exact definitions", async () => {
  const absent=["plan","cashCloseEmailEnabled","totpRecoveryCodes","shiftCloseTestedAt"];
  const installed=Object.fromEntries(Object.entries(allPlatformColumns).map(([relation,columns])=>[relation,columns.filter(name=>!absent.includes(name))]));
  const db=mockSchemaCatalog(installed);
  const missingDb=mockSchemaCatalog();
  await ensurePlatformSchemaOnly(db);
  await ensurePlatformSchemaOnly(missingDb);
  assert.deepEqual(db.statements.filter(sql=>sql.includes("ADD COLUMN IF NOT EXISTS")),[
    'ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "plan" TEXT NOT NULL DEFAULT \'TRIAL\'',
    'ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "cashCloseEmailEnabled" BOOLEAN NOT NULL DEFAULT true',
    'ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "totpRecoveryCodes" TEXT',
    'ALTER TABLE "PilotStoreProfile" ADD COLUMN IF NOT EXISTS "shiftCloseTestedAt" TIMESTAMPTZ'
  ]);
  assert.deepEqual(db.statements,missingDb.statements.filter(sql=>!sql.includes("ADD COLUMN IF NOT EXISTS") || absent.some(name=>sql.includes('ADD COLUMN IF NOT EXISTS "'+name+'"'))));
});
test("approved schema action verifies scope before and after; mutation or missing action refuses commit",async()=>{
  const baseline=await inspectLab(mockDb(),validateLabConfig(env(),"inspect"));
  const approved={...env(),MWS_LAB_APPROVED_SCOPE_SHA256:baseline.scopeSha256,MWS_LAB_APPROVED_ACTION:"platform-schema-only:"+revision};
  const config=validateLabConfig(approved,"platform-schema-only");
  const db=mockDb();
  let called=0;
  const result=await applyPlatformSchemaOnly(db,config,async tx=>{called++; await tx.$executeRawUnsafe("CREATE TABLE IF NOT EXISTS synthetic_ci_only (id TEXT)");});
  assert.equal(called,1);
  assert.equal(result.scopePreserved,true);
  assert.deepEqual(db.transactional,["commit","commit"]);
  const changed=mockDb({changeAfterSchema:true});
  await assert.rejects(applyPlatformSchemaOnly(changed,config,async tx=>tx.markSchemaApplied()),/LAB_EXISTING_ROLES_MISSING|LAB_SCOPE_CHANGED_AFTER_SCHEMA/);
  assert.deepEqual(changed.transactional,["commit","rollback"]);
  await assert.rejects(applyPlatformSchemaOnly(mockDb(),validateLabConfig(approved,"verify"),async()=>assert.fail("no schema action")),/LAB_SCHEMA_ACTION_NOT_APPROVED/);
});

test("the normal bootstrap delegates DDL before mutation and normal package launch gates every repair command", () => {
  const bootstrap=readFileSync(new URL("../src/platform-bootstrap.js",import.meta.url),"utf8");
  assert.match(bootstrap,/import \{ ensurePlatformSchemaOnly \} from "\.\/platform-schema-only\.js";/);
  assert.match(bootstrap,/export async function ensurePlatformSchema\(\)\{\s*await ensurePlatformSchemaOnly\(prisma\);/);
  const pkg=JSON.parse(readFileSync(new URL("../package.json",import.meta.url),"utf8"));
  const first="node --import dotenv/config src/persistent-lab-normal-start-barrier.js";
  for (const script of [pkg.scripts.start,pkg.scripts.dev]) assert.equal(script.split(" && ")[0],first);
  const barrier=new URL("../src/persistent-lab-normal-start-barrier.js",import.meta.url).href;
  const check=patch=>spawnSync(process.execPath,["--input-type=module","-e",'import '+JSON.stringify(barrier)+';'],{env:{PATH:process.env.PATH||"",...patch},encoding:"utf8"});
  // The actual package prefix aborts before the && chain. Test the barrier directly using an environment containing only synthetic markers.
  assert.notEqual(check({RENDER_SERVICE_ID:TARGET.serviceId}).status,0);
  assert.equal(check({RENDER_SERVICE_ID:"srv-synthetic-unrelated"}).status,0);
});
