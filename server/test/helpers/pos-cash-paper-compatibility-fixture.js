import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {selectedStoreLifecycleManifest} from '../../src/services/store-lifecycle-manifest.js';
import {transitionPosCashPaperCatalogue,reviewedVideoBody,reviewedTriggerBodyMatches} from '../../src/services/store-lifecycle-executor.js';
import {createWeeklyStockAlarmInstallation} from '../../src/services/weekly-stock-alarm-installation.js';
import {createAutomaticReportEventInstallation} from '../../src/services/automatic-report-event-installation.js';
import {ensureNetlinkPaidIssuanceSchema} from '../../src/integrations/netlink/paid-issuance-schema.js';
import {ensureEfoodLabOrderSchema} from '../../src/integrations/efood/lab-order-postgres.js';
import {ensureDispatchExchangeSchema} from '../../src/services/dispatch-exchange.js';
import {ensurePriceCheckerBackground} from '../../src/services/price-checker-background-schema.js';
import {ensurePriceCheckerShelf} from '../../src/services/price-checker-shelf.js';
import {scanPriceCheckerCatalog} from '../../src/services/price-checker-catalog-watch.js';
import {capturePriceCheckerDailyReports} from '../../src/services/price-checker-daily-report.js';
import {registerPriceCheckerFridges} from '../../src/services/price-checker-fridges.js';

export const posCashPaperProfile='MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V6__EXISTING_EFOOD_LAB_V1__WEEKLY_STOCK_ALARM_V1__POS_CASH_PAPERS_V1';
export const priceCheckerNames=['PriceCheckerBackgroundPrice','PriceCheckerCatalogCursor','PriceCheckerCatalogPrice','PriceCheckerDailyReport','PriceCheckerFridge','PriceCheckerFridgeTransfer','PriceCheckerShelfCheck'];
export const isolatedPosCashPaperDatabase=()=>{
 try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['postgres:','postgresql:'].includes(u.protocol)&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)&&!u.search&&!u.hash}catch{return false}
};

// Capture the schema statements issued by the REAL lazy creators, stopping at
// their first business read. No hand-maintained PriceChecker column DDL here.
export async function priceCheckerSchemaStatements(){
 const statements=[],stop=Symbol('STOP_BEFORE_BUSINESS_READ');
 const db={
  $executeRaw:async(strings,...args)=>{assert.equal(args.length,0);statements.push(strings.join(''));return 0},
  $queryRaw:async strings=>{const sql=strings.join('');if(sql.includes('to_regclass')&&sql.includes('PriceCheckerCatalogCursor'))return[{catalog:true}];throw stop}
 };
 const stopped=async operation=>{try{await operation()}catch(error){if(error!==stop)throw error}};
 await ensurePriceCheckerBackground(db);await ensurePriceCheckerShelf(db);
 await stopped(()=>scanPriceCheckerCatalog({db,enabled:async()=>false,readQuote:()=>assert.fail('No quotes authorized')}));
 await stopped(()=>capturePriceCheckerDailyReports({db,now:new Date('2026-12-07T10:00:00Z'),enabled:async()=>false}));
 let list;
 const router={get(path,handler){if(path==='/stores/:storeId/fridges')list=handler},post(){},patch(){},delete(){},put(){}};
 registerPriceCheckerFridges(router,db,()=>assert.fail('No quotes authorized'));
 assert.equal(typeof list,'function');
 await stopped(()=>list({priceCheckerStore:{id:'fixture-store',companyId:'fixture-company'}},{json(){assert.fail('No business response')}},error=>{throw error}));
 assert.deepEqual([...new Set(statements.flatMap(sql=>[...sql.matchAll(/CREATE TABLE IF NOT EXISTS "([^"]+)"/g)].map(match=>match[1])))].sort(),[...priceCheckerNames].sort());
 return statements;
}

export async function installPriceCheckerFixtureTables(db,presentTables='all'){
 const present=presentTables==='all'?priceCheckerNames:presentTables;
 assert.ok(Array.isArray(present)&&new Set(present).size===present.length&&present.every(name=>priceCheckerNames.includes(name)));
 for(const sql of await priceCheckerSchemaStatements()){
  const table=sql.match(/(?:CREATE TABLE IF NOT EXISTS|ALTER TABLE) "([^"]+)"/)?.[1]||sql.match(/\bON "([^"]+)"/)?.[1];
  assert.ok(table,'Source schema statement must identify its table');
  if(present.includes(table))await db.$executeRawUnsafe(sql);
 }
 return present;
}

export async function loadReviewedWeeklyFixture(){
 const url=new URL('../weekly-stock-alarm-installation-postgres.test.js',import.meta.url);
 let source=readFileSync(url,'utf8');
 assert(source.includes('async function v3Fixture(){'));
 source=source.replace("import test from 'node:test';",'const test=()=>{};')
  .replace(/from '(\.\.?\/[^']+)'/g,(_,path)=>`from '${new URL(path,url).href}'`)
  .replaceAll("import.meta.resolve('@prisma/client')",JSON.stringify(import.meta.resolve('@prisma/client')))
  // Preserve the nested loader's literal search string; only executable URL
  // bases belong to this module. Replacing the literal breaks its chat loader.
  .replace(/new URL\('([^']+)',import\.meta\.url\)/g,(_,path)=>`new URL(${JSON.stringify(path)},${JSON.stringify(url.href)})`);
 assert.equal((source.match(/import\.meta\.url/g)||[]).length,1,'Only the nested URL replacement literal may remain');
 assert.ok(source.includes(".replaceAll('import.meta.url',JSON.stringify(url.href))"),'Nested fixture URL rebasing must remain intact');
 source+='\nexport {v3Fixture,helpers};';
 return import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
}

function staticSchema(file){
 const source=readFileSync(new URL('../../src/'+file,import.meta.url),'utf8');
 return [...source.matchAll(/(?:\$executeRaw`|\$executeRawUnsafe\(`)((?:CREATE|ALTER)[\s\S]*?)`/g)]
  .map(match=>{assert(!match[1].includes('${'));return new Function('return `'+match[1]+'`;')()});
}

export async function createPosCashPaperCompatibilityFixture(t,{presentTables='all'}={}){
 assert.ok(isolatedPosCashPaperDatabase(),'An isolated native PostgreSQL test database is mandatory');
 const {h,f,actor}=await (await loadReviewedWeeklyFixture()).v3Fixture();
 let closed=false;
 const close=async()=>{if(!closed){closed=true;await f.close()}};
 t?.after(close);
 try{
  await f.db.$executeRawUnsafe('ALTER TABLE "StoreChatMessage" ADD COLUMN "cashDay" DATE');
  await ensureNetlinkPaidIssuanceSchema(f.db);await ensureEfoodLabOrderSchema(f.db);
  await f.db.$executeRawUnsafe('ALTER TABLE "CashShiftSession" ADD COLUMN "closeReconciliationStatus" TEXT, ALTER COLUMN "eftposTotal" DROP NOT NULL, ALTER COLUMN "cardVariance" DROP NOT NULL, ALTER COLUMN "expectedOpeningOperational" DROP NOT NULL, ALTER COLUMN "openingVariance" DROP NOT NULL');
  await f.db.$executeRawUnsafe('ALTER TABLE "StoreIntegrationCredential" ADD COLUMN "receiveFromDate" DATE');
  await f.db.$executeRawUnsafe('CREATE TABLE "StoreChatAccessRevocation" ("companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"userId" TEXT NOT NULL,PRIMARY KEY("companyId","storeId","userId"))');
  const weekly=createWeeklyStockAlarmInstallation(f.db,{sourceRevision:h.revision,enabled:true,sourceProfile:'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V3',admitExistingSecurity:true,admitExistingLab:true});
  await weekly.install(actor,{...h.scope,packet:(await weekly.inspect(actor,h.scope)).packet,explicitAuthorization:true});
  const upgrade=createAutomaticReportEventInstallation(f.db,{sourceRevision:h.revision,enabled:true,profile:'REPORTS_ONLY_WEEKLY_EFOOD_V4_TO_V6'});
  await upgrade.install(actor,{...h.scope,packet:(await upgrade.inspect(actor,h.scope)).packet,explicitAuthorization:true});
  await ensureDispatchExchangeSchema(f.db);
  for(const file of ['routes/eas-alarms.js','routes/price-checker.js','routes/supplier-deposits.js']){
   for(const sql of staticSchema(file))await f.db.$executeRawUnsafe(sql);
  }
  const legacy=JSON.parse(readFileSync(new URL('../../../ops/backup/lifecycle/pos-cash-paper-definition.proposed.json',import.meta.url),'utf8'));
  for(const [file,functionName] of [['supplier-item-learning-bootstrap.js','mws_sync_pos_ocr_line_to_document'],['routes/store-preparation.js','mws_consume_preparation_stock_from_pos_audit']]){
   const source=readFileSync(new URL('../../src/'+file,import.meta.url),'utf8');
   const raw=source.match(new RegExp('CREATE OR REPLACE FUNCTION '+functionName+'\\(\\) RETURNS trigger AS \\$\\$([\\s\\S]*?)\\$\\$'))?.[1];
   assert.ok(raw&&!raw.includes('${')&&!raw.includes('`'));
   const body=new Function('return `'+raw+'`;')();
   assert.ok(legacy.reportsOnlyProductionCatalogue.updatedGuards.some(guard=>reviewedTriggerBodyMatches({name:guard.name,functionName,bodySha256:guard.current},body)),'Actual source guard must match reviewed No7 body');
   await f.db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION public.${functionName}() RETURNS trigger AS $fixture$${body}$fixture$ LANGUAGE plpgsql`);
  }
  const manifest=selectedStoreLifecycleManifest({MWS_STORE_LIFECYCLE_PROFILE:posCashPaperProfile});
  assert.equal(createHash('sha256').update(JSON.stringify(manifest)).digest('hex'),'439d93e4c83c79d332ea42b65bea8758182b553909812833035a798b9d50c43d');
  const migration=readFileSync(new URL('../../prisma/migrations/20261203073000_cash_paper_pos_submission/migration.sql',import.meta.url),'utf8');
  await f.db.$transaction(tx=>transitionPosCashPaperCatalogue(tx,manifest,async transaction=>{for(const sql of migration.split(';').map(value=>value.trim()).filter(Boolean))await transaction.$executeRawUnsafe(sql)}),{isolationLevel:'Serializable',timeout:60000});
  await installPriceCheckerFixtureTables(f.db,presentTables);
  const snapshot=async()=>({rows:await f.rows(),fences:await f.db.$queryRawUnsafe('SELECT row_to_json(f)::text AS row FROM "StoreLifecycleFence" f ORDER BY "storeId"'),catalogue:await f.catalogue()});
  return {admin:f.other,db:f.db,schema:'public',manifest,snapshot,close};
 }catch(error){await close();throw error}
}

// The historic enrollment fixture intentionally retains its original reviewed
// video function. Simulate the real later bootstrap only inside the isolated
// database, before measuring installed-startup verification. Never run bootstrap.
export async function installReviewedVideoFixture(db){
 assert.ok(isolatedPosCashPaperDatabase());
 const source=readFileSync(new URL('../../src/video-events-bootstrap.js',import.meta.url),'utf8');
 const digest=reviewedVideoBody(source);
 assert.ok(digest,'Current source must have a fixed reviewed video digest');
 const raw=source.split('FUNCTION "captureVideoOperationalEvent"() RETURNS TRIGGER AS $$')[1].split('$$ LANGUAGE plpgsql')[0];
 const body=raw.replace('${JUMBO_LAB_STORE_ID}',()=>'cmtpopbgo000trhb5ng9ytiru')
  .replace('${JUMBO_LAB_POS1_PATTERN}',()=>'^(LAB[ _-]+)?POS[ _-]*0?1$');
 assert.equal(createHash('sha256').update(body).digest('hex'),digest);
 await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION public."captureVideoOperationalEvent"() RETURNS trigger AS $fixture$${body}$fixture$ LANGUAGE plpgsql`);
}

export async function verifyCurrentCashPaperStartup(f){
 const rollback=new Error('Rollback isolated current-video setup');
 await assert.rejects(f.db.$transaction(async tx=>{
  const source=readFileSync(new URL('../../src/video-events-bootstrap.js',import.meta.url),'utf8');
  if(reviewedVideoBody(source)==='e0d34157fffcbd112e06420f515c1c9981ad00a1db66cb77da6257cf8ae04cf3'){
   await assert.rejects(transitionPosCashPaperCatalogue(tx,f.manifest,()=>assert.fail('No installation')),
    /Changed reviewed database guard: CashShiftSession.CashShiftSession_video_event/);
  }
  await installReviewedVideoFixture(tx);
  const tables=await tx.$queryRawUnsafe("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  const rowsSql=tables.map(({tablename})=>`SELECT '${tablename.replaceAll("'","''")}' AS table_name,to_jsonb(r)::text AS row FROM public."${tablename.replaceAll('"','""')}" r`).join(' UNION ALL ')+' ORDER BY 1,2';
  const snapshot=async()=>({
   rows:await tx.$queryRawUnsafe(rowsSql),
   functions:await tx.$queryRawUnsafe("SELECT oid,prosrc FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY oid"),
   triggers:await tx.$queryRawUnsafe("SELECT oid,pg_get_triggerdef(oid) AS definition FROM pg_trigger WHERE NOT tgisinternal ORDER BY oid")
  });
  const before=await snapshot();
  await transitionPosCashPaperCatalogue(tx,f.manifest,()=>assert.fail('Installed startup must not recreate schema'));
  assert.deepEqual(await snapshot(),before,'Verification preserves every business/lifecycle row, function and trigger');
  // Production may restart with any reviewed preparation body installed.
  const install=body=>tx.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION public.mws_consume_preparation_stock_from_pos_audit() RETURNS trigger AS $fixture$${body}$fixture$ LANGUAGE plpgsql`);
  const verify=()=>transitionPosCashPaperCatalogue(tx,f.manifest,()=>assert.fail('Installed startup must not recreate schema'));
  for(const body of preparationStockBodies()){
   await install(body);await verify();
   await install(body+' ');
   await assert.rejects(verify(),/Changed reviewed database guard: StoreOperatorAudit.mws_consume_preparation_stock_after_pos_sale/);
  }
  throw rollback;
 },{isolationLevel:'Serializable',timeout:60000}),error=>error===rollback);
}

export const preparationStockBodies=()=>['enrolled','summed-ingredients','purchase-cards'].map(name=>readFileSync(new URL(`../fixtures/preparation-stock-guard/${name}.plpgsql`,import.meta.url),'utf8'));
