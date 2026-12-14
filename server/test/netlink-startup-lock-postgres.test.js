import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";

function isolated(){
  try{
    const url=new URL(process.env.DATABASE_URL);
    return process.env.NODE_ENV==="test" && ["localhost","127.0.0.1","postgres"].includes(url.hostname) && /test/i.test(url.pathname);
  }catch{return false}
}

test("Netlink startup repairs missing objects but does not queue ALTER behind an existing reader",{skip:!isolated()},async()=>{
  const {PrismaClient}=await import("@prisma/client");
  const admin=new PrismaClient();
  const schema="netlink_lock_"+randomUUID().replaceAll("-","");
  const url=new URL(process.env.DATABASE_URL);
  url.searchParams.set("schema",schema);
  url.searchParams.set("connection_limit","1");
  const db=new PrismaClient({datasourceUrl:url.href});
  const script=fileURLToPath(new URL("../scripts/ensure-netlink-reports-compat.js",import.meta.url));
  function startup(){
    const child=new URL(url);
    child.searchParams.set("options","-c lock_timeout=600ms");
    const result=spawnSync(process.execPath,[script],{
      env:{...process.env,DATABASE_URL:child.href},encoding:"utf8",timeout:10000
    });
    assert.equal(result.status,0,result.error?.message||result.stderr);
  }
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await db.$executeRawUnsafe('CREATE TABLE "NetlinkTransaction" ("companyId" text,"storeId" text)');
    await db.$executeRawUnsafe('INSERT INTO "NetlinkTransaction" VALUES (\'company\',\'store\')');
    startup();
    await db.$transaction(async tx=>{
      await tx.$queryRawUnsafe('SELECT "issuanceIntentEnc" FROM "NetlinkTransaction"');
      startup();
      assert.equal((await tx.$queryRawUnsafe('SELECT "storeId" FROM "NetlinkTransaction"'))[0].storeId,"store");
    },{timeout:15000});
    await db.$executeRawUnsafe('ALTER TABLE "NetlinkTransaction" DROP COLUMN "fiscalEvidence"');
    startup();
    await db.$queryRawUnsafe('SELECT "fiscalEvidence" FROM "NetlinkTransaction"');
    for(const [kind,name] of [["INDEX","NetlinkTransaction_paid_checkout_idx"],["SEQUENCE","NetlinkPaidProviderRequestSeq"]]){
      await db.$executeRawUnsafe(`DROP ${kind} "${name}"`);
      startup();
      const [{present}]=await db.$queryRaw`SELECT to_regclass(format('%I.%I', current_schema(), ${name}::text)) IS NOT NULL AS present`;
      assert.equal(present,true);
    }
  }finally{
    await db.$disconnect();
    try{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)}finally{await admin.$disconnect()}
  }
});
