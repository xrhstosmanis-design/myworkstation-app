import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {randomUUID} from 'node:crypto';
import {katPreparationReady} from '../src/services/store-lifecycle-demo-seed.js';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('a store whose drinks are set up gets no write at all from the KAT seed',async()=>{
 const run=ready=>{let writes=0;const store={id:'kat',companyId:'c',name:'ΚΑΤ'};
  const db={$queryRaw:async sql=>sql.join('?').includes('FROM "Store"')?[store]:[{id:'x'}],$executeRaw:async()=>{writes++;return 0},$executeRawUnsafe:async sql=>{if(!/^(CREATE|ALTER)/.test(sql))writes++;return 0},$queryRawUnsafe:async()=>[]};
  const code=read('src/kat-preparation-bootstrap.js').replace(/^import .*;\n/gm,'').replace('export async function ensureKatPreparationSeed','async function ensureKatPreparationSeed');
  const seed=new Function('prisma','crypto','ensureKatPreparationDefaults','executeHotTableBootstrap','lifecycleDemoSeedDisabled','katPreparationReady',code+'\nreturn ensureKatPreparationSeed;')(db,{randomUUID,createHash:()=>({update:()=>({digest:()=>Buffer.alloc(32)})})},async()=>{writes++;return {ok:true}},async()=>0,async()=>false,async()=>ready);
  return seed().then(result=>({result,writes}))};
 const done=await run(true);assert.equal(done.writes,0);assert.equal(done.result.skipped,true);
 const first=await run(false);assert.ok(first.writes>50,'the first setup still runs');assert.equal(first.result.skipped,undefined);
});

test('startup creates KAT defaults once and never switches store or licence choices back',()=>{
 assert.match(read('src/index.js'),/const katPreparation=await ensureKatPreparationSeed\(\)[\s\S]*if\(!katPreparation\.skipped\)await ensureKatPreparationCleanup\(\)/);
 const online=read('src/kat-online-ordering-bootstrap.js');
 assert.match(online,/'KAT pilot online ordering'[^`]*ON CONFLICT \("companyId","moduleKey"\) DO NOTHING/);
 assert.match(online,/INSERT INTO "OnlineOrderingConfig"[^\n]*ON CONFLICT \("storeId"\) DO NOTHING/);
 assert.match(online,/INSERT INTO "PreparationProductSettings"[^`]*ON CONFLICT \("companyId","productId"\) DO NOTHING/);
 assert.match(read('src/kat-ai-reader-test-entitlement.js'),/update: \{\},/);
 const platform=read('src/platform-bootstrap.js');assert.match(platform,/if\(!company\.subscriptionStartsAt\)await prisma\.company\.update/);assert.match(platform,/update:\{\},\s*create:\{companyId:company\.id,moduleKey/);
 const seed=read('prisma/seed.js');assert.ok(seed.indexOf('if(installed) return')<seed.indexOf('prisma.employee.create('));assert.doesNotMatch(seed,/prisma\.user\.update\(/);
 assert.doesNotMatch(read('scripts/enforce-kiosk-modifier-only-milk-ice.js'),/UPDATE|DELETE|prisma/i);
});

test('drinks count as set up only when every template drink has its recipe',{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema=`kat_ready_${randomUUID().replaceAll('-','')}`,url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()});
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  const run=sql=>db.$executeRawUnsafe(sql),ready=()=>katPreparationReady(db,'c');
  await run('CREATE TABLE "Product"(id text,"companyId" text,sku text)');assert.equal(await ready(),false,'no settings table yet');
  await run('CREATE TABLE "PreparationProductSettings"("companyId" text,"productId" text)');assert.equal(await ready(),false,'old table without version');
  await run('ALTER TABLE "PreparationProductSettings" ADD COLUMN "recipeProfileVersion" int');assert.equal(await ready(),false,'no drinks');
  await run(`INSERT INTO "Product" VALUES('a','c','MWS-KAT-BEV-A'),('b','c','MWS-KAT-BEV-B'),('z','c','OTHER'),('x','other','MWS-KAT-BEV-A')`);
  await run(`INSERT INTO "PreparationProductSettings" VALUES('c','a',7)`);assert.equal(await ready(),false,'setup stopped half way');
  await run(`INSERT INTO "PreparationProductSettings" VALUES('c','b',1000000)`);assert.equal(await ready(),true);assert.equal(await katPreparationReady(db,'other'),false);
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
