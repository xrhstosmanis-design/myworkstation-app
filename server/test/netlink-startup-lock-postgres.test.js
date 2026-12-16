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
  function startup(expectReady=true,expectedError=/Netlink paid checkout index exists but is invalid, unready, attached elsewhere or structurally incompatible/){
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
      assert.match(result.stderr,expectedError);
      assert.doesNotMatch(result.stdout,/storage ready/);
    }
  }
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await db.$executeRawUnsafe('CREATE TABLE "NetlinkTransaction" ("companyId" text NOT NULL,"storeId" text NOT NULL,"requestId" text NOT NULL)');
    await db.$executeRawUnsafe('CREATE UNIQUE INDEX "NetlinkTransaction_store_request_uq" ON "NetlinkTransaction"("storeId","requestId")');
    await db.$executeRawUnsafe('INSERT INTO "NetlinkTransaction" VALUES (\'company\',\'store\',\'request\')');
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
    await db.$executeRawUnsafe('INSERT INTO "NetlinkTransaction" ("companyId","storeId","requestId") VALUES (\'company\',\'second\',\'request\')');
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

    // A valid+ready same-name index may still have a wrong definition. No owner
    // mutation may occur before rejecting it, and no automatic drop is allowed.
    const wrongShapes=[
      ['','("storeId")'],
      ['','("storeId","companyId","checkoutId") WHERE "issuanceIntentEnc" IS NOT NULL'],
      ['','("companyId","storeId","checkoutId")'],
      ['','("companyId","storeId","checkoutId") WHERE "issuanceIntentEnc" IS NULL'],
      ['','("companyId","storeId","checkoutId" DESC) WHERE "issuanceIntentEnc" IS NOT NULL'],
      ['','("companyId","storeId","checkoutId") INCLUDE ("cashReceivedBy") WHERE "issuanceIntentEnc" IS NOT NULL'],
      ['','("companyId" text_pattern_ops,"storeId","checkoutId") WHERE "issuanceIntentEnc" IS NOT NULL'],
      ['','(lower("companyId"),"storeId","checkoutId") WHERE "issuanceIntentEnc" IS NOT NULL'],
      ['UNIQUE ','("companyId","storeId","checkoutId") WHERE "issuanceIntentEnc" IS NOT NULL'],
    ];
    await db.$executeRawUnsafe('ALTER TABLE "NetlinkTransaction" DROP COLUMN "fiscalEvidence"');
    const definition=async()=> (await db.$queryRaw`
      SELECT pg_catalog.pg_get_indexdef(indexrelid) AS definition FROM pg_catalog.pg_index
      WHERE indexrelid=to_regclass(format('%I.%I', current_schema(), 'NetlinkTransaction_paid_checkout_idx'))`)[0].definition;
    for(const [kind,shape] of wrongShapes){
      await db.$executeRawUnsafe('DROP INDEX "NetlinkTransaction_paid_checkout_idx"');
      await db.$executeRawUnsafe(`CREATE ${kind}INDEX "NetlinkTransaction_paid_checkout_idx" ON "NetlinkTransaction" ${shape}`);
      assert.deepEqual(await indexState(),{indisvalid:true,indisready:true});
      const before=await definition();
      startup(false);
      assert.equal(await definition(),before,"startup must not replace the conflicting index");
      const [{present}]=await db.$queryRaw`SELECT EXISTS (SELECT 1 FROM pg_attribute
        WHERE attrelid=to_regclass('"NetlinkTransaction"') AND attname='fiscalEvidence' AND NOT attisdropped) AS present`;
      assert.equal(present,false,"startup must not partially repair the schema before failing closed");
    }
    await db.$executeRawUnsafe('DROP INDEX "NetlinkTransaction_paid_checkout_idx"');
    startup();
    assert.deepEqual(await indexState(),{indisvalid:true,indisready:true});
    await db.$queryRawUnsafe('SELECT "fiscalEvidence" FROM "NetlinkTransaction"');
    startup();

    // Correct names are not enough: exact column type/typmod matters. Reject
    // incompatible definitions before the owner can partly repair missing columns.
    const typeFor=async name=>(await db.$queryRaw`SELECT pg_catalog.format_type(atttypid,atttypmod) AS type
      FROM pg_catalog.pg_attribute WHERE attrelid=to_regclass('"NetlinkTransaction"')
      AND attname=${name}::text AND NOT attisdropped`)[0]?.type;
    for(const [name,bad,good] of [
      ['cashReceivedTotal','numeric(14,3)','numeric(14,2)'],
      ['cashReceivedTotal','numeric','numeric(14,2)'],
      ['cashReceivedAt','timestamp without time zone','timestamp with time zone'],
      ['cashReceivedBy','character varying(32)','text'],
      ['fiscalEvidence','json','jsonb'],
    ]){
      // Strictly synthetic fixture SQL; never automatically alter live columns.
      await db.$executeRawUnsafe(`ALTER TABLE "NetlinkTransaction" ALTER COLUMN "${name}" TYPE ${bad} USING NULL::${bad}`);
      assert.equal(await typeFor(name),bad);
      const missing=name==='fiscalEvidence'?'issuanceResultEnc':'fiscalEvidence';
      await db.$executeRawUnsafe(`ALTER TABLE "NetlinkTransaction" DROP COLUMN "${missing}"`);
      startup(false,/Netlink paid column type differs from owner definition/);
      assert.equal(await typeFor(name),bad,"startup must not alter an incompatible type");
      assert.equal(await typeFor(missing),undefined,"startup must not partly repair missing columns");
      await db.$executeRawUnsafe(`ALTER TABLE "NetlinkTransaction" ALTER COLUMN "${name}" TYPE ${good} USING NULL::${good}`);
      startup();
      assert.equal(await typeFor(name),good);
      assert.ok(await typeFor(missing));
      startup();
    }
    // Netlink paid IDs must remain within the owner sequence's contract.
    // These are synthetic schema DDL tests only; startup must never fix a
    // conflicting sequence, consume nextval or reset its high-water.
    const relation='"NetlinkPaidProviderRequestSeq"';
    const ownerSequenceSql='CREATE SEQUENCE '+relation+' AS INTEGER MINVALUE 1 MAXVALUE 2147483647 START WITH 1790000000 NO CYCLE';
    const sequenceState=async()=> (await db.$queryRaw`
      SELECT c.relkind::text AS kind,c.relpersistence::text AS persistence,
        p.seqtypid::regtype::text AS type,p.seqmin::text AS min,p.seqmax::text AS max,
        p.seqstart::text AS start,p.seqincrement::text AS increment,p.seqcache::text AS cache,p.seqcycle AS cycle,
        EXISTS (SELECT 1 FROM pg_catalog.pg_depend dep
          WHERE dep.classid='pg_catalog.pg_class'::regclass
            AND dep.objid=c.oid AND dep.refclassid='pg_catalog.pg_class'::regclass
            AND dep.deptype IN ('a','i')) AS owned
      FROM pg_catalog.pg_class c LEFT JOIN pg_catalog.pg_sequence p ON p.seqrelid=c.oid
      WHERE c.oid=to_regclass(format('%I.%I',current_schema(),'NetlinkPaidProviderRequestSeq'))`)[0];
    const currentValue=async()=> (await db.$queryRawUnsafe('SELECT last_value::text AS last, is_called AS called FROM '+relation))[0];
    const fiscalPresent=async()=> (await db.$queryRaw`SELECT EXISTS (SELECT 1 FROM pg_attribute
      WHERE attrelid=to_regclass('"NetlinkTransaction"') AND attname='fiscalEvidence' AND NOT attisdropped) AS present`)[0].present;
    const seqError=/Netlink paid provider sequence differs from owner definition/;
    const beforeReady=await currentValue();startup();assert.deepEqual(await currentValue(),beforeReady);
    for(const alter of [
      'AS BIGINT','MAXVALUE 2000000000','MINVALUE 2','INCREMENT BY 2','CYCLE','CACHE 16',
      'START WITH 1790000001','SET UNLOGGED','OWNED BY "NetlinkTransaction"."companyId"'
    ]){
      await db.$executeRawUnsafe('ALTER SEQUENCE '+relation+' '+alter);
      const old=await sequenceState(),before=await currentValue();
      await db.$executeRawUnsafe('ALTER TABLE "NetlinkTransaction" DROP COLUMN "fiscalEvidence"');
      startup(false,seqError);
      assert.deepEqual(await sequenceState(),old);
      assert.deepEqual(await currentValue(),before);
      assert.equal(await fiscalPresent(),false,"startup must fail before any partial repair");
      // Deliberate repair limited to the fresh test schema.
      await db.$executeRawUnsafe('DROP SEQUENCE '+relation);
      await db.$executeRawUnsafe(ownerSequenceSql);
      startup();assert.equal(await fiscalPresent(),true);
      assert.deepEqual(await currentValue(),{last:'1790000000',called:false});
    }
    await db.$executeRawUnsafe('DROP SEQUENCE '+relation);
    await db.$executeRawUnsafe('CREATE TABLE '+relation+' (id text)');
    await db.$executeRawUnsafe('INSERT INTO '+relation+" VALUES ('keep')");
    await db.$executeRawUnsafe('ALTER TABLE "NetlinkTransaction" DROP COLUMN "fiscalEvidence"');
    const colliding=await sequenceState();startup(false,seqError);
    assert.deepEqual(await sequenceState(),colliding);
    assert.deepEqual(await db.$queryRawUnsafe('SELECT id FROM '+relation),[{id:'keep'}]);
    assert.equal(await fiscalPresent(),false);
    await db.$executeRawUnsafe('DROP TABLE '+relation);
    startup();assert.equal(await fiscalPresent(),true);
    assert.deepEqual(await currentValue(),{last:'1790000000',called:false});
    // A prior allocation fixture is synthetic. Ready startup cannot consume or
    // reset an ID; actual restored high-water remains a separate acceptance gate.
    const [{allocated}]=await db.$queryRawUnsafe(`SELECT nextval('${relation}')::text AS allocated`);
    assert.equal(allocated,'1790000000');
    const used=await currentValue();assert.equal(used.called,true);
    startup();assert.deepEqual(await currentValue(),used);
  }finally{
    await db.$disconnect();
    try{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)}finally{await admin.$disconnect()}
  }
});

// A restored cancellation table is not ready solely because the named index
// exists. A wrong/nonunique index allows two requests per paid transaction.
test("Netlink cancellation startup requires actual uniqueness and denies duplicate restored data before owner DDL",{skip:!isolated()},async()=>{
  const {PrismaClient}=await import("@prisma/client");
  const admin=new PrismaClient();
  const schema="netlink_cancel_"+randomUUID().replaceAll("-","");
  const url=new URL(process.env.DATABASE_URL);
  url.searchParams.set("schema",schema);
  url.searchParams.set("connection_limit","1");
  const db=new PrismaClient({datasourceUrl:url.href});
  const script=fileURLToPath(new URL("../scripts/ensure-netlink-reports-compat.js",import.meta.url));
  function startup(expectedError){
    const child=new URL(url);
    child.searchParams.set("options","-c lock_timeout=600ms");
    const result=spawnSync(process.execPath,[script],{
      env:{...process.env,DATABASE_URL:child.href},encoding:"utf8",timeout:10000
    });
    if(!expectedError)assert.equal(result.status,0,result.error?.message||result.stderr);
    else{
      assert.equal(result.error,undefined);
      assert.notEqual(result.status,0);
      assert.match(result.stderr,expectedError);
      assert.doesNotMatch(result.stdout,/storage ready/);
    }
  }
  const tbl='"NetlinkCancellationRequest"', uq='"NetlinkCancellationRequest_transaction_uq"', ix='"NetlinkCancellationRequest_company_created_idx"';
  const sqlUq='CREATE UNIQUE INDEX '+uq+' ON '+tbl+' ("transactionId")';
  const sqlIx='CREATE INDEX '+ix+' ON '+tbl+' ("companyId","createdAt" DESC)';
  const add=async id=>await db.$executeRaw`INSERT INTO "NetlinkCancellationRequest" ("id","companyId","storeId","transactionId","reason")
    VALUES (${id},'company','store','synthetic-transaction','test')`;
  const fiscalPresent=async()=> (await db.$queryRaw`SELECT EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid=to_regclass('"NetlinkTransaction"') AND attname='fiscalEvidence' AND NOT attisdropped) AS present`)[0].present;
  const definition=async name=>(await db.$queryRaw`SELECT pg_get_indexdef(to_regclass(format('%I.%I', current_schema(), ${name}::text))) AS definition`)[0].definition;
  const count=async()=>Number((await db.$queryRaw`SELECT count(*) AS n FROM "NetlinkCancellationRequest"`)[0].n);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await db.$executeRawUnsafe('CREATE TABLE "NetlinkTransaction" ("companyId" text NOT NULL,"storeId" text NOT NULL,"requestId" text NOT NULL)');
    await db.$executeRawUnsafe('CREATE UNIQUE INDEX "NetlinkTransaction_store_request_uq" ON "NetlinkTransaction"("storeId","requestId")');
    await db.$executeRawUnsafe('INSERT INTO "NetlinkTransaction" VALUES (\'company\',\'store\',\'request\')');
    startup();await add("request1");
    await assert.rejects(add("request2"), err=>err?.meta?.code==="23505");
    await db.$transaction(async tx=>{
      await tx.$queryRawUnsafe('SELECT id FROM '+tbl);
      startup();
    },{timeout:15000});
    for(const [name,bad,good] of [
      [uq,'CREATE INDEX '+uq+' ON '+tbl+' ("transactionId")',sqlUq],
      [uq,'CREATE UNIQUE INDEX '+uq+' ON '+tbl+' ("transactionId") WHERE "status"=\'RESOLVED\'',sqlUq],
      [ix,'CREATE INDEX '+ix+' ON '+tbl+' ("companyId","createdAt")',sqlIx]
    ]){
      await db.$executeRawUnsafe('DROP INDEX '+name);await db.$executeRawUnsafe(bad);
      const old=await definition(name.slice(1,-1));
      await db.$executeRawUnsafe('ALTER TABLE "NetlinkTransaction" DROP COLUMN "fiscalEvidence"');
      startup(/Netlink cancellation index differs from owner definition/);
      assert.equal(await fiscalPresent(),false);
      assert.equal(await definition(name.slice(1,-1)),old);
      assert.equal(await count(),1);
      await db.$executeRawUnsafe('DROP INDEX '+name);await db.$executeRawUnsafe(good);startup();
      assert.equal(await fiscalPresent(),true);
    }
    await db.$executeRawUnsafe('ALTER TABLE '+tbl+' ALTER COLUMN "transactionId" DROP NOT NULL');
    startup(/Netlink cancellation table differs from owner definition/);
    await db.$executeRawUnsafe('ALTER TABLE '+tbl+' ALTER COLUMN "transactionId" SET NOT NULL');
    await db.$executeRawUnsafe('DROP INDEX '+uq);
    await add("request2");
    await db.$executeRawUnsafe('ALTER TABLE "NetlinkTransaction" DROP COLUMN "fiscalEvidence"');
    startup(/Netlink duplicate cancellation transactions/);
    assert.equal(await count(),2,"startup must never delete restored duplicate data");
    assert.equal(await fiscalPresent(),false,"startup must hold before other owner DDL");
    await db.$executeRawUnsafe('DELETE FROM '+tbl+' WHERE id=\'request2\'');
    startup();assert.equal(await fiscalPresent(),true);await assert.rejects(add("request2"), err=>err?.meta?.code==="23505");
    assert.equal(await count(),1);
  }finally{
    await db.$disconnect();
    try{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)}finally{await admin.$disconnect()}
  }
});

// No actual provider integration is imported. This tests only owner startup metadata.
const cases=[
  {name:'nonnullable cash collector',sqls:[
    `UPDATE "NetlinkTransaction" SET "cashReceivedBy"='synthetic-clerk'`,
    'ALTER TABLE "NetlinkTransaction" ALTER COLUMN "cashReceivedBy" SET NOT NULL'
  ],error:/unexpected nullability\/default\/generation/},
  {name:'fabricated dispatch timestamp default',sqls:[
    'ALTER TABLE "NetlinkTransaction" ALTER COLUMN "providerDispatchedAt" SET DEFAULT NOW()'
  ],error:/unexpected nullability\/default\/generation/},
  {name:'fabricated collection timestamp default',sqls:[
    'ALTER TABLE "NetlinkTransaction" ALTER COLUMN "cashReceivedAt" SET DEFAULT NOW()'
  ],error:/unexpected nullability\/default\/generation/},
  {name:'generated issuance outcome',sqls:[
    'ALTER TABLE "NetlinkTransaction" DROP COLUMN "issuanceResultEnc"',
    `ALTER TABLE "NetlinkTransaction" ADD COLUMN "issuanceResultEnc" TEXT GENERATED ALWAYS AS ('synthetic-generated'::text) STORED`
  ],error:/unexpected nullability\/default\/generation/},
  {name:'unlogged transaction table',sqls:[
    'ALTER TABLE "NetlinkTransaction" SET UNLOGGED'
  ],error:/paid table must be persistent/},
  {name:'legitimate missing ordinary column repairs',sqls:[],error:null}
];

for(const scenario of cases)test('Netlink paid metadata: '+scenario.name,{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client');
  const admin=new PrismaClient();
  const schema='netlink_contract_'+randomUUID().replaceAll('-','');
  const url=new URL(process.env.DATABASE_URL);
  url.searchParams.set('schema',schema);
  url.searchParams.set('connection_limit','1');
  const db=new PrismaClient({datasourceUrl:url.href});
  const script=fileURLToPath(new URL('../scripts/ensure-netlink-reports-compat.js',import.meta.url));
  function startup(){
    const child=new URL(url);
    child.searchParams.set('options','-c lock_timeout=1500ms');
    const r=spawnSync(process.execPath,[script],{
      env:{...process.env,DATABASE_URL:child.href},encoding:'utf8',timeout:10000
    });
    assert.equal(r.error,undefined);
    return r;
  }
  async function snapshot(){
    const col=await db.$queryRaw`
      SELECT a.attname AS name,pg_catalog.format_type(a.atttypid,a.atttypmod) AS type,
        a.attnotnull AS "notNull",a.atthasdef AS "hasDefault",
        a.attgenerated::text AS generated,a.attidentity::text AS identity,
        pg_catalog.pg_get_expr(d.adbin,d.adrelid,false) AS expr
      FROM pg_catalog.pg_attribute a
      LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE a.attrelid=to_regclass('"NetlinkTransaction"') AND a.attnum>0 AND NOT a.attisdropped
      ORDER BY a.attname`;
    const [seq]=await db.$queryRawUnsafe('SELECT last_value::text AS last,is_called AS called FROM "NetlinkPaidProviderRequestSeq"');
    const [{persistence}]=await db.$queryRaw`SELECT relpersistence::text AS persistence FROM pg_catalog.pg_class WHERE oid=to_regclass('"NetlinkTransaction"')`;
    // Explicit stable projection avoids invalidating the prepared statement when
    // startup adds the deliberately absent fiscalEvidence column.
    const beforeRows=await db.$queryRawUnsafe(
      'SELECT "companyId","storeId","issuanceIntentEnc","checkoutId","cashReceivedTotal","issuanceResultEnc","cashReceivedAt","cashReceivedBy","providerDispatchedAt" FROM "NetlinkTransaction"');
    return {col,seq,persistence,rows:beforeRows};
  }
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await db.$executeRawUnsafe('CREATE TABLE "NetlinkTransaction" ("companyId" text NOT NULL,"storeId" text NOT NULL,"requestId" text NOT NULL)');
    await db.$executeRawUnsafe('CREATE UNIQUE INDEX "NetlinkTransaction_store_request_uq" ON "NetlinkTransaction"("storeId","requestId")');
    await db.$executeRawUnsafe(`INSERT INTO "NetlinkTransaction" VALUES ('synthetic-company','synthetic-store','synthetic-request')`);
    let ready=startup();
    assert.equal(ready.status,0,ready.stderr);
    for(const sql of scenario.sqls)await db.$executeRawUnsafe(sql); // disposable fixture only
    await db.$executeRawUnsafe('ALTER TABLE "NetlinkTransaction" DROP COLUMN "fiscalEvidence"');
    const before=await snapshot();
    const result=startup();
    const after=await snapshot();
    console.log(JSON.stringify({scenario:scenario.name,status:result.status,
      storageReady:/storage ready/.test(result.stdout),missingColumnPreserved:!after.col.some(c=>c.name==='fiscalEvidence'),
      rowStable:JSON.stringify(before.rows)===JSON.stringify(after.rows),counterStable:JSON.stringify(before.seq)===JSON.stringify(after.seq)}));
    if(scenario.error){
      assert.notEqual(result.status,0,'restored abnormal metadata must fail before any paid owner repair');
      assert.match(result.stderr,scenario.error);
      assert.doesNotMatch(result.stdout,/storage ready/);
      assert.deepEqual(after,before);
    }else{
      assert.equal(result.status,0,result.stderr);
      assert.match(result.stdout,/storage ready/);
      assert.deepEqual(after.col.filter(c=>c.name!=='fiscalEvidence'),before.col);
      assert.deepEqual(after.col.find(c=>c.name==='fiscalEvidence'),{
        name:'fiscalEvidence',type:'jsonb',notNull:false,hasDefault:false,generated:'',identity:'',expr:null
      });
      assert.deepEqual(after.rows,before.rows);
      assert.deepEqual(after.seq,before.seq);
      assert.equal(startup().status,0);
      assert.deepEqual(await snapshot(),after);
    }
  }finally{
    await db.$disconnect();
    try{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)}
    finally{await admin.$disconnect();}
  }
});

const targetCases=[
 {name:'view',ddl:'CREATE VIEW "NetlinkTransaction" AS SELECT "companyId","storeId" FROM "control_source"',bad:true},
 {name:'materialized view',ddl:'CREATE MATERIALIZED VIEW "NetlinkTransaction" AS SELECT "companyId","storeId" FROM "control_source"',bad:true},
 {name:'sequence',ddl:'CREATE SEQUENCE "NetlinkTransaction" START WITH 100',bad:true},
 {name:'partitioned parent',ddl:'CREATE TABLE "NetlinkTransaction" ("companyId" text,"storeId" text) PARTITION BY LIST ("companyId")',bad:true},
 {name:'genuinely absent owner table defers',ddl:null,bad:false}
];
for(const c of targetCases)test('Netlink paid target admission: '+c.name,{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client');
 const admin=new PrismaClient();
 const schema='netlink_target_'+randomUUID().replaceAll('-','');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);url.searchParams.set('connection_limit','1');
 const db=new PrismaClient({datasourceUrl:url.href});
 const script=fileURLToPath(new URL('../scripts/ensure-netlink-reports-compat.js',import.meta.url));
 function startup(){
  const child=new URL(url);child.searchParams.set('options','-c lock_timeout=1500ms');
  const r=spawnSync(process.execPath,[script],{env:{...process.env,DATABASE_URL:child.href},encoding:'utf8',timeout:10000});
  assert.equal(r.error,undefined);
  return r;
 }
 async function snapshot(){
  const objects=await db.$queryRaw`
    SELECT c.relname AS name,c.relkind::text AS kind,c.relpersistence::text AS persistence,
      ARRAY(SELECT a.attname FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) AS columns
    FROM pg_catalog.pg_class c WHERE c.relnamespace=pg_catalog.to_regnamespace(quote_ident(current_schema())) ORDER BY c.relname`;
  const source=await db.$queryRawUnsafe('SELECT "companyId","storeId" FROM "control_source"');
  return {objects,source};
 }
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  await db.$executeRawUnsafe('CREATE TABLE "control_source" ("companyId" text,"storeId" text)');
  await db.$executeRawUnsafe("INSERT INTO \"control_source\" VALUES ('synthetic-company','synthetic-store')");
  if(c.ddl)await db.$executeRawUnsafe(c.ddl);
  const before=await snapshot(),result=startup(),after=await snapshot();
  const providerSeq=after.objects.some(x=>x.name==='NetlinkPaidProviderRequestSeq');
  console.log(JSON.stringify({scenario:c.name,status:result.status,storageReady:/storage ready/.test(result.stdout),providerSeq,changed:JSON.stringify(before)!==JSON.stringify(after)}));
  if(c.bad){
   assert.notEqual(result.status,0);
   assert.doesNotMatch(result.stdout,/storage ready/);
   assert.deepEqual(after,before,'must reject before creating sequence, column, index or cancellation objects');
   assert.match(result.stderr,/paid target is not the expected persistent ordinary table/);
  }else{
   assert.equal(result.status,0,result.stderr);
   assert.equal(providerSeq,false);
   assert.equal(after.objects.some(x=>x.name==='NetlinkTransaction'),false);
   assert.equal(after.objects.some(x=>x.name==='NetlinkCancellationRequest'),true);
   assert.deepEqual(after.source,before.source);
  }
 }finally{
  await db.$disconnect();try{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)}finally{await admin.$disconnect();}
 }
});

// Additional tenant scope owner contract regression.
const tenantCanonical='"companyId" text NOT NULL,"storeId" text NOT NULL';
const tenantCases=[
  {name:'missing companyId',ddl:'"storeId" text NOT NULL',insert:"('store')",bad:true},
  {name:'missing storeId',ddl:'"companyId" text NOT NULL',insert:"('company')",bad:true},
  {name:'wrong type scope',ddl:'"companyId" integer NOT NULL,"storeId" text NOT NULL',insert:"(1,'store')",bad:true},
  {name:'nullable companyId',ddl:'"companyId" text,"storeId" text NOT NULL',insert:"(NULL,'store')",bad:true},
  {name:'nullable storeId',ddl:'"companyId" text NOT NULL,"storeId" text',insert:"('company',NULL)",bad:true},
  {name:'default companyId',ddl:`"companyId" text NOT NULL DEFAULT 'fallback',"storeId" text NOT NULL`,insert:"(DEFAULT,'store')",bad:true},
  {name:'generated storeId',ddl:`"companyId" text NOT NULL,"storeId" text GENERATED ALWAYS AS ("companyId" || '-store') STORED NOT NULL`,insert:"('company',DEFAULT)",bad:true},
  {name:'canonical tenant keys preserve readiness',ddl:tenantCanonical,insert:"('company','store')",bad:false}
];
for(const c of tenantCases)test('Netlink paid tenant-key contract: '+c.name,{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client');
 const admin=new PrismaClient();
 const schema='netlink_tenant_contract_'+randomUUID().replaceAll('-','');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);url.searchParams.set('connection_limit','1');
 const db=new PrismaClient({datasourceUrl:url.href});
 const script=fileURLToPath(new URL('../scripts/ensure-netlink-reports-compat.js',import.meta.url));
 function startup(){
  const child=new URL(url);child.searchParams.set('options','-c lock_timeout=1500ms');
  const r=spawnSync(process.execPath,[script],{env:{...process.env,DATABASE_URL:child.href},encoding:'utf8',timeout:10000});
  assert.equal(r.error,undefined);
  return r;
 }
 async function snapshot(){
  const objects=await db.$queryRaw`
    SELECT c.relname AS name,c.relkind::text AS kind,c.relpersistence::text AS persistence,
      ARRAY(SELECT a.attname||':'||pg_catalog.format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text||':'||a.atthasdef::text||':'||a.attgenerated::text
        FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) AS columns
    FROM pg_catalog.pg_class c WHERE c.relnamespace=pg_catalog.to_regnamespace(quote_ident(current_schema())) ORDER BY c.relname`;
  const source=await db.$queryRawUnsafe('SELECT row_to_json(t) AS row FROM "NetlinkTransaction" t');
  return {objects,source};
 }
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  await db.$executeRawUnsafe('CREATE TABLE "NetlinkTransaction" ('+c.ddl+')');
  await db.$executeRawUnsafe('INSERT INTO "NetlinkTransaction" VALUES '+c.insert);
  await db.$executeRawUnsafe('ALTER TABLE "NetlinkTransaction" ADD COLUMN "requestId" text');
  await db.$executeRawUnsafe("UPDATE \"NetlinkTransaction\" SET \"requestId\"='request'");
  await db.$executeRawUnsafe('ALTER TABLE "NetlinkTransaction" ALTER COLUMN "requestId" SET NOT NULL');
  if(!c.bad)await db.$executeRawUnsafe('CREATE UNIQUE INDEX "NetlinkTransaction_store_request_uq" ON "NetlinkTransaction"("storeId","requestId")');
  const before=await snapshot(),result=startup(),after=await snapshot();
  const providerSeq=after.objects.some(x=>x.name==='NetlinkPaidProviderRequestSeq');
  console.log(JSON.stringify({scenario:c.name,status:result.status,storageReady:/storage ready/.test(result.stdout),providerSeq,changed:JSON.stringify(before)!==JSON.stringify(after)}));
  if(c.bad){
   assert.notEqual(result.status,0);
   assert.doesNotMatch(result.stdout,/storage ready/);
   assert.deepEqual(after,before,'must reject before creating sequence, column, index or cancellation objects');
   assert.match(result.stderr,/Netlink paid tenant keys differ from owner definition/);
  }else{
   assert.equal(result.status,0,result.stderr);
   assert.equal(providerSeq,true);
   assert.equal(after.objects.some(x=>x.name==='NetlinkCancellationRequest'),true);
   assert.deepEqual(after.source.map(x=>({companyId:x.row.companyId,storeId:x.row.storeId})),before.source.map(x=>({companyId:x.row.companyId,storeId:x.row.storeId})));
   const repaired=await snapshot();
   assert.equal(startup().status,0);
   assert.deepEqual(await snapshot(),repaired);
  }
 }finally{
  await db.$disconnect();try{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)}finally{await admin.$disconnect()}
 }
});

// Additional durable store/request arbiter owner regression.
const ownerKey='"NetlinkTransaction_store_request_uq"';
const canonicalDDL='CREATE UNIQUE INDEX '+ownerKey+' ON "NetlinkTransaction"("storeId","requestId")';
const ownerCases=[
 {name:'missing uniqueness index',ddl:null,bad:true},
 {name:'same name nonunique',ddl:'CREATE INDEX '+ownerKey+' ON "NetlinkTransaction"("storeId","requestId")',bad:true},
 {name:'same name unique on wrong columns',ddl:'CREATE UNIQUE INDEX '+ownerKey+' ON "NetlinkTransaction"("companyId","requestId")',bad:true},
 {name:'same name partial uniqueness',ddl:'CREATE UNIQUE INDEX '+ownerKey+' ON "NetlinkTransaction"("storeId","requestId") WHERE "storeId" IS NOT NULL',bad:true},
 {name:'same name deferred constraint',ddl:'ALTER TABLE "NetlinkTransaction" ADD CONSTRAINT '+ownerKey+' UNIQUE ("storeId","requestId") DEFERRABLE INITIALLY DEFERRED',bad:true},
 {name:'same name on wrong table',ddl:'CREATE UNIQUE INDEX '+ownerKey+' ON "control_source"("storeId","requestId")',bad:true},
 {name:'same name extra included column',ddl:'CREATE UNIQUE INDEX '+ownerKey+' ON "NetlinkTransaction"("storeId","requestId") INCLUDE ("companyId")',bad:true},
 {name:'nullable requestId with otherwise correct index',column:'"requestId" text',value:'NULL',ddl:canonicalDDL,bad:true},
 {name:'numeric requestId with otherwise correct index',column:'"requestId" integer NOT NULL',value:'123',ddl:canonicalDDL,bad:true},
 {name:'default requestId with otherwise correct index',column:`"requestId" text NOT NULL DEFAULT 'fallback'`,value:'DEFAULT',ddl:canonicalDDL,bad:true},
 {name:'correct explicit unique owner',ddl:canonicalDDL,bad:false}
];
for(const c of ownerCases)test('Netlink paid request owner contract: '+c.name,{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client');
 const admin=new PrismaClient();
 const schema='netlink_request_contract_'+randomUUID().replaceAll('-','');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);url.searchParams.set('connection_limit','1');
 const db=new PrismaClient({datasourceUrl:url.href});
 const script=fileURLToPath(new URL('../scripts/ensure-netlink-reports-compat.js',import.meta.url));
 function startup(){
  const child=new URL(url);child.searchParams.set('options','-c lock_timeout=1500ms');
  const r=spawnSync(process.execPath,[script],{env:{...process.env,DATABASE_URL:child.href},encoding:'utf8',timeout:10000});
  assert.equal(r.error,undefined);
  return r;
 }
 async function snapshot(){
  const objects=await db.$queryRaw`
    SELECT c.relname AS name,c.relkind::text AS kind,c.relpersistence::text AS persistence,
      ARRAY(SELECT a.attname||':'||pg_catalog.format_type(a.atttypid,a.atttypmod)
        FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) AS columns,
      CASE WHEN c.relkind='i' THEN pg_catalog.pg_get_indexdef(c.oid) ELSE NULL END AS "definition"
    FROM pg_catalog.pg_class c WHERE c.relnamespace=pg_catalog.to_regnamespace(quote_ident(current_schema())) ORDER BY c.relname`;
  const source=await db.$queryRawUnsafe('SELECT row_to_json(t) AS row FROM "NetlinkTransaction" t');
  return {objects,source};
 }
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  await db.$executeRawUnsafe('CREATE TABLE "NetlinkTransaction" ("companyId" text NOT NULL,"storeId" text NOT NULL,'+(c.column||'"requestId" text NOT NULL')+')');
  await db.$executeRawUnsafe("INSERT INTO \"NetlinkTransaction\" VALUES ('company','store',"+(c.value||"'request'")+")");
  await db.$executeRawUnsafe('CREATE TABLE "control_source" ("storeId" text NOT NULL,"requestId" text NOT NULL)');
  await db.$executeRawUnsafe('INSERT INTO "control_source" VALUES (\'store\',\'request\')');
  if(c.ddl)await db.$executeRawUnsafe(c.ddl);
  const before=await snapshot(),result=startup(),after=await snapshot();
  const providerSeq=after.objects.some(x=>x.name==='NetlinkPaidProviderRequestSeq');
  console.log(JSON.stringify({scenario:c.name,status:result.status,storageReady:/storage ready/.test(result.stdout),providerSeq,changed:JSON.stringify(before)!==JSON.stringify(after)}));
  if(c.bad){
   assert.notEqual(result.status,0);
   assert.doesNotMatch(result.stdout,/storage ready/);
   assert.deepEqual(after,before,'must reject before creating sequence, column, index or cancellation objects');
   assert.match(result.stderr,/Netlink paid request uniqueness differs from owner definition/);
  }else{
   assert.equal(result.status,0,result.stderr);
   assert.equal(providerSeq,true);
   const inserted=await db.$executeRawUnsafe('INSERT INTO "NetlinkTransaction" ("companyId","storeId","requestId") VALUES (\'company\',\'store\',\'request\') ON CONFLICT ("storeId","requestId") DO NOTHING');
   assert.equal(inserted,0);
   const valid=await db.$executeRawUnsafe('INSERT INTO "NetlinkTransaction" ("companyId","storeId","requestId") VALUES (\'company\',\'other-store\',\'request\') ON CONFLICT ("storeId","requestId") DO NOTHING');
   assert.equal(valid,1);
   const rows=await db.$queryRawUnsafe('SELECT "companyId","storeId","requestId" FROM "NetlinkTransaction" ORDER BY "storeId"');
   assert.deepEqual(rows,[{companyId:'company',storeId:'other-store',requestId:'request'},{companyId:'company',storeId:'store',requestId:'request'}]);
  }
 }finally{
  await db.$disconnect();try{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)}finally{await admin.$disconnect()}
 }
});

const ownerDDL='CREATE UNIQUE INDEX "NetlinkTransaction_store_request_uq" ON "NetlinkTransaction"("storeId","requestId")';
const inferredArbiterCases=[
 {name:'extra deferred exact unique constraint',ddl:'ALTER TABLE "NetlinkTransaction" ADD CONSTRAINT "restored_extra" UNIQUE ("storeId","requestId") DEFERRABLE INITIALLY DEFERRED',bad:true},
 {name:'extra immediate deferrable exact constraint',ddl:'ALTER TABLE "NetlinkTransaction" ADD CONSTRAINT "restored_extra" UNIQUE ("storeId","requestId") DEFERRABLE INITIALLY IMMEDIATE',bad:true},
 {name:'extra deferred reversed constraint',ddl:'ALTER TABLE "NetlinkTransaction" ADD CONSTRAINT "restored_extra" UNIQUE ("requestId","storeId") DEFERRABLE INITIALLY DEFERRED',bad:true},
 {name:'extra deferred constraint with INCLUDE',ddl:'ALTER TABLE "NetlinkTransaction" ADD CONSTRAINT "restored_extra" UNIQUE ("storeId","requestId") INCLUDE ("companyId") DEFERRABLE INITIALLY DEFERRED',bad:true},
 {name:'unrelated deferred constraint',ddl:'ALTER TABLE "NetlinkTransaction" ADD CONSTRAINT "restored_extra" UNIQUE ("companyId","other") DEFERRABLE INITIALLY DEFERRED',bad:false},
 {name:'extra immediate reversed index',ddl:'CREATE UNIQUE INDEX "restored_extra" ON "NetlinkTransaction" ("requestId","storeId")',bad:false},
 {name:'extra partial index',ddl:'CREATE UNIQUE INDEX "restored_extra" ON "NetlinkTransaction" ("requestId","storeId") WHERE "other" IS NOT NULL',bad:false},
 {name:'canonical only',ddl:null,bad:false},
];
for(const c of inferredArbiterCases)test('Netlink inferred request arbiter: '+c.name,{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client');
 const admin=new PrismaClient();
 const schema='netlink_inferred_'+randomUUID().replaceAll('-','');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);url.searchParams.set('connection_limit','1');
 const db=new PrismaClient({datasourceUrl:url.href});
 const script=fileURLToPath(new URL('../scripts/ensure-netlink-reports-compat.js',import.meta.url));
 function startup(){
  const child=new URL(url);child.searchParams.set('options','-c lock_timeout=1500ms');
  const r=spawnSync(process.execPath,[script],{env:{...process.env,DATABASE_URL:child.href},encoding:'utf8',timeout:10000});
  assert.equal(r.error,undefined);
  return r;
 }
 async function snapshot(){
  const objects=await db.$queryRaw`
    SELECT c.relname AS name,c.relkind::text AS kind,c.relpersistence::text AS persistence,
      ARRAY(SELECT a.attname||':'||pg_catalog.format_type(a.atttypid,a.atttypmod)
        FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) AS columns,
      CASE WHEN c.relkind='i' THEN pg_catalog.pg_get_indexdef(c.oid) ELSE NULL END AS "definition"
    FROM pg_catalog.pg_class c WHERE c.relnamespace=pg_catalog.to_regnamespace(quote_ident(current_schema())) ORDER BY c.relname`;
  const source=await db.$queryRawUnsafe('SELECT row_to_json(t) AS row FROM "NetlinkTransaction" t ORDER BY t."storeId",t."requestId"');
  return {objects,source};
 }
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  await db.$executeRawUnsafe('CREATE TABLE "NetlinkTransaction" ("companyId" text NOT NULL,"storeId" text NOT NULL,"requestId" text NOT NULL,"other" text)');
  await db.$executeRawUnsafe("INSERT INTO \"NetlinkTransaction\" VALUES ('company','store','request','first')");
  await db.$executeRawUnsafe(ownerDDL);
  if(c.ddl)await db.$executeRawUnsafe(c.ddl);
  const replay=()=>db.$executeRawUnsafe("INSERT INTO \"NetlinkTransaction\" (\"companyId\",\"storeId\",\"requestId\",\"other\") VALUES ('company','store','request','other-value') ON CONFLICT (\"storeId\",\"requestId\") DO NOTHING");
  if(c.bad)await assert.rejects(db.$executeRawUnsafe("INSERT INTO \"NetlinkTransaction\" (\"companyId\",\"storeId\",\"requestId\",\"other\") VALUES ('company','store','new-request','other-value') ON CONFLICT (\"storeId\",\"requestId\") DO NOTHING"),/ON CONFLICT does not support deferrable unique constraints/);
  else assert.equal(await replay(),0);
  const before=await snapshot(),result=startup(),after=await snapshot();
  console.log(JSON.stringify({scenario:c.name,status:result.status,storageReady:/storage ready/.test(result.stdout),changed:JSON.stringify(before)!==JSON.stringify(after),providerSeq:after.objects.some(x=>x.name==='NetlinkPaidProviderRequestSeq')}));
  if(c.bad){
   assert.notEqual(result.status,0);
   assert.doesNotMatch(result.stdout,/storage ready/);
   assert.deepEqual(after,before,'must reject before sequence/paid/cancellation DDL');
   assert.match(result.stderr,/Netlink paid request uniqueness differs from owner definition/);
  }else{
   assert.equal(result.status,0,result.stderr);
   assert.equal(await replay(),0);
   const inserted=await db.$executeRawUnsafe("INSERT INTO \"NetlinkTransaction\" (\"companyId\",\"storeId\",\"requestId\",\"other\") VALUES ('company','other-store','request','other-value') ON CONFLICT (\"storeId\",\"requestId\") DO NOTHING");
   assert.equal(inserted,1);
   const rows=await db.$queryRawUnsafe('SELECT "companyId","storeId","requestId" FROM "NetlinkTransaction" ORDER BY "storeId"');
   assert.deepEqual(rows,[{companyId:'company',storeId:'other-store',requestId:'request'},{companyId:'company',storeId:'store',requestId:'request'}]);
  }
 }finally{
  await db.$disconnect();try{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)}finally{await admin.$disconnect()}
 }
});


// DML admission guard: rowcount alone does not establish a durable provider
// claim when a restored trigger can rewrite NEW, or suppress the insert.
const hookCases=[
 {name:'paid claim rewritten to READY',rel:'NetlinkTransaction',event:'UPDATE',body:"NEW.status:=OLD.status; RETURN NEW;",bad:true,probe:'claim'},
 {name:'paid reservation rewritten to another request',rel:'NetlinkTransaction',event:'INSERT',body:"NEW.\"requestId\":='rewritten'; RETURN NEW;",bad:true,probe:'reserve'},
 {name:'cancellation insertion silently suppressed',rel:'NetlinkCancellationRequest',event:'INSERT',body:"RETURN NULL;",bad:true,probe:'cancel'},
 {name:'cancellation scope rewritten',rel:'NetlinkCancellationRequest',event:'INSERT',body:"NEW.\"storeId\":='foreign'; RETURN NEW;",bad:true,probe:'cancel-scope'},
 {name:'disabled paid claim hook',rel:'NetlinkTransaction',event:'UPDATE',body:"NEW.status:=OLD.status; RETURN NEW;",disabled:true,bad:false,probe:'claim'},
 {name:'unrelated active hook',rel:'control',event:'INSERT',body:"RETURN NULL;",bad:false,probe:'reserve'},
 {name:'canonical with internal FK triggers',fk:true,bad:false,probe:'claim'},
 {name:'canonical only',bad:false,probe:'cancel'}
];
for(const c of hookCases)test('Netlink restored DML hook: '+c.name,{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client');
 const admin=new PrismaClient();
 const schema='netlink_hooks_'+randomUUID().replaceAll('-','');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);url.searchParams.set('connection_limit','1');
 const db=new PrismaClient({datasourceUrl:url.href});
 const script=fileURLToPath(new URL('../scripts/ensure-netlink-reports-compat.js',import.meta.url));
 function startup(){
  const child=new URL(url);child.searchParams.set('options','-c lock_timeout=1500ms');
  const r=spawnSync(process.execPath,[script],{env:{...process.env,DATABASE_URL:child.href},encoding:'utf8',timeout:10000});
  assert.equal(r.error,undefined);
  return r;
 }
 async function snapshot(){
  const objects=await db.$queryRaw`
    SELECT c.relname AS name,c.relkind::text AS kind,
      ARRAY(SELECT a.attname||':'||pg_catalog.format_type(a.atttypid,a.atttypmod) FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) AS columns,
      CASE WHEN c.relkind='i' THEN pg_catalog.pg_get_indexdef(c.oid) ELSE NULL END AS "definition"
    FROM pg_catalog.pg_class c WHERE c.relnamespace=pg_catalog.to_regnamespace(quote_ident(current_schema())) ORDER BY c.relname`;
  const hooks=await db.$queryRaw`SELECT c.relname AS relation,t.tgname AS name,t.tgenabled::text AS enabled,t.tgisinternal AS internal,
    pg_catalog.pg_get_triggerdef(t.oid,false) AS definition FROM pg_catalog.pg_trigger t
    JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
    WHERE c.relnamespace=pg_catalog.to_regnamespace(quote_ident(current_schema())) ORDER BY c.relname,t.tgname`;
  const source=await db.$queryRawUnsafe('SELECT row_to_json(t) AS row FROM "NetlinkTransaction" t ORDER BY t.id');
  const cancellation=await db.$queryRawUnsafe('SELECT row_to_json(t) AS row FROM "NetlinkCancellationRequest" t ORDER BY t.id');
  return {objects,hooks,source,cancellation};
 }
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  await db.$executeRawUnsafe('CREATE TABLE "control" (id text PRIMARY KEY)');
  await db.$executeRawUnsafe("INSERT INTO \"control\" VALUES ('company')");
  await db.$executeRawUnsafe('CREATE TABLE "NetlinkTransaction" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"requestId" text NOT NULL,"status" text NOT NULL)');
  await db.$executeRawUnsafe("INSERT INTO \"NetlinkTransaction\" VALUES ('seed','company','store','request','READY_FOR_PAYMENT')");
  await db.$executeRawUnsafe('CREATE UNIQUE INDEX "NetlinkTransaction_store_request_uq" ON "NetlinkTransaction"("storeId","requestId")');
  await db.$executeRawUnsafe(`CREATE TABLE "NetlinkCancellationRequest" (
      "id" TEXT PRIMARY KEY, "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "transactionId" TEXT NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'PENDING_NETLINK',"reason" TEXT NOT NULL,"requestedById" TEXT,"requestedByName" TEXT,
      "netlinkReference" TEXT,"netlinkResponse" TEXT,"resolvedAt" TIMESTAMPTZ,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await db.$executeRawUnsafe('CREATE UNIQUE INDEX "NetlinkCancellationRequest_transaction_uq" ON "NetlinkCancellationRequest"("transactionId")');
  await db.$executeRawUnsafe('CREATE INDEX "NetlinkCancellationRequest_company_created_idx" ON "NetlinkCancellationRequest"("companyId","createdAt" DESC)');
  if(c.fk)await db.$executeRawUnsafe('ALTER TABLE "NetlinkTransaction" ADD CONSTRAINT company_fk FOREIGN KEY ("companyId") REFERENCES "control"(id)');
  if(c.rel){
   await db.$executeRawUnsafe(`CREATE FUNCTION restored_hook() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${c.body} END; $$`);
   await db.$executeRawUnsafe(`CREATE TRIGGER restored_hook BEFORE ${c.event} ON "${c.rel}" FOR EACH ROW EXECUTE FUNCTION restored_hook()`);
   if(c.disabled)await db.$executeRawUnsafe(`ALTER TABLE "${c.rel}" DISABLE TRIGGER restored_hook`);
  }
  // Actually exercise the hazardous changed row semantics in a throwaway
  // transaction and roll back. Never run any provider store/network method.
  const rollback=new Error('rollback synthetic DML probe');
  let hazard;
  await assert.rejects(db.$transaction(async tx=>{
   if(c.probe==='claim'){
    const n=await tx.$executeRawUnsafe("UPDATE \"NetlinkTransaction\" SET status='EXECUTING' WHERE id='seed' AND status='READY_FOR_PAYMENT'");
    const [row]=await tx.$queryRawUnsafe("SELECT status FROM \"NetlinkTransaction\" WHERE id='seed'");
    assert.equal(n,1);hazard=row.status!=='EXECUTING';
   }else if(c.probe==='reserve'){
    const n=await tx.$executeRawUnsafe("INSERT INTO \"NetlinkTransaction\" VALUES ('new','company','store','new-request','READY_FOR_PAYMENT') ON CONFLICT (\"storeId\",\"requestId\") DO NOTHING");
    const [row]=await tx.$queryRawUnsafe("SELECT \"requestId\" AS request FROM \"NetlinkTransaction\" WHERE id='new'");
    hazard=n!==1||row?.request!=='new-request';
   }else{
    const n=await tx.$executeRawUnsafe("INSERT INTO \"NetlinkCancellationRequest\" (\"id\",\"companyId\",\"storeId\",\"transactionId\",\"reason\") VALUES ('can','company','store','seed','synthetic')");
    const [row]=await tx.$queryRawUnsafe("SELECT \"storeId\" AS store FROM \"NetlinkCancellationRequest\" WHERE id='can'");
    hazard=n!==1||row?.store!=='store';
   }
   assert.equal(hazard,c.bad,'native DML hazard reproduced only on bad shapes');
   throw rollback;
  }), e=>e===rollback);
  const before=await snapshot(),result=startup(),after=await snapshot();
  console.log(JSON.stringify({scenario:c.name,nativeDMLHazard:hazard,status:result.status,storageReady:/storage ready/.test(result.stdout),changed:JSON.stringify(before)!==JSON.stringify(after),providerSeq:after.objects.some(x=>x.name==='NetlinkPaidProviderRequestSeq')}));
  if(c.bad){
   assert.notEqual(result.status,0);
   assert.doesNotMatch(result.stdout,/storage ready/);
   assert.deepEqual(after,before,'must reject before sequence/paid/cancellation DDL');
   assert.match(result.stderr,/Netlink owner relation has an enabled non-internal DML trigger/);
  }else{
   assert.equal(result.status,0,result.stderr);
   assert.deepEqual(after.source.map(x=>({id:x.row.id,status:x.row.status,requestId:x.row.requestId})),before.source.map(x=>({id:x.row.id,status:x.row.status,requestId:x.row.requestId})));
   assert.deepEqual(after.hooks,before.hooks);
   assert.deepEqual(after.cancellation,before.cancellation);
   assert.equal(startup().status,0);
   assert.deepEqual(await snapshot(),after);
  }
 }finally{
  await db.$disconnect();try{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)}finally{await admin.$disconnect()}
 }
});
const relationGraphCases=[
 {name:'partitioned paid root with child hook',part:'paid',oldBlocked:true,probe:'claim'},
 {name:'partitioned cancellation root with child hook',part:'cancel',oldBlocked:true,probe:'cancel'},
 {name:'ordinary paid inherited child hooks in a foreign schema',inherit:'paid',hook:true,probe:'claim'},
 {name:'ordinary paid inherited child duplicates owner request',inherit:'paid',probe:'duplicate-paid'},
 {name:'ordinary cancellation inherited child duplicates owner transaction',inherit:'cancel',probe:'duplicate-cancel'},
 {name:'unrelated inheritance control',unrelated:true,ok:true,probe:'none'},
 {name:'canonical standalone control',ok:true,probe:'none'},
];
for(const c of relationGraphCases)test('Netlink restored relation graph: '+c.name,{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client');const admin=new PrismaClient();
 const schema='owner_graph_'+randomUUID().replaceAll('-',''),foreign=schema+'_child';
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);url.searchParams.set('connection_limit','1');
 const db=new PrismaClient({datasourceUrl:url.href});
 const script=fileURLToPath(new URL('../scripts/ensure-netlink-reports-compat.js',import.meta.url));
 function startup(){const r=spawnSync(process.execPath,[script],{env:{...process.env,DATABASE_URL:url.href},encoding:'utf8',timeout:10000});assert.equal(r.error,undefined);return r}
 async function snapshot(){
  const relations=await db.$queryRawUnsafe(`SELECT n.nspname AS ns,c.relname, c.relkind::text kind, ARRAY(SELECT a.attname||':'||pg_catalog.format_type(a.atttypid,a.atttypmod) FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) AS columns FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('${schema}','${foreign}') ORDER BY ns,c.relname`);
  const hooks=await db.$queryRawUnsafe(`SELECT n.nspname AS ns,c.relname,t.tgname,pg_catalog.pg_get_triggerdef(t.oid) AS definition FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('${schema}','${foreign}') ORDER BY ns,c.relname,t.tgname`);
  const paid=await db.$queryRawUnsafe('SELECT row_to_json(t) AS row FROM "NetlinkTransaction" t ORDER BY t.id');
  const cancel=await db.$queryRawUnsafe('SELECT row_to_json(t) AS row FROM "NetlinkCancellationRequest" t ORDER BY t.id');
  return {relations,hooks,paid,cancel};
 }
 const paidBase='"id" text,"companyId" text NOT NULL,"storeId" text NOT NULL,"requestId" text NOT NULL,"status" text NOT NULL';
 const cancelBase='"id" text,"companyId" text NOT NULL,"storeId" text NOT NULL,"transactionId" text NOT NULL,"status" text NOT NULL DEFAULT \'PENDING_NETLINK\',"reason" text NOT NULL,"requestedById" text,"requestedByName" text,"netlinkReference" text,"netlinkResponse" text,"resolvedAt" timestamptz,"createdAt" timestamptz NOT NULL DEFAULT NOW(),"updatedAt" timestamptz NOT NULL DEFAULT NOW()';
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);await admin.$executeRawUnsafe(`CREATE SCHEMA "${foreign}"`);
  await db.$executeRawUnsafe(`CREATE TABLE "NetlinkTransaction" (${paidBase}, PRIMARY KEY(id${c.part==='paid'?', "storeId"':''})) ${c.part==='paid'?'PARTITION BY LIST ("storeId")':''}`);
  await db.$executeRawUnsafe('CREATE UNIQUE INDEX "NetlinkTransaction_store_request_uq" ON "NetlinkTransaction"("storeId","requestId")');
  await db.$executeRawUnsafe(`CREATE TABLE "NetlinkCancellationRequest" (${cancelBase}, PRIMARY KEY(id${c.part==='cancel'?', "transactionId"':''})) ${c.part==='cancel'?'PARTITION BY LIST ("transactionId")':''}`);
  await db.$executeRawUnsafe('CREATE UNIQUE INDEX "NetlinkCancellationRequest_transaction_uq" ON "NetlinkCancellationRequest"("transactionId")');
  await db.$executeRawUnsafe('CREATE INDEX "NetlinkCancellationRequest_company_created_idx" ON "NetlinkCancellationRequest"("companyId","createdAt" DESC)');
  const child=`"${foreign}".child`;
  if(c.part==='paid')await db.$executeRawUnsafe(`CREATE TABLE ${child} PARTITION OF "NetlinkTransaction" FOR VALUES IN ('store')`);
  if(c.part==='cancel')await db.$executeRawUnsafe(`CREATE TABLE ${child} PARTITION OF "NetlinkCancellationRequest" FOR VALUES IN ('tx')`);
  if(c.inherit)await db.$executeRawUnsafe(`CREATE TABLE ${child} () INHERITS ("${c.inherit==='paid'?'NetlinkTransaction':'NetlinkCancellationRequest'}")`);
  if(c.unrelated){await db.$executeRawUnsafe('CREATE TABLE unrelated(id text)');await db.$executeRawUnsafe(`CREATE TABLE ${child} () INHERITS (unrelated)`)}
  if(c.part||c.hook){
   await db.$executeRawUnsafe(`CREATE FUNCTION restored_hook() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${c.part==='cancel'?'RETURN NULL;':'NEW.status:=OLD.status; RETURN NEW;'} END; $$`);
   await db.$executeRawUnsafe(`CREATE TRIGGER restored_hook BEFORE ${c.part==='cancel'?'INSERT':'UPDATE'} ON ${child} FOR EACH ROW EXECUTE FUNCTION restored_hook()`);
  }
  const seedPaid='VALUES (\'seed\',\'company\',\'store\',\'request\',\'READY_FOR_PAYMENT\')';
  if(c.probe==='claim')await db.$executeRawUnsafe(`INSERT INTO ${c.inherit?child:'"NetlinkTransaction"'} ${seedPaid}`);
  if(c.probe==='duplicate-paid'){
    await db.$executeRawUnsafe(`INSERT INTO "NetlinkTransaction" ${seedPaid}`);
    await db.$executeRawUnsafe(`INSERT INTO ${child} VALUES ('child','company','store','request','READY_FOR_PAYMENT')`);
  }
  if(c.probe==='duplicate-cancel'){
    for(const [rel,id] of [['"NetlinkCancellationRequest"','parent'],[child,'child']])await db.$executeRawUnsafe(`INSERT INTO ${rel} (id,"companyId","storeId","transactionId",reason) VALUES ('${id}','company','store','tx','synthetic')`);
  }
  let hazard=false;const rollback=new Error('rollback synthetic');
  await assert.rejects(db.$transaction(async tx=>{
    if(c.probe==='claim'){const n=await tx.$executeRawUnsafe("UPDATE \"NetlinkTransaction\" SET status='EXECUTING' WHERE id='seed' AND status='READY_FOR_PAYMENT'");assert.equal(n,1);const [row]=await tx.$queryRawUnsafe("SELECT status FROM \"NetlinkTransaction\" WHERE id='seed'");hazard=row.status!=='EXECUTING'}
    if(c.probe==='cancel'){const n=await tx.$executeRawUnsafe("INSERT INTO \"NetlinkCancellationRequest\" (id,\"companyId\",\"storeId\",\"transactionId\",reason) VALUES ('id','company','store','tx','synthetic')");hazard=n===0}
    if(c.probe==='duplicate-paid'){const rows=await tx.$queryRawUnsafe("SELECT id FROM \"NetlinkTransaction\" WHERE \"storeId\"='store' AND \"requestId\"='request'");hazard=rows.length===2}
    if(c.probe==='duplicate-cancel'){const rows=await tx.$queryRawUnsafe("SELECT id FROM \"NetlinkCancellationRequest\" WHERE \"transactionId\"='tx'");hazard=rows.length===2}
    assert.equal(hazard,!c.ok);throw rollback;
  }), e=>e===rollback);
  const before=await snapshot(),result=startup(),after=await snapshot();
  console.log(JSON.stringify({scenario:c.name,nativeDMLHazard:hazard,status:result.status,storageReady:/storage ready/.test(result.stdout),changed:JSON.stringify(before)!==JSON.stringify(after),providerSeq:after.relations.some(x=>x.relname==='NetlinkPaidProviderRequestSeq')}));
  if(c.ok){assert.equal(result.status,0,result.stderr);assert.deepEqual(after.paid,before.paid);assert.deepEqual(after.cancel,before.cancel);assert.deepEqual(after.hooks,before.hooks)}
  else{assert.notEqual(result.status,0);assert.doesNotMatch(result.stdout,/storage ready/);assert.deepEqual(before,after);assert.match(result.stderr,/inheritance\/partition edge|not the expected persistent ordinary table|cancellation table differs/)}
 }finally{await db.$disconnect();try{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${foreign}" CASCADE`);await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)}finally{await admin.$disconnect()}}
});
const rewriteRlsCases=[
 {name:'paid claim creates an unauthorized extra row',owner:'paid',rule:'update',bad:true},
 {name:'paid reserve has an INSERT rule that prevents ON CONFLICT',owner:'paid',rule:'insert',bad:true},
 {name:'cancellation insert discarded by a rule',owner:'cancel',rule:'nothing',bad:true},
 {name:'paid RLS hides existing owner request from non-bypass role',owner:'paid',rls:true,bad:true},
 {name:'cancellation RLS hides existing transaction from non-bypass role',owner:'cancel',rls:true,force:true,bad:true},
 {name:'disabled paid UPDATE rule control',owner:'paid',rule:'update',disabled:true},
 {name:'disabled paid INSERT rule control',owner:'paid',rule:'insert',disabled:true},
 {name:'forced flag with disabled RLS control',owner:'paid',force:true,rls:false,visibilityControl:true},
 {name:'unrelated rule and RLS control',owner:'other',rule:'update',rls:true},
 {name:'canonical owner control',owner:'paid'},
];
for(const c of rewriteRlsCases)test('Netlink restored rewrite / row security: '+c.name,{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client');const admin=new PrismaClient();
 const schema='owner_rule_'+randomUUID().replaceAll('-','');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);url.searchParams.set('connection_limit','1');
 const db=new PrismaClient({datasourceUrl:url.href});
 const script=fileURLToPath(new URL('../scripts/ensure-netlink-reports-compat.js',import.meta.url));
 function startup(){const r=spawnSync(process.execPath,[script],{env:{...process.env,DATABASE_URL:url.href},encoding:'utf8',timeout:10000});assert.equal(r.error,undefined);return r}
 async function snapshot(){
  const relations=await db.$queryRawUnsafe(`SELECT c.relname,c.relkind::text kind,c.relrowsecurity rls,c.relforcerowsecurity force, ARRAY(SELECT a.attname||':'||pg_catalog.format_type(a.atttypid,a.atttypmod) FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) columns FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='${schema}' ORDER BY c.relname`);
  const rules=await db.$queryRawUnsafe(`SELECT c.relname,r.rulename,r.ev_enabled::text enabled,pg_catalog.pg_get_ruledef(r.oid) definition FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace JOIN pg_catalog.pg_rewrite r ON r.ev_class=c.oid WHERE n.nspname='${schema}' ORDER BY c.relname,r.rulename`);
  const paid=await db.$queryRawUnsafe('SELECT row_to_json(t) row FROM "NetlinkTransaction" t ORDER BY t.id');
  const cancel=await db.$queryRawUnsafe('SELECT row_to_json(t) row FROM "NetlinkCancellationRequest" t ORDER BY t.id');
  const outbox=await db.$queryRawUnsafe('SELECT event FROM sink ORDER BY event');
  return {relations,rules,paid,cancel,outbox};
 }
 const paidBase='"id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"requestId" text NOT NULL,"status" text NOT NULL';
 const cancelBase='"id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"transactionId" text NOT NULL,"status" text NOT NULL DEFAULT \'PENDING_NETLINK\',"reason" text NOT NULL,"requestedById" text,"requestedByName" text,"netlinkReference" text,"netlinkResponse" text,"resolvedAt" timestamptz,"createdAt" timestamptz NOT NULL DEFAULT NOW(),"updatedAt" timestamptz NOT NULL DEFAULT NOW()';
 const owner=c.owner==='cancel'?'"NetlinkCancellationRequest"':c.owner==='other'?'unrelated':'"NetlinkTransaction"';
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  await db.$executeRawUnsafe(`CREATE TABLE "NetlinkTransaction" (${paidBase})`);
  await db.$executeRawUnsafe('CREATE UNIQUE INDEX "NetlinkTransaction_store_request_uq" ON "NetlinkTransaction"("storeId","requestId")');
  await db.$executeRawUnsafe(`CREATE TABLE "NetlinkCancellationRequest" (${cancelBase})`);
  await db.$executeRawUnsafe('CREATE UNIQUE INDEX "NetlinkCancellationRequest_transaction_uq" ON "NetlinkCancellationRequest"("transactionId")');
  await db.$executeRawUnsafe('CREATE INDEX "NetlinkCancellationRequest_company_created_idx" ON "NetlinkCancellationRequest"("companyId","createdAt" DESC)');
  await db.$executeRawUnsafe('CREATE TABLE sink(event text NOT NULL)');
  await db.$executeRawUnsafe('CREATE TABLE unrelated(id text PRIMARY KEY,status text NOT NULL)');
  await db.$executeRawUnsafe("INSERT INTO \"NetlinkTransaction\" VALUES ('seed','company','store','request','READY_FOR_PAYMENT')");
  await db.$executeRawUnsafe("INSERT INTO \"NetlinkCancellationRequest\" (id,\"companyId\",\"storeId\",\"transactionId\",reason) VALUES ('can','company','store','tx','synthetic')");
  if(c.rule==='update')await db.$executeRawUnsafe(`CREATE RULE restored_rule AS ON UPDATE TO ${owner} DO ALSO INSERT INTO sink VALUES ('extra-event')`);
  if(c.rule==='insert')await db.$executeRawUnsafe(`CREATE RULE restored_rule AS ON INSERT TO ${owner} DO ALSO INSERT INTO sink VALUES ('extra-event')`);
  if(c.rule==='nothing')await db.$executeRawUnsafe(`CREATE RULE restored_rule AS ON INSERT TO ${owner} DO INSTEAD NOTHING`);
  if(c.disabled)await db.$executeRawUnsafe(`ALTER TABLE ${owner} DISABLE RULE restored_rule`);
  if(c.rls)await db.$executeRawUnsafe(`ALTER TABLE ${owner} ENABLE ROW LEVEL SECURITY`);
  if(c.force)await db.$executeRawUnsafe(`ALTER TABLE ${owner} FORCE ROW LEVEL SECURITY`);
  let hazard=false;let observed='';const rollback=new Error('rollback synthetic');
  if(c.rule==='insert'&&!c.disabled){
   // Exact repository reserve SQL uses this conflict target; native PG rejects
   // any INSERT rule regardless of owner index correctness.
   await assert.rejects(db.$transaction(async tx=>tx.$executeRawUnsafe("INSERT INTO \"NetlinkTransaction\" VALUES ('replacement','company','store','request','READY_FOR_PAYMENT') ON CONFLICT (\"storeId\",\"requestId\") DO NOTHING")),e=>{observed=String(e.meta?.code);hazard=observed==='0A000';return hazard});
  }else await assert.rejects(db.$transaction(async tx=>{
    if(c.rule==='insert'&&c.disabled){
     const n=await tx.$executeRawUnsafe("INSERT INTO \"NetlinkTransaction\" VALUES ('replacement','company','store','second','READY_FOR_PAYMENT') ON CONFLICT (\"storeId\",\"requestId\") DO NOTHING");
     hazard=n!==1; observed='affected='+n;
    }else if((c.rls && c.bad)||c.visibilityControl){
     // Built-in, pre-existing NOLOGIN role has read privileges but no BYPASSRLS.
     // No additional account/credential is created in this synthetic fixture.
     await tx.$executeRawUnsafe('SET LOCAL ROLE pg_read_all_data');
     const rows=await tx.$queryRawUnsafe(`SELECT id FROM ${owner}`);
     hazard=rows.length===0;observed='role-visible-rows='+rows.length;
    }else if(c.rule==='nothing'){
     const n=await tx.$executeRawUnsafe("INSERT INTO \"NetlinkCancellationRequest\" (id,\"companyId\",\"storeId\",\"transactionId\",reason) VALUES ('new','company','store','second','synthetic')");
     hazard=n===0;observed='affected='+n;
    }else{
     const n=await tx.$executeRawUnsafe("UPDATE \"NetlinkTransaction\" SET status='EXECUTING' WHERE id='seed' AND status='READY_FOR_PAYMENT'");
     const rows=await tx.$queryRawUnsafe('SELECT event FROM sink');
     const result=await tx.$queryRawUnsafe("SELECT status FROM \"NetlinkTransaction\" WHERE id='seed'");
     assert.equal(n,1);assert.equal(result[0].status,'EXECUTING');
     hazard=rows.length!==0;observed='affected='+n+',extra-events='+rows.length;
    }
    throw rollback;
  }), e=>e===rollback);
  assert.equal(hazard,!!c.bad,'native DML hazard reproduced only on bad shapes');
  const before=await snapshot(),result=startup(),after=await snapshot();
  console.log(JSON.stringify({scenario:c.name,nativeDMLHazard:hazard,observed,status:result.status,storageReady:/storage ready/.test(result.stdout),changed:JSON.stringify(before)!==JSON.stringify(after),providerSeq:after.relations.some(x=>x.relname==='NetlinkPaidProviderRequestSeq')}));
  if(c.bad){
   assert.notEqual(result.status,0);assert.doesNotMatch(result.stdout,/storage ready/);
   assert.deepEqual(before,after,'must HOLD before DDL and leave owner data, rules, RLS and sink unchanged');
   assert.match(result.stderr,c.rls?/Netlink owner relation .*row security/:/Netlink owner relation .*DML rewrite rule/);
  }else{
   assert.equal(result.status,0,result.stderr);assert.deepEqual(after.rules,before.rules);assert.deepEqual(after.outbox,before.outbox);
   assert.deepEqual(after.paid.map(x=>({id:x.row.id,status:x.row.status,requestId:x.row.requestId})),before.paid.map(x=>({id:x.row.id,status:x.row.status,requestId:x.row.requestId})));assert.deepEqual(after.cancel,before.cancel);
   assert.equal(startup().status,0);assert.deepEqual(await snapshot(),after);
  }
 }finally{await db.$disconnect();try{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)}finally{await admin.$disconnect()}}
});

// Restored collation must preserve byte-exact ledger ownership.
const collationCases=[
 {name:'paid company equality crosses byte-distinct tenant',table:'paid',field:'companyId',bad:true},
 {name:'paid store equality crosses byte-distinct tenant',table:'paid',field:'storeId',bad:true},
 {name:'paid request equality collapses distinct reservation key',table:'paid',field:'requestId',bad:true},
 {name:'paid status predicate accepts noncanonical token',table:'paid',field:'status',bad:true},
 {name:'cancellation transaction equality conflates distinct owners',table:'cancel',field:'transactionId',bad:true},
 {name:'cancellation company equality crosses byte-distinct tenant',table:'cancel',field:'companyId',bad:true},
 {name:'deterministic ICU equality remains byte-exact',table:'paid',field:'companyId',deterministic:true},
 {name:'unrelated nondeterministic collation does not block owner startup',table:'unrelated',field:'value'},
 {name:'canonical owner collation control',table:'paid'},
];
for(const c of collationCases)test('Netlink owner collation: '+c.name,{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client');const admin=new PrismaClient();
 const schema='owner_collation_'+randomUUID().replaceAll('-','');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);url.searchParams.set('connection_limit','1');
 const db=new PrismaClient({datasourceUrl:url.href});
 const script=fileURLToPath(new URL('../scripts/ensure-netlink-reports-compat.js',import.meta.url));
 function startup(){const r=spawnSync(process.execPath,[script],{env:{...process.env,DATABASE_URL:url.href},encoding:'utf8',timeout:10000});assert.equal(r.error,undefined);return r}
 async function snapshot(){
  const relations=await db.$queryRawUnsafe(`SELECT c.relname,c.relkind::text kind, ARRAY(SELECT a.attname||':'||pg_catalog.format_type(a.atttypid,a.atttypmod)||':'||COALESCE(co.collname,'')||':'||COALESCE(co.collisdeterministic::text,'') FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_collation co ON co.oid=a.attcollation WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) columns FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='${schema}' ORDER BY c.relname`);
  const paid=await db.$queryRawUnsafe('SELECT row_to_json(t) row FROM "NetlinkTransaction" t ORDER BY t.id');
  const cancel=await db.$queryRawUnsafe('SELECT row_to_json(t) row FROM "NetlinkCancellationRequest" t ORDER BY t.id');
  return {relations,paid,cancel};
 }
 const targetName=c.table==='paid'?'NetlinkTransaction':c.table==='cancel'?'NetlinkCancellationRequest':'unrelated';
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  // PostgreSQL native equality. Use ICU secondary strength (case-insensitive
  // language level) and choose deterministic byte tie-break explicitly.
  await db.$executeRawUnsafe(`CREATE COLLATION owner_case (provider=icu,locale='und-u-ks-level2',deterministic=${!!c.deterministic})`);
  const paidBase='"id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"requestId" text NOT NULL,"status" text NOT NULL';
  const cancelBase='"id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"transactionId" text NOT NULL,"status" text NOT NULL DEFAULT \'PENDING_NETLINK\',"reason" text NOT NULL,"requestedById" text,"requestedByName" text,"netlinkReference" text,"netlinkResponse" text,"resolvedAt" timestamptz,"createdAt" timestamptz NOT NULL DEFAULT NOW(),"updatedAt" timestamptz NOT NULL DEFAULT NOW()';
  await db.$executeRawUnsafe(`CREATE TABLE "NetlinkTransaction" (${paidBase})`);
  await db.$executeRawUnsafe(`CREATE TABLE "NetlinkCancellationRequest" (${cancelBase})`);
  await db.$executeRawUnsafe('CREATE TABLE unrelated(value text)');
  if(c.field)await db.$executeRawUnsafe(`ALTER TABLE "${targetName}" ALTER COLUMN "${c.field}" TYPE text COLLATE owner_case`);
  await db.$executeRawUnsafe('CREATE UNIQUE INDEX "NetlinkTransaction_store_request_uq" ON "NetlinkTransaction"("storeId","requestId")');
  await db.$executeRawUnsafe('CREATE UNIQUE INDEX "NetlinkCancellationRequest_transaction_uq" ON "NetlinkCancellationRequest"("transactionId")');
  await db.$executeRawUnsafe('CREATE INDEX "NetlinkCancellationRequest_company_created_idx" ON "NetlinkCancellationRequest"("companyId","createdAt" DESC)');
  await db.$executeRawUnsafe("INSERT INTO \"NetlinkTransaction\" VALUES ('seed','Company','Store','Request','READY_FOR_PAYMENT')");
  await db.$executeRawUnsafe("INSERT INTO \"NetlinkCancellationRequest\" (id,\"companyId\",\"storeId\",\"transactionId\",reason) VALUES ('cancel','Company','Store','Transaction','synthetic')");
  await db.$executeRawUnsafe("INSERT INTO unrelated VALUES('Value')");
  let observed;
  if(c.table==='unrelated'){
   const rows=await db.$queryRawUnsafe('SELECT value FROM unrelated WHERE value=\'value\'');assert.deepEqual(rows,[{value:'Value'}]);
   observed=0; // For the owner, equality remains exact, verified below.
   const ownerRows=await db.$queryRawUnsafe('SELECT id FROM "NetlinkTransaction" WHERE "companyId"=\'company\'');assert.deepEqual(ownerRows,[]);
  }else if(c.table==='paid'&&c.field==='requestId'){
   // Exact repository conflict target. A second case-distinct request with
   // a different primary ID silently fails to reserve (affected=0).
   const rollback=new Error('rollback synthetic');
   await assert.rejects(db.$transaction(async tx=>{
    const n=await tx.$executeRawUnsafe("INSERT INTO \"NetlinkTransaction\" VALUES ('second','Company','Store','request','READY_FOR_PAYMENT') ON CONFLICT (\"storeId\",\"requestId\") DO NOTHING");
    observed=Number(n)===0?1:0;throw rollback;
   }),e=>e===rollback);
  }else if(c.table==='paid'&&c.field==='status'){
   // Claim SELECT/UPDATE uses equality to the exact status token; prove the
   // database can accept a case-distinct status predicate regardless of JS.
   observed=(await db.$queryRawUnsafe('SELECT id FROM "NetlinkTransaction" WHERE status=\'ready_for_payment\'')).length;
  }else{
   const field=c.field||'companyId';const alternative=({storeId:'store',transactionId:'transaction',companyId:'company'})[field];
   observed=(await db.$queryRawUnsafe(`SELECT id FROM "${targetName}" WHERE "${field}"='${alternative}'`)).length;
  }
  assert.equal(observed,c.bad?1:0,'native equality defect occurs only with nondeterministic owner collation');
  const before=await snapshot(),result=startup(),after=await snapshot();
  console.log(JSON.stringify({scenario:c.name,nativeHazard:observed===1,status:result.status,storageReady:/storage ready/.test(result.stdout),changed:JSON.stringify(before)!==JSON.stringify(after),providerSeq:after.relations.some(x=>x.relname==='NetlinkPaidProviderRequestSeq')}));
  if(c.bad){
   assert.notEqual(result.status,0);assert.doesNotMatch(result.stdout,/storage ready/);assert.match(result.stderr,/Netlink owner relation has a nondeterministic collation/);
   assert.deepEqual(before,after,'must HOLD before DDL and leave catalog/owner data unchanged');
  }else{
   assert.equal(result.status,0,result.stderr);assert.deepEqual(after.paid.map(x=>({id:x.row.id,status:x.row.status,requestId:x.row.requestId})),before.paid.map(x=>({id:x.row.id,status:x.row.status,requestId:x.row.requestId})));assert.deepEqual(after.cancel,before.cancel);
   assert.equal(startup().status,0);assert.deepEqual(await snapshot(),after);
  }
 }finally{await db.$disconnect();try{await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)}finally{await admin.$disconnect()}}
});
