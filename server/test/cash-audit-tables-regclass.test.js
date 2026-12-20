import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// Prisma $queryRaw cannot deserialize a column of type regclass. The shift
// investigation ("Ανάλυση παράδοσης και χειρόγραφων") failed in production with
// "Failed to deserialize column of type 'regclass'" because of this query.
test("existingAuditTables returns the audit table names as text, not regclass",()=>{
  const source=fs.readFileSync(new URL("../src/routes/cash-control.js",import.meta.url),"utf8");
  const start=source.indexOf("async function existingAuditTables(");
  assert.ok(start>=0);
  const body=source.slice(start,source.indexOf("\n}",start));
  for(const [table,alias] of [["StoreOperatorAudit","operator"],["PosSaleActionAudit","actions"],["PosSaleSafetyAudit","safety"]])
    assert.match(body,new RegExp(`CAST\\(to_regclass\\('"${table}"'\\) AS TEXT\\) AS "${alias}"`));
  assert.doesNotMatch(body.replace(/CAST\(to_regclass\('[^']+'\) AS TEXT\)/g,""),/to_regclass\(/);
});

test("no raw SELECT in the server returns a bare to_regclass column",()=>{
  const offenders=[];
  const walk=dir=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const path=`${dir}/${entry.name}`;if(entry.isDirectory())walk(path);else if(path.endsWith(".js")){
    const text=fs.readFileSync(path,"utf8");
    for(const match of text.matchAll(/SELECT\s+to_regclass\([^)]*\)\s+AS\s+"/g))offenders.push(`${path}: ${match[0]}`);
  }}};
  walk(new URL("../src",import.meta.url).pathname);
  assert.deepEqual(offenders,[]);
});
