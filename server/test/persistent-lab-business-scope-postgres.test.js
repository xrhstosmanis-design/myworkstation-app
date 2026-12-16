import test from "node:test";
import assert from "node:assert/strict";
import {TARGET,inspectLab,applyPlatformSchemaOnly} from "../src/persistent-lab-guard.js";
const url=new URL(process.env.DATABASE_URL||"postgresql://missing@invalid/invalid");
// Deliberately strict: this suite is run only in a freshly started disposable local PG cluster
// specifically assigned to the synthetic test. Do not connect on ordinary CI env by accident.
const isolated=process.env.NODE_ENV==="test" && process.env.MWS_SCOPE_SYNTHETIC==="1" &&
  url.hostname==="127.0.0.1" && url.username===TARGET.databaseUser && url.pathname==="/postgres";
test("persistent business scope binds existing sale/order IDs to same-company stores and refuses restored orphans", {skip:!isolated},async t=>{
  const {PrismaClient,Prisma}=await import("@prisma/client");
  const admin=new PrismaClient({datasources:{db:{url:url.toString()}}});
  const [identity]=await admin.$queryRawUnsafe("SELECT current_database() AS database,inet_server_addr()::text AS address,current_user::text AS role");
  assert.deepEqual(identity,{database:"postgres",address:"127.0.0.1/32",role:TARGET.databaseUser});
  await admin.$executeRawUnsafe('CREATE DATABASE "'+TARGET.databaseName+'"');
  await admin.$disconnect();
  url.pathname="/"+TARGET.databaseName;url.searchParams.set("connection_limit","1");
  const db=new PrismaClient({datasources:{db:{url:url.toString()}}});
  const q=sql=>db.$executeRawUnsafe(sql);
  const scope=()=>inspectLab(db,{action:"inspect",revision:"a".repeat(40),expectedScope:null});
  const config=digest=>({action:"platform-schema-only",revision:"a".repeat(40),expectedScope:digest});
  try {
    await q('CREATE TABLE public."Company" ("id" text primary key)');
    await q('CREATE TABLE public."Store" ("id" text primary key,"companyId" text not null)');
    await q('CREATE TABLE public."User" ("id" text primary key,"companyId" text not null,"role" text,"mustChangePassword" boolean,"sessionVersion" integer)');
    await q('CREATE TABLE public."Employee" ("id" text primary key,"storeId" text not null,"userId" text,"active" boolean not null)');
    await q('CREATE TABLE public."Product" ("id" text primary key,"companyId" text not null)');
    for(const table of ["Sale","PurchaseOrder"])await q('CREATE TABLE public."'+table+'" ("id" text primary key,"companyId" text not null,"storeId" text not null)');
    await q(`INSERT INTO public."Company" VALUES ('co-a'),('co-b')`);
    await q(`INSERT INTO public."Store" VALUES ('store-a1','co-a'),('store-a2','co-a'),('store-b','co-b')`);
    await q(`INSERT INTO public."User" VALUES ('owner-a','co-a','OWNER',false,2),('super','co-b','SUPER_ADMIN',false,1)`);
    await q(`INSERT INTO public."Employee" VALUES ('employee-a','store-a1','owner-a',true),('employee-unlinked','store-a2',NULL,true)`);
    await q(`INSERT INTO public."Product" VALUES ('product-a','co-a')`);
    await q(`INSERT INTO public."Sale" VALUES ('sale-a','co-a','store-a1')`);
    await q(`INSERT INTO public."PurchaseOrder" VALUES ('po-a','co-a','store-a1')`);
    console.log("native Prisma "+Prisma.prismaVersion.client+"; all fixtures synthetic");
    const baseline=await scope();
    await t.test("stable unchanged existing scope and zero-DDL action",async()=>{
      assert.equal((await scope()).scopeSha256,baseline.scopeSha256);
      const accepted=await applyPlatformSchemaOnly(db,config(baseline.scopeSha256),async()=>({ddlSkipped:true}));
      assert.equal(accepted.scopePreserved,true);
    });
    for(const [table,id] of [["Sale","sale-a"],["PurchaseOrder","po-a"]]){
      for(const [label,company,store,orphan] of [
        ["same company other store","co-a","store-a2",false],
        ["other valid tenant","co-b","store-b",false],
        ["crossed company / store","co-b","store-a1",true],
        ["missing store","co-a","missing",true],
        ["missing company","missing","store-a1",true]
      ]){
        await t.test(table+" "+label+" cannot reuse the old approval",async()=>{
          await q(`UPDATE public."${table}" SET "companyId"='${company}',"storeId"='${store}' WHERE "id"='${id}'`);
          try{
            if(orphan) await assert.rejects(scope(),/LAB_ORPHAN_BUSINESS_SCOPE/);
            else assert.notEqual((await scope()).scopeSha256,baseline.scopeSha256);
            await assert.rejects(applyPlatformSchemaOnly(db,config(baseline.scopeSha256),async()=>assert.fail("old approval admitted DDL")),/LAB_SCOPE_CHANGED|LAB_ORPHAN_BUSINESS_SCOPE/);
          }finally{await q(`UPDATE public."${table}" SET "companyId"='co-a',"storeId"='store-a1' WHERE "id"='${id}'`);}
        });
      }
      await t.test(table+" same-transaction rebind rolls back rather than certifies preserved scope",async()=>{
        await assert.rejects(applyPlatformSchemaOnly(db,config(baseline.scopeSha256),async tx=>{
          await tx.$executeRawUnsafe(`UPDATE public."${table}" SET "storeId"='store-a2' WHERE "id"='${id}'`);
          return {ddlSkipped:false};
        }),/LAB_SCOPE_CHANGED_AFTER_SCHEMA/);
        const [row]=await db.$queryRawUnsafe(`SELECT "storeId" FROM public."${table}" WHERE "id"='${id}'`);
        assert.equal(row.storeId,"store-a1");
      });
      // Baseline deliberately admits the mutation; restore fixture before independent next case.
      await q(`UPDATE public."${table}" SET "storeId"='store-a1' WHERE "id"='${id}'`);
    }
    for (const [label, update, inverse, orphan] of [
      ["store transfer","\"storeId\"='store-a2'","\"storeId\"='store-a1'",false],
      ["deactivation","\"active\"=false","\"active\"=true",false],
      ["unlink account","\"userId\"=NULL","\"userId\"='owner-a'",false],
      ["cross-company user","\"userId\"='super'","\"userId\"='owner-a'",true],
      ["missing user","\"userId\"='unknown'","\"userId\"='owner-a'",true],
      ["missing store","\"storeId\"='unknown'","\"storeId\"='store-a1'",true]
    ]) {
      await t.test("Employee "+label+" invalidates old scope approval",async()=>{
        await q(`UPDATE public."Employee" SET ${update} WHERE id='employee-a'`);
        try {
          if(orphan) await assert.rejects(scope(),/LAB_ORPHAN_EMPLOYEE_SCOPE/);
          else assert.notEqual((await scope()).scopeSha256,baseline.scopeSha256);
          await assert.rejects(applyPlatformSchemaOnly(db,config(baseline.scopeSha256),async()=>assert.fail("old approval admitted DDL")),/LAB_SCOPE_CHANGED|LAB_ORPHAN_EMPLOYEE_SCOPE/);
        } finally { await q(`UPDATE public."Employee" SET ${inverse} WHERE id='employee-a'`); }
      });
    }
    await t.test("Duplicate membership rejects ambiguous restore identity",async()=>{
      await q(`UPDATE public."Employee" SET "userId"='owner-a' WHERE id='employee-unlinked'`);
      try { await assert.rejects(scope(),/LAB_DUPLICATE_EMPLOYEE_USER/); }
      finally { await q(`UPDATE public."Employee" SET "userId"=NULL WHERE id='employee-unlinked'`); }
    });
    await t.test("Same-transaction membership change rolls back",async()=>{
      await assert.rejects(applyPlatformSchemaOnly(db,config(baseline.scopeSha256),async tx=>{
        await tx.$executeRawUnsafe(`UPDATE public."Employee" SET "storeId"='store-a2' WHERE id='employee-a'`);
        return {ddlSkipped:false};
      }),/LAB_SCOPE_CHANGED_AFTER_SCHEMA/);
      const [row]=await db.$queryRawUnsafe(`SELECT "storeId" FROM public."Employee" WHERE id='employee-a'`);
      assert.equal(row.storeId,"store-a1");
    });
    await q(`UPDATE public."Employee" SET "storeId"='store-a1' WHERE id='employee-a'`);
    // Every malformed shape has the identical row projection as the approved
    // ordinary table; the previous fingerprint accepted these states.
    for(const [label,setup,cleanup] of [
      ["view",['ALTER TABLE public."Sale" RENAME TO "Sale_original"','CREATE VIEW public."Sale" AS SELECT * FROM public."Sale_original"'],['DROP VIEW public."Sale"','ALTER TABLE public."Sale_original" RENAME TO "Sale"']],
      ["materialized view",['ALTER TABLE public."Sale" RENAME TO "Sale_original"','CREATE MATERIALIZED VIEW public."Sale" AS SELECT * FROM public."Sale_original"'],['DROP MATERIALIZED VIEW public."Sale"','ALTER TABLE public."Sale_original" RENAME TO "Sale"']],
      ["unlogged",['ALTER TABLE public."Sale" SET UNLOGGED'],['ALTER TABLE public."Sale" SET LOGGED']],
      ["inherited child",['CREATE TABLE public."Sale_shadow" () INHERITS (public."Sale")'],['DROP TABLE public."Sale_shadow"']],
      ["partitioned root",['ALTER TABLE public."Sale" RENAME TO "Sale_original"','CREATE TABLE public."Sale" ("id" text primary key,"companyId" text not null,"storeId" text not null) PARTITION BY HASH ("id")','CREATE TABLE public."Sale_child" PARTITION OF public."Sale" FOR VALUES WITH (MODULUS 1, REMAINDER 0)','INSERT INTO public."Sale" SELECT * FROM public."Sale_original"'],['DROP TABLE public."Sale" CASCADE','ALTER TABLE public."Sale_original" RENAME TO "Sale"']],
      ["RLS enabled",['ALTER TABLE public."Sale" ENABLE ROW LEVEL SECURITY'],['ALTER TABLE public."Sale" DISABLE ROW LEVEL SECURITY']],
      ["missing primary key",['ALTER TABLE public."Sale" DROP CONSTRAINT "Sale_pkey"'],['ALTER TABLE public."Sale" ADD PRIMARY KEY ("id")']]
    ]){
      await t.test("restored "+label+" is refused before approved-scope admission",async()=>{
        for(const sql of setup)await q(sql);
        try{
          await assert.rejects(scope(),/LAB_SCOPE_RELATION_INCOMPATIBLE/);
          await assert.rejects(applyPlatformSchemaOnly(db,config(baseline.scopeSha256),async()=>assert.fail("shape admitted DDL")),/LAB_SCOPE_RELATION_INCOMPATIBLE/);
        }finally{for(const sql of cleanup)await q(sql);}
      });
    }
    await t.test("same-transaction unsafe RLS change rolls back",async()=>{
      await assert.rejects(applyPlatformSchemaOnly(db,config(baseline.scopeSha256),async tx=>{
        await tx.$executeRawUnsafe('ALTER TABLE public."Store" ENABLE ROW LEVEL SECURITY');
        return {ddlSkipped:false};
      }),/LAB_SCOPE_RELATION_INCOMPATIBLE/);
      const [row]=await db.$queryRawUnsafe("SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.\"Store\"'::regclass");
      assert.equal(row.relrowsecurity,false);
    });
    await q('ALTER TABLE public."Store" DISABLE ROW LEVEL SECURITY');
    await t.test("unchanged scope after rollback; receipt contains no row identities",async()=>{
      const after=await scope();assert.equal(after.scopeSha256,baseline.scopeSha256);
      assert.doesNotMatch(JSON.stringify(after),/co-a|store-a1|sale-a|po-a|employee-a|owner-a/);
    });
  }finally{await db.$disconnect();}
});
