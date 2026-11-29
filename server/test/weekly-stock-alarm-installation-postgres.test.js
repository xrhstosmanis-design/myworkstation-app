import {ensureNetlinkPaidIssuanceSchema} from '../src/integrations/netlink/paid-issuance-schema.js';
import {ensureEfoodLabOrderSchema} from '../src/integrations/efood/lab-order-postgres.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createWeeklyStockAlarmInstallation} from '../src/services/weekly-stock-alarm-installation.js';
import {createExpectedReceiptInstallation} from '../src/services/supplier-expected-receipts-installation.js';
import {createAutomaticReportEventInstallation as createEvents} from '../src/services/automatic-report-event-installation.js';
import {reportChatCompatibilityDDL} from '../src/services/automatic-report-chat-compatibility.js';
import {validateMonthlyInventoryCaptureSchema} from '../src/services/monthly-inventory-capture-schema.js';
import {WEEKLY_LAB_REPORTS_V6} from '../src/services/weekly-stock-alarm-profile.js';
import {inspectWeeklyAlarmCatalogue} from '../src/services/weekly-stock-alarm-catalogue.js';
async function helpers(){
 const url=new URL('./automatic-report-chat-installation-postgres.test.js',import.meta.url);
 let source=readFileSync(url,'utf8');
 for(const marker of ['async function fixture(){','async function addCurrentReportSources(','async function seedChat(','const revision=','const scope='])assert(source.includes(marker),`V3 fixture contract changed: ${marker}`);
 assert(source.startsWith("import test from 'node:test';"));
 source=source.replace("import test from 'node:test';",'const test=()=>{};');
 source=source.replace(/from '(\.\.?\/[^']+)'/g,(_,path)=>`from '${new URL(path,url).href}'`)
  .replaceAll('import.meta.url',JSON.stringify(url.href))
  .replaceAll("import('@prisma/client')",`import(${JSON.stringify(import.meta.resolve('@prisma/client'))})`);
 source+='\nexport {fixture,addCurrentReportSources,seedChat,actor,scope,revision};';
 return import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
}
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['127.0.0.1','localhost','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)&&!u.search&&!u.hash;}catch{return false;}};

async function v3Fixture(){
 const h=await helpers(),f=await h.fixture();
 try{
  await f.service.install(h.actor,{...h.scope,packet:(await f.service.inspect(h.actor,h.scope)).packet});
  await f.db.$executeRawUnsafe(`INSERT INTO "User"("id","email","passwordHash","fullName","companyId","role","updatedAt") VALUES ('synthetic-admin','synthetic@example.invalid','SYNTHETIC','SYNTHETIC','fixture-company','SUPER_ADMIN',NOW())`);
  await f.db.$executeRawUnsafe(`INSERT INTO "UserSession"("id","userId","expiresAt") VALUES ('weekly-session','synthetic-admin',NOW()+INTERVAL '1 hour')`);
  const actor={...h.actor,sessionId:'weekly-session',sessionVersion:0,tokenType:'BACKOFFICE_USER'};
  await h.addCurrentReportSources(f.db);for(const sql of reportChatCompatibilityDDL())await f.db.$executeRawUnsafe(sql);await h.seedChat(f.db);
  const v3=createEvents(f.db,{sourceRevision:h.revision,enabled:true,profile:'CAPTURE_REPORTS_ONLY_V3'});
  await v3.install(h.actor,{...h.scope,packet:(await v3.inspect(h.actor,h.scope)).packet,explicitAuthorization:true});
  return {h,f,actor};
 }catch(error){await f.close();throw error}
}
test('weekly alarm actual V3 installation preserves legacy rows, validates catalogue and composes with No14',{skip:!isolated(),timeout:60000},async()=>{
 const {h,f,actor}=await v3Fixture();
 try{
  const business=async()=>(await f.rows()).filter(r=>!r.table_name.startsWith('StoreLifecycle')&&!r.table_name.startsWith('WeeklyStockAlarm'));
  const before=await business(),fences=await f.db.$queryRawUnsafe('SELECT "storeId","companyId","generation","maintenance","retired","operationId" FROM "StoreLifecycleFence" ORDER BY "storeId"');
  const disabled=createWeeklyStockAlarmInstallation(f.db,{sourceRevision:h.revision});const inspection=await disabled.inspect(actor,h.scope);assert.equal(inspection.eligible,false);assert.throws(()=>disabled.install(actor,{...h.scope,packet:inspection.packet,explicitAuthorization:true}),{code:'WEEKLY_ALARM_INSTALL_DISABLED'});
  const service=createWeeklyStockAlarmInstallation(f.db,{sourceRevision:h.revision,enabled:true}),packet=(await service.inspect(actor,h.scope)).packet;
  await assert.rejects(service.inspect({...actor,sessionId:'missing'},h.scope));assert.throws(()=>service.install(actor,{...h.scope,packet}),{code:'WEEKLY_ALARM_INSTALL_AUTHORIZATION_REQUIRED'});
  await assert.rejects(service.install(actor,{...h.scope,packet:{...packet,catalogueSignature:'0'.repeat(64)},explicitAuthorization:true}),{code:'WEEKLY_ALARM_INSTALL_STATE_CHANGED'});
  const installed=await service.install(actor,{...h.scope,packet,explicitAuthorization:true});assert.equal(installed.installed,true);assert.equal(installed.productionActivated,false);
  await inspectWeeklyAlarmCatalogue(f.db,'public');assert.deepEqual(await business(),before);assert.deepEqual(await f.db.$queryRawUnsafe('SELECT "storeId","companyId","generation","maintenance","retired","operationId" FROM "StoreLifecycleFence" ORDER BY "storeId"'),fences);
  const again=await service.install(actor,{...h.scope,packet:(await service.inspect(actor,h.scope)).packet,explicitAuthorization:true});assert.equal(again.alreadyInstalled,true);
  await f.db.$executeRawUnsafe('DROP INDEX "WeeklyStockAlarmHistory_scope"');await assert.rejects(service.inspect(actor,h.scope),{code:'WEEKLY_ALARM_CATALOGUE_CHANGED'});await f.db.$executeRawUnsafe('CREATE INDEX "WeeklyStockAlarmHistory_scope" ON "WeeklyStockAlarmHistory"("companyId","storeId","createdAt")');
  const no14=createExpectedReceiptInstallation(f.db,{sourceRevision:h.revision,enabled:true,weeklyStockAlarm:true});const p=(await no14.inspect(actor,h.scope)).packet;const result=await no14.install(actor,{...h.scope,packet:p,explicitAuthorization:true});assert.equal(result.installed,true);await inspectWeeklyAlarmCatalogue(f.db,'public');assert.deepEqual(await business(),before);
 }finally{await f.close()}
});


test('weekly admission covers the existing LAB, No14 order and report upgrade',{skip:!isolated(),timeout:60000},async()=>{
 for(const transition of ['V3_SECURITY','NO14_FIRST','V3_REPORT_UPGRADE']){
  const {h,f,actor}=await v3Fixture();
  try{
   if(transition==='NO14_FIRST'){
    const no14=createExpectedReceiptInstallation(f.db,{sourceRevision:h.revision,enabled:true});await no14.install(actor,{...h.scope,packet:(await no14.inspect(actor,h.scope)).packet,explicitAuthorization:true});
   }
   const existingLab=transition!=='NO14_FIRST';
   const sourceProfile='MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_'+(transition==='NO14_FIRST'?'NO14_V1':'V3');
   const weekly=createWeeklyStockAlarmInstallation(f.db,{sourceRevision:h.revision,enabled:true,sourceProfile,admitExistingSecurity:existingLab,admitExistingLab:existingLab});
   if(existingLab){
    await assert.rejects(weekly.inspect(actor,h.scope),{code:'WEEKLY_ALARM_EXISTING_LAB_CHANGED'});
    await f.db.$executeRawUnsafe('ALTER TABLE "StoreChatMessage" ADD COLUMN "cashDay" DATE');await ensureNetlinkPaidIssuanceSchema(f.db);await ensureEfoodLabOrderSchema(f.db);await f.db.$executeRawUnsafe('ALTER TABLE "CashShiftSession" ADD COLUMN "closeReconciliationStatus" TEXT, ALTER COLUMN "eftposTotal" DROP NOT NULL, ALTER COLUMN "cardVariance" DROP NOT NULL, ALTER COLUMN "expectedOpeningOperational" DROP NOT NULL, ALTER COLUMN "openingVariance" DROP NOT NULL');await f.db.$executeRawUnsafe('ALTER TABLE "StoreIntegrationCredential" ADD COLUMN "receiveFromDate" DATE');await f.db.$executeRawUnsafe(`INSERT INTO "EfoodLabOrderRun" VALUES ('synthetic-integration','00000000-0000-4000-8000-000000000001',10,'{}'::jsonb)`);
    await assert.rejects(weekly.inspect(actor,h.scope),{code:'REPORT_SECURITY_CATALOGUE_CHANGED'});
    await f.db.$executeRawUnsafe('CREATE TABLE "StoreChatAccessRevocation" ("companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"userId" TEXT NOT NULL,PRIMARY KEY("companyId","storeId","userId"))');
   }
   if(transition==='V3_SECURITY'){
    await f.db.$executeRawUnsafe('DROP INDEX "NetlinkTransaction_paid_checkout_idx"');
    await assert.rejects(weekly.inspect(actor,h.scope),{code:'WEEKLY_ALARM_EXISTING_COLUMNS_CHANGED'});
    await ensureNetlinkPaidIssuanceSchema(f.db);
    await f.db.$executeRawUnsafe(`ALTER TABLE "NetlinkTransaction" ALTER COLUMN "fiscalEvidence" SET DEFAULT '{}'::jsonb`);
    await assert.rejects(weekly.inspect(actor,h.scope),{code:'WEEKLY_ALARM_EXISTING_COLUMNS_CHANGED'});
    await f.db.$executeRawUnsafe('ALTER TABLE "NetlinkTransaction" ALTER COLUMN "fiscalEvidence" DROP DEFAULT');
    await f.db.$executeRawUnsafe(`ALTER TABLE "StoreChatMessage" ALTER COLUMN "cashDay" SET DEFAULT DATE '2026-11-25'`);
    await assert.rejects(weekly.inspect(actor,h.scope),{code:'WEEKLY_ALARM_EXISTING_COLUMNS_CHANGED'});
    await f.db.$executeRawUnsafe('ALTER TABLE "StoreChatMessage" ALTER COLUMN "cashDay" DROP DEFAULT');
   }
   const business=async()=>(await f.rows()).filter(r=>!r.table_name.startsWith('StoreLifecycle')&&!r.table_name.startsWith('WeeklyStockAlarm'));let before=await business();
   await weekly.install(actor,{...h.scope,packet:(await weekly.inspect(actor,h.scope)).packet,explicitAuthorization:true});
   if(transition==='V3_SECURITY'){
    const no14=createExpectedReceiptInstallation(f.db,{sourceRevision:h.revision,enabled:true,weeklyStockAlarm:true,sourceProfile:'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V4',existingLab:true});await no14.install(actor,{...h.scope,packet:(await no14.inspect(actor,h.scope)).packet,explicitAuthorization:true});
   }
   if(transition==='V3_REPORT_UPGRADE'){
    const profile='REPORTS_ONLY_WEEKLY_EFOOD_V4_TO_V6';
    const service=createEvents(f.db,{sourceRevision:h.revision,enabled:true,profile});
    const plain=createEvents(f.db,{sourceRevision:h.revision,profile:'REPORTS_ONLY_V5_TO_V6'});
    await assert.rejects(plain.inspect(actor,h.scope),{code:'REPORT_EVENT_INSTALL_UNKNOWN_ENROLLMENT'});
    const withoutDeposits=(await service.inspect(actor,h.scope)).packet;
    await f.db.$executeRawUnsafe(`CREATE TABLE "SupplierDeposit" (
     "id" TEXT PRIMARY KEY, "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "supplierId" TEXT NOT NULL,
     "documentId" TEXT NOT NULL, "kind" TEXT NOT NULL, "label" TEXT NOT NULL, "quantity" INT NOT NULL,
     "unitCents" INT NOT NULL, "dueDate" DATE, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "actorId" TEXT NOT NULL,
     UNIQUE ("documentId","kind","label"))`);
    await assert.rejects(service.inspect(actor,h.scope),{code:'REPORT_EVENT_INSTALL_DEPOSIT_CATALOGUE_CHANGED'});
    await f.db.$executeRawUnsafe('ALTER TABLE "SupplierDeposit" ADD COLUMN "productId" TEXT');
    await f.db.$executeRawUnsafe('CREATE UNIQUE INDEX "SupplierDeposit_document_product_idx" ON "SupplierDeposit" ("documentId","kind","productId") WHERE "productId" IS NOT NULL');
    await f.db.$executeRawUnsafe('CREATE INDEX "SupplierDeposit_store_idx" ON "SupplierDeposit" ("companyId","storeId","supplierId")');
    await f.db.$executeRawUnsafe(`CREATE TABLE "SupplierDepositActivity" (
     "id" TEXT PRIMARY KEY, "depositId" TEXT NOT NULL REFERENCES "SupplierDeposit" ("id"),
     "kind" TEXT NOT NULL, "reference" TEXT NOT NULL, "quantity" INT NOT NULL,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "actorId" TEXT NOT NULL, UNIQUE ("depositId","kind","reference"))`);
    await f.db.$executeRawUnsafe(`INSERT INTO "SupplierDeposit"
     ("id","companyId","storeId","supplierId","documentId","kind","label","quantity","unitCents","actorId")
     VALUES ('test-deposit','fixture-company','fixture-store','test-supplier','test-doc','CRATE','Fixture',3,100,'synthetic-admin')`);
    await f.db.$executeRawUnsafe(`INSERT INTO "SupplierDepositActivity" ("id","depositId","kind","reference","quantity","actorId")
     VALUES ('test-return','test-deposit','RETURN','test-reference',1,'synthetic-admin')`);
    before=await business();
    await assert.rejects(service.install(actor,{...h.scope,packet:withoutDeposits,explicitAuthorization:true}),{code:'REPORT_EVENT_INSTALL_STATE_CHANGED'});
    await f.db.$executeRawUnsafe('ALTER TABLE "SupplierDeposit" ADD COLUMN "unknownField" TEXT');
    await assert.rejects(service.inspect(actor,h.scope),{code:'REPORT_EVENT_INSTALL_DEPOSIT_CATALOGUE_CHANGED'});
    await f.db.$executeRawUnsafe('ALTER TABLE "SupplierDeposit" DROP COLUMN "unknownField"');
    await f.db.$executeRawUnsafe('CREATE TABLE "UnknownReportRelation" ("depositId" TEXT REFERENCES "SupplierDeposit"("id"))');
    await assert.rejects(service.inspect(actor,h.scope),{code:'REPORT_EVENT_INSTALL_DEPOSIT_CATALOGUE_CHANGED'});
    await f.db.$executeRawUnsafe('DROP TABLE "UnknownReportRelation"');
    await f.db.$executeRawUnsafe('CREATE TABLE "UnknownReportRelation" (id TEXT)');
    await assert.rejects(service.inspect(actor,h.scope),/Unreviewed database relation: UnknownReportRelation/);
    await f.db.$executeRawUnsafe('DROP TABLE "UnknownReportRelation"');
    const beforeOcrUpdate=(await service.inspect(actor,h.scope)).packet;
    const bootstrap=readFileSync(new URL('../src/supplier-item-learning-bootstrap.js',import.meta.url),'utf8');
    const currentBody=bootstrap.match(/CREATE OR REPLACE FUNCTION mws_sync_pos_ocr_line_to_document\(\) RETURNS trigger AS \$\$([\s\S]*?)\$\$/)?.[1];
    assert.ok(currentBody?.includes('The reviewed order line is authoritative'));
    const syncFunction='public.mws_sync_pos_ocr_line_to_document';
    const setSyncBody=body=>f.db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION ${syncFunction}() RETURNS trigger AS $fixture$${body}$fixture$ LANGUAGE plpgsql`);
    await setSyncBody(currentBody+'\n-- unreviewed change');
    await assert.rejects(service.inspect(actor,h.scope),{code:'REPORT_EVENT_INSTALL_POS_OCR_GUARD_CHANGED'});
    await setSyncBody(currentBody);
    await f.db.$executeRawUnsafe('ALTER TABLE "PurchaseOrderLine" DISABLE TRIGGER trg_mws_sync_pos_ocr_line_to_document');
    await assert.rejects(service.inspect(actor,h.scope),/Changed reviewed database guard/);
    await f.db.$executeRawUnsafe('ALTER TABLE "PurchaseOrderLine" ENABLE TRIGGER trg_mws_sync_pos_ocr_line_to_document');
    await assert.rejects(service.install(actor,{...h.scope,packet:beforeOcrUpdate,explicitAuthorization:true}),{code:'REPORT_EVENT_INSTALL_STATE_CHANGED'});
    const constraints=()=>f.db.$queryRawUnsafe(`SELECT c.relname AS name,k.conname AS constraint,pg_get_constraintdef(k.oid) AS definition
     FROM pg_constraint k JOIN pg_class c ON k.conrelid=c.oid
     WHERE c.relnamespace='public'::regnamespace ORDER BY c.relname,k.conname`);
    const fenceState=()=>f.db.$queryRawUnsafe('SELECT "storeId","companyId","generation","maintenance","retired","operationId" FROM "StoreLifecycleFence" ORDER BY "storeId"');
    const allBusinessRows=async()=>(await f.rows()).filter(row=>row.table_name!=='StoreLifecycleFence');
    const beforeConstraints=await constraints(),beforeFences=await fenceState(),beforeRows=await allBusinessRows();
    const {packet}=await service.inspect(actor,h.scope);
    assert.equal(packet.installed,false);
    assert.equal(packet.oldPlanHash,'93d396e07f7909f017731f4cc92ae5cc31beaf1dce34f6a754800b2e8d922b7d');
    assert.equal(packet.targetProfile,WEEKLY_LAB_REPORTS_V6);
    assert.equal(packet.targetPlanHash,'371d006bfc2bcdc491ef3fdc8d0b4ac68fb6d861520b0f6924a8da1657edc912');
    assert.throws(()=>service.install(actor,{...h.scope,packet}),{code:'REPORT_EVENT_INSTALL_AUTHORIZATION_REQUIRED'});
    await assert.rejects(service.install(actor,{...h.scope,packet:{...packet,catalogueSignature:'0'.repeat(64)},explicitAuthorization:true}),{code:'REPORT_EVENT_INSTALL_STATE_CHANGED'});
    let announceLock,releaseLock,lockConflicts=0;
    const locked=new Promise(resolve=>{announceLock=resolve;});
    const release=new Promise(resolve=>{releaseLock=resolve;});
    const blocker=f.db.$transaction(async tx=>{
     await tx.$executeRawUnsafe('LOCK TABLE "StoreLifecycleFence" IN SHARE MODE');
     announceLock();
     await release;
    },{timeout:15000});
    await Promise.race([locked,blocker]);
    const retryDatabase={$transaction(...args){
     return f.db.$transaction(...args).catch(error=>{
      if(error.code==='REPORT_EVENT_INSTALL_BUSY'){
       lockConflicts++;
       releaseLock();
      }
      throw error;
     });
    }};
    const retryingService=createEvents(retryDatabase,{sourceRevision:h.revision,enabled:true,profile});
    let installed;
    try{installed=await retryingService.install(actor,{...h.scope,packet,explicitAuthorization:true});}
    finally{releaseLock();await blocker;}
    assert.equal(lockConflicts,1);
    assert.equal(installed.transitionedEnrollments,1);
    assert.equal(installed.productionActivated,false);
    assert.deepEqual(await allBusinessRows(),beforeRows);
    assert.deepEqual(await fenceState(),beforeFences);
    const [ocrGuard]=await f.db.$queryRawUnsafe(`SELECT p.prosrc AS body FROM pg_proc p WHERE p.oid='${syncFunction}()'::regprocedure`);
    assert.equal(ocrGuard.body,currentBody);
    const beforeDefinition=new Map(beforeConstraints.map(row=>[row.constraint,row.definition]));
    const changed=(await constraints()).filter(row=>row.definition!==beforeDefinition.get(row.constraint));
    assert.deepEqual(changed.map(row=>row.constraint),[
     'AutomaticReportAutomationGrant_reportType_check',
     'AutomaticReportDispatchPolicy_reportType_check',
     'AutomaticReportEventConsent_allowedFrequencies_check',
     'AutomaticReportEventConsent_reportType_check',
    ]);
    assert.ok(changed.filter(row=>row.constraint.endsWith('_reportType_check')).every(row=>row.definition.includes('MONTHLY_INVENTORY_SUMMARY')&&row.definition.includes('INVOICE_STOCK_EXCLUSION')));
    const frequencyCheck=changed.find(row=>row.constraint.endsWith('_allowedFrequencies_check')).definition;
    assert.match(frequencyCheck,/cardinality\(.*\) <= 1/);
    assert.match(frequencyCheck,/array_position\(.*NULL::text\) IS NULL/);
    const after=(await service.inspect(actor,h.scope)).packet;
    assert.equal(after.installed,true);
    const repeated=await service.install(actor,{...h.scope,packet:after,explicitAuthorization:true});
    assert.equal(repeated.transitionedEnrollments,0);
    const oldProfile=process.env.MWS_STORE_LIFECYCLE_PROFILE;
    try{
     process.env.MWS_STORE_LIFECYCLE_PROFILE=WEEKLY_LAB_REPORTS_V6;
     assert.deepEqual(await validateMonthlyInventoryCaptureSchema(f.db),{available:true,lifecycleGuardsInstalled:true});
    }finally{
     if(oldProfile===undefined)delete process.env.MWS_STORE_LIFECYCLE_PROFILE;
     else process.env.MWS_STORE_LIFECYCLE_PROFILE=oldProfile;
    }
   }
   await inspectWeeklyAlarmCatalogue(f.db,'public');assert.deepEqual(await business(),before);
  }finally{await f.close()}
 }
});
