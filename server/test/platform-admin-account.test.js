import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import bcrypt from "bcryptjs";
import {syncPlatformAdmin} from "../src/services/platform-admin-account.js";

const input={email:"admin@example.test",password:"first-password",fullName:"Διαχειριστής",companyId:"c1"};
function database(user){
  const writes=[];
  return {writes,user:{
    findUnique:async()=>user,
    create:async value=>{writes.push(["create",value.data])},
    update:async value=>{writes.push(["update",value.data])}
  },userSession:{updateMany:async value=>{writes.push(["sessions",value])}},$transaction:async list=>Promise.all(list)};
}
const stored=password=>({id:"u1",email:input.email,passwordHash:bcrypt.hashSync(password,4),fullName:input.fullName,role:"SUPER_ADMIN",companyId:"c1"});

test("a deploy with the same password writes nothing and keeps the open sessions",async()=>{
  const db=database(stored("first-password"));
  assert.equal(await syncPlatformAdmin(db,input),"UNCHANGED");
  assert.deepEqual(db.writes,[]);
});

test("a repaired role never carries the password with it",async()=>{
  const db=database({...stored("first-password"),role:"OWNER"});
  assert.equal(await syncPlatformAdmin(db,input),"UNCHANGED");
  assert.deepEqual(db.writes,[["update",{fullName:input.fullName,role:"SUPER_ADMIN",companyId:"c1"}]]);
});

test("a password changed in the environment is stored once and closes the old sessions",async()=>{
  const db=database(stored("old-password"));
  assert.equal(await syncPlatformAdmin(db,input),"PASSWORD_CHANGED");
  const [,data]=db.writes.find(([kind])=>kind==="update");
  assert.ok(await bcrypt.compare("first-password",data.passwordHash));
  assert.deepEqual(data.sessionVersion,{increment:1});
  const [,sessions]=db.writes.find(([kind])=>kind==="sessions");
  assert.deepEqual(sessions.where,{userId:"u1",revokedAt:null});
  assert.ok(sessions.data.revokedAt instanceof Date);
});

test("the first installation still creates the account, and startup uses the shared rule",async()=>{
  const db=database(null);
  assert.equal(await syncPlatformAdmin(db,input),"CREATED");
  assert.equal(db.writes[0][0],"create");
  assert.ok(await bcrypt.compare("first-password",db.writes[0][1].passwordHash));
  const seed=readFileSync(new URL("../prisma/seed.js",import.meta.url),"utf8");
  assert.match(seed,/syncPlatformAdmin\(prisma,/);
  assert.doesNotMatch(seed,/update:\{passwordHash/);
});
