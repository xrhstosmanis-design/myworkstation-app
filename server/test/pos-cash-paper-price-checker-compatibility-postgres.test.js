import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {projectPosCashPaperPriceCheckerCatalogue,reviewedPosCashPaperLazyColumns,reviewedPosCashPaperPurchaseOrderLineColumns} from '../src/services/pos-cash-paper-price-checker-compatibility.js';
import {selectedStoreLifecycleManifest} from '../src/services/store-lifecycle-manifest.js';
import {createLifecycleCatalogueReadiness,createLifecycleExecutionCore,transitionPosCashPaperCatalogue} from '../src/services/store-lifecycle-executor.js';
import {createPosCashPaperCompatibilityFixture,installPriceCheckerFixtureTables,isolatedPosCashPaperDatabase,posCashPaperProfile,priceCheckerNames,verifyCurrentCashPaperStartup} from './helpers/pos-cash-paper-compatibility-fixture.js';

import {lazyColumnStatements,lazyRuntimeTables,lazyRuntimeTableStatements} from './helpers/lazy-runtime-tables.js';
import {ensureEfoodLabReceiverSchema} from '../src/integrations/efood/lab-receiver-postgres.js';

const wasm=process.env.POS_CASH_PAPER_COMPATIBILITY_PGLITE_MODULE;
const denied={code:'POS_CASH_PAPER_PRICE_CHECKER_CATALOGUE_CHANGED'};
const plan=()=>{const manifest=selectedStoreLifecycleManifest({MWS_STORE_LIFECYCLE_PROFILE:posCashPaperProfile});return{...manifest,planHash:createHash('sha256').update(JSON.stringify(manifest)).digest('hex'),nodes:new Map(manifest.tables.map(node=>[node.name,node])),ordered:manifest.tables,preservedOperationalTables:manifest.preservedOperationalTables||[]}};

test('reports-only readiness accepts the exact purchase line measure fields',()=>{
 const target=plan();
 const expected=target.knownColumns.PurchaseOrderLine;
 const base=expected.map(([name,type,notNull])=>({name,type,notNull}));
 const printed={name:'printedMeasureUnit',type:'text',notNull:false,identity:'',generated:'',defaultExpression:null};
 const stock={...printed,name:'stockMeasureUnit'};
 const review=(columns,profile=target)=>reviewedPosCashPaperPurchaseOrderLineColumns(profile,expected,columns);
 const actual=[...base,printed,stock];
 assert.deepEqual(review(actual),[...expected,['printedMeasureUnit','text',false],['stockMeasureUnit','text',false]]);
 assert.equal(review([...base,printed]),expected);
 assert.equal(review([...base,stock,printed]),expected);
 for(const drift of [{type:'integer'},{notNull:true},{identity:'a'},{generated:'s'},{defaultExpression:"'KG'::text"}]){
  assert.equal(review([...base,printed,{...stock,...drift}]),expected);
 }
 for(const drift of [{id:'other'},{planHash:'other'},{executionDisabled:false}]){
  assert.equal(review(actual,{...target,...drift}),expected);
 }
});

test('real lazy creator DDL and SQL metadata validate empty, independent subsets and all7; emulator option is isolated to the test adapter',{skip:!wasm,timeout:60000},async t=>{
 const {PGlite}=await import(wasm),pg=new PGlite();t.after(()=>pg.close());
 // PGlite records its internal pg_attver in attoptions even for ordinary DDL.
 // Native PostgreSQL has NULL here. This explicit test-only normalization is
 // never installed in the service or used by the mandatory native test below.
 const wrap=client=>({
  $executeRawUnsafe:async(sql,...args)=>(await client.query(sql,args)).affectedRows,
  $queryRawUnsafe:async(sql,...args)=>(await client.query(sql,args)).rows.map(row=>
   row.defaultStatistics!==undefined&&row.options?.length===1&&/^pg_attver=\d+$/.test(row.options[0])?{...row,options:null}:row),
  $transaction:work=>client.transaction(tx=>work(wrap(tx)))
 });
 const db=wrap(pg);await db.$executeRawUnsafe('CREATE TABLE "Store"(id text PRIMARY KEY)');
 for(const present of [[],['PriceCheckerCatalogPrice'],['PriceCheckerCatalogPrice','PriceCheckerFridgeTransfer'],'all']){
  await installPriceCheckerFixtureTables(db,present);
  const p=plan(),result=await projectPosCashPaperPriceCheckerCatalogue(db,p,'public');
  assert.equal(result.knownTables.length,306+(present==='all'?7:present.length));
  assert.equal(result.planHash,p.planHash);assert.equal(result.nodes,p.nodes);assert.equal(p.knownTables.length,306);
 }
 await db.$executeRawUnsafe(`INSERT INTO "PriceCheckerFridge"("id","companyId","storeId","title","items") VALUES ('00000000-0000-4000-8000-000000000001','company','store','Preserved sentinel','[]')`);
 const before=await db.$queryRawUnsafe('SELECT row_to_json(f)::text AS row FROM "PriceCheckerFridge" f');
 const scenarios=[
  'ALTER TABLE "PriceCheckerBackgroundPrice" ALTER COLUMN "dueAt" SET DEFAULT NOW()+INTERVAL \'1 hour\'',
  'ALTER TABLE "PriceCheckerBackgroundPrice" ALTER COLUMN "dueAt" DROP NOT NULL',
  'ALTER TABLE "PriceCheckerBackgroundPrice" ALTER COLUMN "quotedName" TYPE varchar(50)',
  'ALTER TABLE "PriceCheckerBackgroundPrice" ADD COLUMN unexpected text',
  'ALTER TABLE "PriceCheckerBackgroundPrice" ALTER COLUMN "quotedName" SET STATISTICS 0',
  'ALTER TABLE "PriceCheckerBackgroundPrice" ALTER COLUMN "quotedName" SET (n_distinct=1)',
  'ALTER TABLE "PriceCheckerBackgroundPrice" ALTER COLUMN "quotedName" SET STORAGE plain',
  'ALTER TABLE "PriceCheckerBackgroundPrice" ENABLE ROW LEVEL SECURITY',
  'ALTER TABLE "PriceCheckerBackgroundPrice" SET (fillfactor=75)',
  'CREATE INDEX extra_price_checker_index ON "PriceCheckerFridge"("storeId")',
  'DROP INDEX "PriceCheckerCatalogPrice_changes"',
  'ALTER TABLE "PriceCheckerFridgeTransfer" DROP CONSTRAINT "PriceCheckerFridgeTransfer_tokenHash_key"',
  'CREATE SCHEMA external_reference; CREATE TABLE external_reference.extra(id uuid REFERENCES public."PriceCheckerFridge"(id))',
  'CREATE FUNCTION checker_bad_trigger() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$; CREATE TRIGGER checker_bad BEFORE INSERT ON "PriceCheckerFridge" FOR EACH ROW EXECUTE FUNCTION checker_bad_trigger()'
 ];
 for(const sql of scenarios){
  const rollback=new Error('Rollback synthetic drift');
  await assert.rejects(db.$transaction(async tx=>{
   if(sql.includes('$$')){
    const [createFunction,createTrigger]=sql.split('; CREATE TRIGGER ');await tx.$executeRawUnsafe(createFunction);await tx.$executeRawUnsafe('CREATE TRIGGER '+createTrigger);
   }else for(const statement of sql.split(';').filter(Boolean))await tx.$executeRawUnsafe(statement);
   await assert.rejects(projectPosCashPaperPriceCheckerCatalogue(tx,plan(),'public'),denied,sql);throw rollback;
  }),error=>error===rollback);
  await projectPosCashPaperPriceCheckerCatalogue(db,plan(),'public');
 }
 assert.deepEqual(await db.$queryRawUnsafe('SELECT row_to_json(f)::text AS row FROM "PriceCheckerFridge" f'),before);
 const original={id:'NON_TARGET',tables:[{name:'Store',owner:{kind:'ROOT'},reset:'KEEP'}],knownTables:['Store'],knownColumns:{Store:[['id','text',true]]}};
 await assert.rejects(createLifecycleCatalogueReadiness(original)(db),/Unreviewed database relation: PriceChecker/);
 assert.throws(()=>createLifecycleExecutionCore(selectedStoreLifecycleManifest({MWS_STORE_LIFECYCLE_PROFILE:posCashPaperProfile}),{persistAndVerifyRecovery:()=>assert.fail('No recovery'),sourceRevision:'a'.repeat(40)}),{code:'STORE_LIFECYCLE_REPORTS_ONLY'});
});

test('native installed startup validates purchase order measure fields without writes',{skip:!isolatedPosCashPaperDatabase(),timeout:180000},async t=>{
 const f=await createPosCashPaperCompatibilityFixture(t,{presentTables:[]});
 const ready=createLifecycleCatalogueReadiness(f.manifest);
 await f.db.$executeRawUnsafe('ALTER TABLE "PurchaseOrderLine" ADD COLUMN "printedMeasureUnit" TEXT, ADD COLUMN "stockMeasureUnit" TEXT');
 const before=await f.snapshot();
 assert.equal((await ready(f.db)).guardsInstalled,true);
 await verifyCurrentCashPaperStartup(f);
 assert.deepEqual(await f.snapshot(),before);
 const rollback=new Error('Rollback synthetic default');
 await assert.rejects(f.db.$transaction(async tx=>{
  await tx.$executeRawUnsafe(`ALTER TABLE "PurchaseOrderLine" ALTER COLUMN "stockMeasureUnit" SET DEFAULT 'KG'`);
  await assert.rejects(ready(tx),/Reviewed column catalogue changed: PurchaseOrderLine/);
  throw rollback;
 },{timeout:60000}),cause=>cause===rollback);
 assert.deepEqual(await f.snapshot(),before);
});

test('native installed exact target validates real lazy tables without rewriting any enrolled hash, generation, guard or business sentinel',{skip:!isolatedPosCashPaperDatabase(),timeout:180000},async t=>{
 const f=await createPosCashPaperCompatibilityFixture(t,{presentTables:[]});
 const ready=createLifecycleCatalogueReadiness(f.manifest);
 assert.equal((await ready(f.db)).guardsInstalled,true);
 for(const present of [['PriceCheckerCatalogPrice'],['PriceCheckerFridgeTransfer'],'all']){
  await installPriceCheckerFixtureTables(f.db,present);
  const before=await f.snapshot();
  assert.equal((await ready(f.db)).guardsInstalled,true);
  await verifyCurrentCashPaperStartup(f);
  assert.deepEqual(await f.snapshot(),before,'Verification must not write rows or metadata');
 }
 await f.db.$executeRawUnsafe('ALTER TABLE "StoreTransaction" ADD COLUMN "returnablePackagingOffset" DECIMAL(12,2)');
 assert.equal((await ready(f.db)).guardsInstalled,true);
 await f.db.$executeRawUnsafe('UPDATE "StoreLifecycleFence" SET "generation"=17 WHERE "storeId"=\'target\'');
 const before=await f.snapshot();
 await verifyCurrentCashPaperStartup(f);
 assert.deepEqual(await f.snapshot(),before);
 assert.ok(before.fences.some(row=>row.row.includes('"generation":17')));
 const scenarios=[
  ['Invalid packaging offset default','ALTER TABLE "StoreTransaction" ALTER COLUMN "returnablePackagingOffset" SET DEFAULT 0',/Reviewed column catalogue changed: StoreTransaction/],
  ['Unreviewed transaction column','ALTER TABLE "StoreTransaction" ADD COLUMN unexpected text',/Reviewed column catalogue changed: StoreTransaction/],
  ['Unknown table','CREATE TABLE "UnreviewedPriceCheckerTable"(id text)',/Unreviewed database relation/],
  ['Missing original table','DROP TABLE "PriceCheckerDevice"',/Reviewed database relation missing/],
  ['Unknown column','ALTER TABLE "PriceCheckerCatalogPrice" ADD COLUMN unexpected text',denied],
  ['Custom statistics','ALTER TABLE "PriceCheckerShelfCheck" ALTER COLUMN "barcode" SET STATISTICS 0',denied],
  ['Custom index','CREATE INDEX checker_extra ON "PriceCheckerShelfCheck"("storeId")',denied],
  ['Incoming FK','CREATE SCHEMA extra_checker; CREATE TABLE extra_checker.child(id uuid REFERENCES public."PriceCheckerFridge"(id))',denied],
  ['Trigger','CREATE FUNCTION checker_extra_trigger() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$; CREATE TRIGGER checker_extra BEFORE INSERT ON "PriceCheckerFridge" FOR EACH ROW EXECUTE FUNCTION checker_extra_trigger()',denied]
 ];
 for(const [label,sql,error] of scenarios){
  const rollback=new Error('Rollback native drift');
  await assert.rejects(f.db.$transaction(async tx=>{
   if(sql.includes('$$')){
    const [createFunction,createTrigger]=sql.split('; CREATE TRIGGER ');await tx.$executeRawUnsafe(createFunction);await tx.$executeRawUnsafe('CREATE TRIGGER '+createTrigger);
   }else for(const statement of sql.split(';').filter(Boolean))await tx.$executeRawUnsafe(statement);
   await assert.rejects(ready(tx),error,label);throw rollback;
  },{timeout:60000}),cause=>cause===rollback);
  assert.deepEqual(await f.snapshot(),before,label+' rollback preserves complete fixture');
 }
});

test('native production-profile startup preserves the exact lazy turnover allocation relation',{skip:!isolatedPosCashPaperDatabase(),timeout:180000},async t=>{
 const f=await createPosCashPaperCompatibilityFixture(t,{presentTables:[]});
 const source=await import('node:fs/promises').then(fs=>fs.readFile(new URL('../src/routes/store-transactions.js',import.meta.url),'utf8'));
 const statements=[...source.matchAll(/`(CREATE (?:TABLE|INDEX) IF NOT EXISTS "SupplierTurnoverCreditAllocation[^"]*"[^`]+)`/g)];
 assert.equal(statements.length,2);
 for(const [,sql] of statements)await f.db.$executeRawUnsafe(sql);
 const ready=createLifecycleCatalogueReadiness(f.manifest);
 const before=await f.snapshot();
 assert.equal((await ready(f.db)).guardsInstalled,true);
 await verifyCurrentCashPaperStartup(f);
 assert.deepEqual(await f.snapshot(),before);
 const rollback=new Error('Rollback synthetic FK drift');
 await assert.rejects(f.db.$transaction(async tx=>{
  await tx.$executeRawUnsafe('ALTER TABLE "SupplierTurnoverCreditAllocation" DROP CONSTRAINT "SupplierTurnoverCreditAllocation_creditDocumentId_fkey"');
  await assert.rejects(ready(tx),denied);
  throw rollback;
 }),error=>error===rollback);
});

test('native production-profile startup accepts every table the application can create later',{skip:!isolatedPosCashPaperDatabase(),timeout:180000},async t=>{
 const f=await createPosCashPaperCompatibilityFixture(t,{presentTables:'all'});
 const ready=createLifecycleCatalogueReadiness(f.manifest);
 await ensureEfoodLabReceiverSchema(f.db);
 for(const sql of [...lazyRuntimeTableStatements(),...lazyColumnStatements()])await f.db.$executeRawUnsafe(sql);
 const present=await f.db.$queryRawUnsafe("SELECT tablename FROM pg_tables WHERE schemaname='public'");
 for(const name of Object.keys(lazyRuntimeTables))assert.ok(present.some(row=>row.tablename===name),name);
 const before=await f.snapshot();
 assert.equal((await ready(f.db)).guardsInstalled,true);
 await verifyCurrentCashPaperStartup(f);
 assert.deepEqual(await f.snapshot(),before);
 const rollback=new Error('Rollback synthetic drift');
 await assert.rejects(f.db.$transaction(async tx=>{
  await tx.$executeRawUnsafe('ALTER TABLE "PurchaseDocumentAdjustment" ADD COLUMN unexpected text');
  await assert.rejects(ready(tx),denied);throw rollback;
 },{timeout:60000}),error=>error===rollback);
});

test('late columns are accepted only with the exact definition the application issues',()=>{
 const target=plan(),expected=target.knownColumns.Supplier;
 const base=expected.map(([name,type,notNull])=>({name,type,notNull}));
 const iban={name:'iban',type:'text',notNull:false,identity:'',generated:'',defaultExpression:null};
 const review=(columns,name='Supplier',profile=target)=>reviewedPosCashPaperLazyColumns(profile,name,target.knownColumns[name],columns);
 assert.deepEqual(review([...base,iban]),[...expected,['iban','text',false]]);
 assert.equal(review(base),expected);
 for(const drift of [{type:'integer'},{notNull:true},{name:'other'},{defaultExpression:"''::text"},{generated:'s'}])assert.equal(review([...base,{...iban,...drift}]),expected);
 assert.equal(review([...base,iban,iban]),expected);
 assert.equal(review([...base,iban],'Supplier',{...target,planHash:'other'}),expected);
});
