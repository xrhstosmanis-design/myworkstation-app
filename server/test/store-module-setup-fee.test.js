import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {readFile} from "node:fs/promises";
import {cancelSetupFee,recordSetupFeeOnce,setupFeeToRecord,storeSetupFees,SETUP_FEE_EVENT} from "../src/services/store-module-setup-fee.js";
import {initialSetupFee} from "../../client/src/components/platform/store-module-pricing.js";
import {moduleCatalog} from "../src/services/module-catalog.js";

function fakeTx(prior=[]){
  const writes=[];
  return {writes,
    $queryRaw:async(strings,...v)=>{const sql=strings.join("?");
      if(sql.includes("to_regclass"))return [{name:"StoreOperatorAudit"}];
      return prior;},
    $executeRaw:async(strings,...v)=>{writes.push(v);prior.push({eventType:v[5],details:JSON.parse(v[6]),createdAt:new Date("2026-12-21T08:00:00Z")});return 1}};
}
const store={id:"st1",companyId:"c1"};

test("setup fee is recorded once per store and module; later toggles do not charge again",async()=>{
  const tx=fakeTx();
  assert.equal(await recordSetupFeeOnce(tx,{store,moduleKey:"CLAUDE_CONNECTOR",amount:1500,actorId:"sa"}),true);
  assert.equal(await recordSetupFeeOnce(tx,{store,moduleKey:"CLAUDE_CONNECTOR",amount:1500,actorId:"sa"}),false);
  assert.equal(tx.writes.length,1);assert.equal(tx.writes[0][5],SETUP_FEE_EVENT);
  const fees=await storeSetupFees(tx,"st1");
  assert.equal(fees.get("CLAUDE_CONNECTOR").amount,1500);
});

test("31/12: a store agreed at 0 € never gets the 1.500 € back by itself",()=>{
  const claude=moduleCatalog.find(module=>module.key==="CLAUDE_CONNECTOR");
  assert.equal(initialSetupFee({...claude,configured:true,monthlyPrice:0}),"0");
  assert.equal(initialSetupFee({...claude,configured:true,monthlyPrice:100}),"0");
  assert.equal(initialSetupFee({...claude,configured:false}),"1500");
  assert.equal(initialSetupFee({key:"X",configured:true}),"");
  assert.equal(initialSetupFee({key:"X",configured:true,setupFeeEur:50}),"50");
  assert.equal(setupFeeToRecord(claude,undefined),null);
  assert.equal(setupFeeToRecord(claude,0),null);
  assert.equal(setupFeeToRecord(claude,1500),1500);
  assert.equal(setupFeeToRecord({setupFeeEur:50},undefined),50);
  assert.equal(setupFeeToRecord({setupFeeEur:50},0),0);
  assert.equal(setupFeeToRecord(undefined,1500),null);
});

test("31/12: a cancelled fee disappears, keeps its history and can be agreed again",async()=>{
  const rows=[],tx=fakeTx(rows),args={store,moduleKey:"CLAUDE_CONNECTOR",actorId:"sa"};
  await assert.rejects(cancelSetupFee(tx,args),e=>e.status===409);
  await recordSetupFeeOnce(tx,{...args,amount:1500});
  assert.equal((await cancelSetupFee(tx,args)).amount,1500);
  assert.equal((await storeSetupFees(tx,"st1")).size,0);
  assert.equal(rows.length,2);
  await assert.rejects(cancelSetupFee(tx,args),e=>e.status===409);
  assert.equal(await recordSetupFeeOnce(tx,{...args,amount:900}),true);
  assert.equal((await storeSetupFees(tx,"st1")).get("CLAUDE_CONNECTOR").amount,900);
});

test("cancel route sits behind the Super Admin guard and the locked store mutation",async()=>{
  const src=await readFile(new URL("../src/routes/platform-store-modules.js",import.meta.url),"utf8");
  const guard=src.indexOf("isSuperAdmin(req.user)?next()"),route=src.indexOf("setup-fee/cancel");
  assert.ok(guard>0&&route>guard);
  assert.match(src.slice(route,route+700),/withStoreModuleMutation\([\s\S]*cancelSetupFee\(tx/);
});

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==="test"&&["localhost","127.0.0.1","postgres"].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
test("cancel works on real PostgreSQL and touches only its own store and module",{skip:!isolated()},async()=>{
  const {PrismaClient}=await import("@prisma/client");
  const schema="setupfee_"+crypto.randomUUID().replaceAll("-",""),url=new URL(process.env.DATABASE_URL);url.searchParams.set("schema",schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}});
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await db.$executeRawUnsafe(`CREATE TABLE "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    const other={id:"st2",companyId:"c1"},key="CLAUDE_CONNECTOR";
    for(const s of [store,other])await recordSetupFeeOnce(db,{store:s,moduleKey:key,amount:1500,actorId:"sa"});
    await recordSetupFeeOnce(db,{store,moduleKey:"OTHER",amount:50,actorId:"sa"});
    await cancelSetupFee(db,{store,moduleKey:key,actorId:"sa"});
    assert.deepEqual([...(await storeSetupFees(db,"st1")).keys()],["OTHER"]);
    assert.equal((await storeSetupFees(db,"st2")).get(key).amount,1500);
    const [{n}]=await db.$queryRaw`SELECT count(*)::int AS n FROM "StoreOperatorAudit"`;
    assert.equal(n,4);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
