import test from "node:test";
import assert from "node:assert/strict";
import {setStoreClaudeAccess} from "../src/services/backoffice-staff-claude-access.js";
import {decodeStoredStaffCapabilities,encodeStoredStaffCapabilities,posPermissionKeys} from "../src/services/staff-pos-permission-ceiling.js";

const owner={id:"o1",companyId:"c1",tokenType:"BACKOFFICE_USER",sessionId:"s1",role:"OWNER"};
function fakeDb(grants){
  const writes=[];
  const tx={writes,
    company:{findFirst:async()=>({id:"c1"})},
    $queryRawUnsafe:async()=>[{schema:"public",fence:null}],
    $queryRaw:async(strings,...v)=>{const sql=strings.join("?");
      if(sql.includes('FROM "User" u JOIN "UserSession"'))return [{id:"o1",companyId:"c1",role:"OWNER",fullName:"Ιδιοκτήτης"}];
      if(sql.includes('FROM "Store"'))return v[0]==="st1"?[{id:"st1"}]:[];
      if(sql.includes('FROM "BackofficeStaffGrant" g'))return grants;
      if(sql.includes("StoreLifecycle")||sql.includes("lifecycle"))return [{generation:1}];
      return [{generation:1}];},
    $executeRaw:async(strings,...v)=>{writes.push({sql:strings.join("?"),v});return 1}};
  return {writes,$transaction:async fn=>fn(tx)};
}

test("bulk Claude access changes only claude.use, keeps ceilings, audits each staff member, skips those already set",async()=>{
  const pos=[posPermissionKeys[0]];
  const grants=[
    {userId:"u1",revision:3,capabilities:encodeStoredStaffCapabilities(["invoices.read"],pos,[])},
    {userId:"u2",revision:1,capabilities:["invoices.read","claude.use"]}];
  const db=fakeDb(grants);
  const r=await setStoreClaudeAccess(db,owner,"st1",{enabled:true});
  assert.equal(r.changed,1);assert.equal(r.unchanged,1);assert.deepEqual(r.userIds,["u1"]);
  const upd=db.writes.find(w=>w.sql.includes('UPDATE "BackofficeStaffGrant"'));
  const stored=JSON.parse(upd.v[0]),decoded=decodeStoredStaffCapabilities(stored);
  assert.deepEqual(decoded.capabilities.sort(),["claude.use","invoices.read"]);
  assert.deepEqual(decoded.posPermissionCeiling,pos);
  assert.ok(db.writes.some(w=>w.sql.includes('"BackofficeStaffAudit"')&&w.v.includes("CLAUDE_ACCESS_GRANTED")));
});

test("bulk Claude access refuses staff sessions and unknown stores",async()=>{
  await assert.rejects(setStoreClaudeAccess(fakeDb([]),{...owner,staffAccess:true},"st1",{enabled:true}));
  await assert.rejects(setStoreClaudeAccess(fakeDb([]),owner,"zz",{enabled:true}),e=>e.status===404);
});
