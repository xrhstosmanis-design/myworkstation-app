import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {TARGET, validateLabConfig} from "../src/persistent-lab-guard.js";
const barrier = new URL("../src/persistent-lab-normal-start-barrier.js", import.meta.url).href;
const source = 'import '+JSON.stringify(barrier)+';\n'+["provider","worker","seed"].map(name =>
  'import '+JSON.stringify("data:text/javascript,"+encodeURIComponent('console.log("'+name+'-called")'))+';').join("\n");
function run(url) {
  return spawnSync(process.execPath, ["--input-type=module","-e",source], {
    env:{PATH:process.env.PATH||"",DATABASE_URL:url},encoding:"utf8"
  });
}
const url = host => "postgresql://other:synthetic-only@"+host+"/other";
const aliases=[
  ["mixed-case short DNS",TARGET.databaseHost.toUpperCase()],
  ["mixed-case qualified DNS",TARGET.databaseHost.toUpperCase()+".example.invalid."],
  ["escaped ASCII hostname","%64"+TARGET.databaseHost.slice(1)],
  ["fully qualified DNS",TARGET.databaseHost+"."],
];
for (const [label,host] of aliases) test(label+" stops the actual normal startup barrier before hooks",()=>{
  const result=run(url(host));
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/LAB_NORMAL_STARTUP_FORBIDDEN/);
  assert.doesNotMatch(result.stdout,/provider-called|worker-called|seed-called/);
  assert.doesNotMatch(result.stderr,/synthetic-only/);
});
test("malformed path cannot mask independent exact database username",()=>{
  const result=run("postgresql://"+TARGET.databaseUser+":synthetic-only@other.invalid/%GG");
  assert.notEqual(result.status,0); assert.match(result.stderr,/LAB_NORMAL_STARTUP_FORBIDDEN/);
  assert.doesNotMatch(result.stdout,/provider-called|worker-called|seed-called/);
});
test("unrelated names, including lookalike suffixed name, still pass the barrier",()=>{
  for (const host of ["other.invalid",TARGET.databaseHost+"-unrelated.example.invalid"]) {
    const result=run(url(host));
    assert.equal(result.status,0,result.stderr);
    assert.equal(result.stdout.trim(),"provider-called\nworker-called\nseed-called");
  }
});
test("standalone approved launcher stays strict; aliases do not broaden admission",()=>{
  const revision="a".repeat(40);
  const env={RENDER_SERVICE_ID:TARGET.serviceId,RENDER_GIT_COMMIT:revision,MWS_LAB_APPROVED_REVISION:revision};
  const verified=host=>"postgresql://"+TARGET.databaseUser+":synthetic-only@"+host+"/"+TARGET.databaseName;
  assert.doesNotThrow(()=>validateLabConfig({...env,DATABASE_URL:verified(TARGET.databaseHost)},"inspect"));
  for (const [,host] of aliases) assert.throws(()=>validateLabConfig({...env,DATABASE_URL:verified(host)},"inspect"),/LAB_DATABASE_TARGET_MISMATCH/);
});
