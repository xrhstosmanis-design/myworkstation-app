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
  function startup(expectReady=true){
    const child=new URL(url);
    child.searchParams.set("options","-c lock_timeout=600ms");
    const result=spawnSync(process.execPath,[script],{
      env:{...process.env,DATABASE_URL:child.href},encoding:"utf8",timeout:10000
    });
    if(expectReady){
      assert.equal(result.status,0,result.error?.message||result.stderr);
    }else{
      assert.equal(result.error,undefined);
      assert.notEqual(result.status,0);
      assert.match(result.stderr,/Netlink paid checkout index exists but is invalid, unready or attached elsewhere/);
      assert.doesNotMatch(result.stdout,/storage ready/);
    }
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

    // A real failed concurrent unique-index build retains an unusable name.
    // IF NOT EXISTS would silently keep it, so startup must stop before owner DDL.
    await db.$executeRawUnsafe('DROP INDEX "NetlinkTransaction_paid_checkout_idx"');
    await db.$executeRawUnsafe('INSERT INTO "NetlinkTransaction" ("companyId","storeId") VALUES (\'company\',\'second\')');
    await assert.rejects(db.$executeRawUnsafe('CREATE UNIQUE INDEX CONCURRENTLY "NetlinkTransaction_paid_checkout_idx" ON "NetlinkTransaction" ("companyId")'),/duplicate|could not create unique index/i);
    const indexState=async()=> (await db.$queryRaw`
      SELECT indisvalid, indisready FROM pg_catalog.pg_index
      WHERE indexrelid=to_regclass(format('%I.%I', current_schema(), 'NetlinkTransaction_paid_checkout_idx'))`)[0];
    assert.deepEqual(await indexState(),{indisvalid:false,indisready:false});
    await db.$executeRawUnsafe('ALTER TABLE "NetlinkTransaction" DROP COLUMN "fiscalEvidence"');
    startup(false);
    assert.deepEqual(await indexState(),{indisvalid:false,indisready:false});
    const [{present}]=await db.$queryRaw`SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
      WHERE attrelid=to_regclass('"NetlinkTransaction"') AND attname='fiscalEvidence' AND NOT attisdropped) AS present`;
    assert.equal(present,false,"startup must not partially repair the schema before failing closed");
    // Removing the invalid index is confined to this synthetic fixture.
    await db.$executeRawUnsafe('DROP INDEX "NetlinkTransaction_paid_checkout_idx"');
    startup();
    assert.deepEqual(await indexState(),{indisvalid:true,indisready:true});
    await db.$queryRawUnsafe('SELECT "fiscalEvidence" FROM "NetlinkTransaction"');
  }finally{
    await db.$disconnect();
    try{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)}finally{await admin.$disconnect()}
  }
});
