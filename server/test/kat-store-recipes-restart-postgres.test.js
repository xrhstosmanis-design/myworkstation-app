import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {randomUUID} from 'node:crypto';
import {cleanDatabase,patchCleanup} from '../scripts/enforce-kiosk-modifier-only-milk-ice.js';
import {MARKER,restoreKat} from '../scripts/restore-kat-recipes-stock-20261228.js';
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('start restores before the application and the seeding cleanup skips store recipes',()=>{
 const start=JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8')).scripts.start;
 assert.ok(start.indexOf('restore-kat-recipes-stock-20261228.js')>0&&start.indexOf('restore-kat-recipes-stock-20261228.js')<start.indexOf('npm run start -w server'));
 assert.match(patchCleanup(readFileSync(new URL('../src/kat-preparation-cleanup.js',import.meta.url),'utf8')),/FINAL_KIOSK_MILK_ICE_CLEANUP[\s\S]*own\."recipeProfileVersion">=1000000/);
});

test('a restart keeps the recipes a store defined; lost recipes and stock come back once',{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema=`kat_recipes_${randomUUID().replaceAll('-','')}`,url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
 const db=new PrismaClient({datasourceUrl:url.toString()}),run=sql=>db.$executeRawUnsafe(sql);
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  for(const sql of [
   'CREATE TABLE "Company"(id text)','CREATE TABLE "Store"(id text,"companyId" text)','CREATE TABLE "Product"(id text,"companyId" text,sku text,active boolean)',
   'CREATE TABLE "StoreProduct"("storeId" text,"productId" text,"currentStock" numeric(14,4),"updatedAt" timestamp)',
   'CREATE TABLE "PreparationProductSettings"("companyId" text,"productId" text,"recipeProfileVersion" int,"updatedAt" timestamptz)',
   'CREATE TABLE "PreparationRecipeLine"(id text primary key,"companyId" text,"productId" text,"ingredientProductId" text,quantity numeric(14,4),unit text,automatic boolean)',
   'CREATE TABLE "PreparationModifierConsumption"(id text,"companyId" text,"modifierId" text)','CREATE TABLE "ManagementModifier"(id text,"companyId" text,"groupId" text)','CREATE TABLE "ManagementModifierGroup"(id text,"companyId" text,description text)',
   'CREATE TABLE "StoreOperatorAudit"(id text primary key,"companyId" text,"storeId" text,"operatorId" text,"actorId" text,"eventType" text,details jsonb,"createdAt" timestamptz default now())',
   'CREATE TABLE "StockMovement"(id text primary key,"storeId" text,"productId" text,"movementType" text,quantity numeric(14,4),"unitCost" numeric,"sourceType" text,"sourceId" text,note text,"createdAt" timestamp default now())',
   `INSERT INTO "Company" VALUES('c')`,`INSERT INTO "Store" VALUES('kat-store','c')`,
   `INSERT INTO "Product" VALUES('cap','c','MWS-KAT-BEV-CAP',true),('esp','c','MWS-KAT-BEV-ESP',true),('own','c','MWS-KAT-BEV-OWN',true),('beans','c','MWS-PREP-COFFEE-BEANS',true),('milkG','c','MWS-PREP-MILK',true),('lattiz','c','K1',true),('cup','c','K2',true)`,
   `INSERT INTO "PreparationProductSettings" VALUES('c','cap',7,now()),('c','esp',7,now()),('c','own',1000000,now())`,
   `INSERT INTO "PreparationRecipeLine" VALUES('t1','c','cap','beans',9,'GR',true),('t2','c','cap','milkG',50,'ML',true),('t3','c','esp','beans',9,'GR',true),('o1','c','own','milkG',33,'ML',true),('k','c','beans','lattiz',1000,'GR',false)`,
   `INSERT INTO "StoreProduct" VALUES('kat-store','lattiz',25),('kat-store','cup',-1)`,
   `INSERT INTO "StoreOperatorAudit"(id,"companyId","storeId","eventType",details,"createdAt") VALUES
     ('a1','c','kat-store','PREPARATION_SETUP_UPDATED','{"recipes":[{"productId":"cap","name":"CAP","after":[{"ingredientProductId":"beans","quantity":1,"unit":"GR"}]},{"productId":"own","name":"OWN","after":[{"ingredientProductId":"cup","quantity":1,"unit":"PCS"}]}]}','2026-12-27 08:53Z'),
     ('a2','c','kat-store','PREPARATION_SETUP_UPDATED','{"recipes":[{"productId":"cap","name":"CAP","after":[{"ingredientProductId":"beans","quantity":9,"unit":"GR"},{"ingredientProductId":"lattiz","quantity":50,"unit":"ML"}]}]}','2026-12-27 08:54Z')`,
   `INSERT INTO "StockMovement"(id,"storeId","productId","movementType",quantity,"sourceType","sourceId",note,"createdAt")
     SELECT 'w'||n,'kat-store',CASE WHEN n<=19 THEN 'lattiz' ELSE 'cup' END,'RECIPE_CONSUMPTION',CASE WHEN n<=19 THEN -10 ELSE -7.5 END,'ONLINE_ORDER_RECIPE','order'||n,'ONLINE · KAT · Αυτόματη αποκατάσταση κατανάλωσης συνταγής','2026-12-27 12:27:03' FROM generate_series(1,20) n`,
   `INSERT INTO "StockMovement"(id,"storeId","productId","movementType",quantity,"sourceType","sourceId",note,"createdAt") VALUES('older','kat-store','lattiz','RECIPE_CONSUMPTION',-18,'ONLINE_ORDER_RECIPE','x','Αυτόματη αποκατάσταση κατανάλωσης συνταγής','2026-10-20 17:12')`
  ])await run(sql);
  const recipe=async id=>(await db.$queryRaw`SELECT "ingredientProductId"||' '||trim_scale(quantity)||unit AS l FROM "PreparationRecipeLine" WHERE "productId"=${id} AND automatic ORDER BY 1`).map(x=>x.l);
  const version=async id=>(await db.$queryRaw`SELECT "recipeProfileVersion" AS v FROM "PreparationProductSettings" WHERE "productId"=${id}`)[0].v;
  const stock=async id=>Number((await db.$queryRaw`SELECT "currentStock" AS s FROM "StoreProduct" WHERE "productId"=${id}`)[0].s);

  await cleanDatabase(db);
  assert.deepEqual([await version('cap'),await version('own')],[0,1000000]);assert.deepEqual(await recipe('own'),['milkG 33ML'],'the store recipe is not trimmed');assert.deepEqual(await recipe('cap'),['beans 9GR'],'the template still has no base milk');

  await run(`UPDATE "Product" SET active=false WHERE id='lattiz'`);
  await assert.rejects(db.$transaction(restoreKat),/not active/);assert.equal(await stock('lattiz'),25,'all or nothing');assert.equal(await version('cap'),0);
  await run(`UPDATE "Product" SET active=true WHERE id='lattiz'`);
  assert.deepEqual(await db.$transaction(restoreKat),{done:false,recipes:1,products:2});
  assert.deepEqual(await recipe('cap'),['beans 9GR','lattiz 50ML'],'the newest definition');assert.deepEqual(await recipe('own'),['milkG 33ML'],'a recipe the store holds now is not replaced');assert.deepEqual(await recipe('esp'),['beans 9GR']);
  assert.deepEqual([await stock('lattiz'),await stock('cup')],[215,6.5],'only the movements of 27/12');
  assert.equal((await db.$transaction(restoreKat)).done,true);assert.equal(await stock('lattiz'),215);
  await cleanDatabase(db);assert.deepEqual([await version('cap'),await version('esp')],[1000000,0]);assert.deepEqual(await recipe('cap'),['beans 9GR','lattiz 50ML'],'the next restart keeps it');

  await run(`DELETE FROM "StoreOperatorAudit" WHERE id='${MARKER}'`);
  await run(`INSERT INTO "StockMovement"(id,"storeId","productId","movementType",quantity,"createdAt") VALUES('count','kat-store','lattiz','STOCKTAKE_ADJUSTMENT',5,'2026-12-28 10:00')`);
  assert.equal((await db.$transaction(restoreKat)).products,1,'a counted product keeps its count');assert.equal(await stock('lattiz'),215);
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
