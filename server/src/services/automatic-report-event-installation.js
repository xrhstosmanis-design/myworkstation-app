import {prepareReportSecuritySource} from './automatic-report-security-transition.js';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
const hashSecurity=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
import {readFileSync} from 'node:fs';
import {createLifecycleInstallationCore} from './store-lifecycle-executor.js';
import {reviewedFreshStoreManifest,selectedStoreLifecycleManifest} from './store-lifecycle-manifest.js';
import {WEEKLY_LAB_REPORTS_V4,WEEKLY_LAB_REPORTS_V6} from './weekly-stock-alarm-profile.js';
import {prepareReportSupplierDepositInspection,reportSupplierDepositTables} from './automatic-report-deposit-catalogue.js';
import {prepareReportPosOcrGuardInspection} from './automatic-report-pos-ocr-guard.js';
import {requireLifecycleAdmin} from './store-lifecycle-preview.js';
import {readLifecycleInstallationControls,readLifecycleInstallationGlobalState} from './monthly-inventory-snapshot-installation.js';
const quote=value=>'"'+value.replaceAll('"','""')+'"';
const fail=(code='REPORT_EVENT_INSTALL_REFUSED')=>{throw Object.assign(new Error('Event report installation preflight differs.'),{code,status:409})};
const lockRetryDelays=[350,750,1500,2500,4500];
const isLockConflict=error=>error?.code==='55P03'||error?.code==='P2010'&&error.meta?.code==='55P03';
async function retryReportInstallationLock(install){
 for(let attempt=0;;attempt++){
  try{return await install();}
  catch(error){
   if(error?.code!=='REPORT_EVENT_INSTALL_BUSY'||attempt===lockRetryDelays.length)throw error;
   await wait(lockRetryDelays[attempt]);
  }
 }
}
const copy=value=>{
 if(value===null||typeof value!=='object')return value;
 if(Array.isArray(value))return value.map(copy);
 if(![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail();
 const result={};
 for(const [key,descriptor] of Object.entries(Object.getOwnPropertyDescriptors(value))){
  if(!Object.hasOwn(descriptor,'value'))fail();
  Object.defineProperty(result,key,{value:copy(descriptor.value),enumerable:true,writable:true,configurable:true});
 }
 return result;
};
const text=value=>typeof value==='string'&&value.trim()===value&&value.length>0&&value.length<=160&&!/[\u0000-\u001f\u007f]/.test(value);
const migrations=['automatic-report-supplier-comparison.sql','automatic-report-promotion-result.sql','automatic-report-inventory-result.sql'].flatMap(name=>readFileSync(new URL('../../scripts/sql/'+name,import.meta.url),'utf8').split(';').map(sql=>sql.trim()).filter(sql=>sql&&sql!=='BEGIN'&&sql!=='COMMIT'));
export function createAutomaticReportEventInstallation(db,{sourceRevision,enabled=false,profile='BASE',expectedSchema='public'}={}){
 if(!/^[a-f0-9]{40}$/.test(sourceRevision||'')||typeof enabled!=='boolean'||!['BASE','CAPTURE','CAPTURE_REPORTS_ONLY','CAPTURE_REPORTS_ONLY_V2','CAPTURE_REPORTS_ONLY_V3','REPORTS_ONLY_V3_TO_V4','REPORTS_ONLY_V4_TO_V5','REPORTS_ONLY_V5_TO_V6','REPORTS_ONLY_WEEKLY_EFOOD_V4_TO_V6'].includes(profile))fail();
 const securityTransition=profile==='REPORTS_ONLY_V3_TO_V4';
 const weeklyLabTransition=profile==='REPORTS_ONLY_WEEKLY_EFOOD_V4_TO_V6';
 const invoiceTransition=weeklyLabTransition||profile==='REPORTS_ONLY_V5_TO_V6';
 const monthlyInventoryTransition=profile==='REPORTS_ONLY_V4_TO_V5';
 const reportTypeTransition=monthlyInventoryTransition||invoiceTransition;
 const transitionSource={
  REPORTS_ONLY_V3_TO_V4:'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V3',
  REPORTS_ONLY_V4_TO_V5:'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V4',
  REPORTS_ONLY_V5_TO_V6:'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V5',
  REPORTS_ONLY_WEEKLY_EFOOD_V4_TO_V6:WEEKLY_LAB_REPORTS_V4
 }[profile];
 const source=profile==='BASE'?reviewedFreshStoreManifest():selectedStoreLifecycleManifest({MWS_STORE_LIFECYCLE_PROFILE:transitionSource??'MONTHLY_INVENTORY_CAPTURE_V1'});
 const targetProfile={BASE:'AUTOMATIC_EVENT_REPORTS_V1',CAPTURE:'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_V1',CAPTURE_REPORTS_ONLY:'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V1',CAPTURE_REPORTS_ONLY_V2:'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V2',CAPTURE_REPORTS_ONLY_V3:'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V3',REPORTS_ONLY_V3_TO_V4:'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V4',REPORTS_ONLY_V4_TO_V5:'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V5',REPORTS_ONLY_V5_TO_V6:'MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V6',REPORTS_ONLY_WEEKLY_EFOOD_V4_TO_V6:WEEKLY_LAB_REPORTS_V6}[profile];
 const target=selectedStoreLifecycleManifest({MWS_STORE_LIFECYCLE_PROFILE:targetProfile});
 const sourceCore=createLifecycleInstallationCore(source,{sourceRevision}),targetCore=createLifecycleInstallationCore(target,{sourceRevision});
 const oldPlanHash=sourceCore.describe().planHash,targetPlanHash=targetCore.describe().planHash;
 const description={sourceRevision,profile,oldPlanHash,targetPlanHash,targetProfile,productionActivated:false};
 const scopeInput=input=>{if(!input||!text(input.companyId)||!text(input.storeId))fail();return {companyId:input.companyId,storeId:input.storeId}};
 const transaction=(actor,readOnly,fn)=>{const admittedActor=copy(actor);requireLifecycleAdmin(admittedActor);return db.$transaction(async tx=>{
  if(readOnly)await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
  await tx.$executeRawUnsafe("SET LOCAL TimeZone='UTC'");await tx.$executeRawUnsafe("SET LOCAL lock_timeout='2s'");await tx.$executeRawUnsafe("SET LOCAL statement_timeout='20s'");
  const [user]=await tx.$queryRawUnsafe(`SELECT "id","role","sessionVersion","mustChangePassword" FROM "User" WHERE "id"=$1${readOnly?'':' FOR SHARE NOWAIT'}`,admittedActor.id);
  if(user?.role!=='SUPER_ADMIN'||user.mustChangePassword===true||admittedActor.sessionVersion!==undefined&&user.sessionVersion!==admittedActor.sessionVersion)fail('REPORT_EVENT_INSTALL_ACTOR_CHANGED');
  if(admittedActor.sessionId){
   const sessions=await tx.$queryRawUnsafe(
    'SELECT "userId" FROM "UserSession" WHERE "id"=$1 AND "revokedAt" IS NULL AND "expiresAt">NOW()'+(readOnly?'':' FOR SHARE NOWAIT'),
    admittedActor.sessionId);
   if(sessions.length!==1||sessions[0].userId!==admittedActor.id)fail('REPORT_EVENT_INSTALL_ACTOR_CHANGED');
  }
  return fn(tx,admittedActor);
 },{isolationLevel:readOnly?'RepeatableRead':'ReadCommitted',timeout:120000,maxWait:3000})};
 async function observe(tx,actor,scope){
  const schema=(await tx.$queryRawUnsafe('SELECT current_schema() AS schema'))[0]?.schema;if(!text(schema))fail();
  const stores=await tx.$queryRawUnsafe(`SELECT "id" FROM ${quote(schema)}."Store" WHERE "id"=$1 AND "companyId"=$2`,scope.storeId,scope.companyId);if(stores.length!==1)fail();
  const controls=await readLifecycleInstallationControls(tx,schema);
  const global=await readLifecycleInstallationGlobalState(tx,schema,controls.names,targetPlanHash);
  const hashes=new Set(global.fences.map(f=>f.planHash));
  if([...hashes].some(value=>![oldPlanHash,targetPlanHash].includes(value))||hashes.size>1)fail('REPORT_EVENT_INSTALL_UNKNOWN_ENROLLMENT');
  const installed=hashes.has(targetPlanHash);
  const additions=await tx.$queryRawUnsafe(`SELECT name FROM unnest($1::text[]) name WHERE to_regclass(format('%I.%I',$2,name)) IS NOT NULL ORDER BY name`,['AutomaticReportSupplierComparisonConsent','AutomaticReportEventConsent'],schema);
  let metadata;
  if(reportTypeTransition){
   if(schema!==expectedSchema||!global.fences.some(fence=>fence.companyId===scope.companyId&&fence.storeId===scope.storeId))fail('REPORT_EVENT_INSTALL_UNKNOWN_ENROLLMENT');
   if(weeklyLabTransition&&global.fences.length!==1)fail('REPORT_EVENT_INSTALL_UNKNOWN_ENROLLMENT');
   const core=installed?targetCore:sourceCore;
   const deposits=weeklyLabTransition?await prepareReportSupplierDepositInspection(tx,schema,installed?targetPlanHash:oldPlanHash):null;
   const posGuard=weeklyLabTransition?prepareReportPosOcrGuardInspection(deposits.tx,schema):null;
   metadata=await core.inspectInTransaction(posGuard?.tx??tx,actor);
   if(deposits?.evidence)metadata={...metadata,signature:hashSecurity({source:metadata.signature,deposits:deposits.evidence})};
   if(posGuard?.evidence)metadata={...metadata,signature:hashSecurity({source:metadata.signature,posOcrGuard:posGuard.evidence})};
  }else if(securityTransition){
   if(schema!==expectedSchema)fail('REPORT_SECURITY_SCHEMA_CHANGED');
   if(!global.fences.some(fence=>fence.companyId===scope.companyId&&fence.storeId===scope.storeId))fail('REPORT_SECURITY_SOURCE_ENROLLMENT_REQUIRED');
   if(installed)metadata=await targetCore.inspectInTransaction(tx,actor);
   else{const security=await prepareReportSecuritySource(tx,schema,source);metadata=await sourceCore.inspectInTransaction(security.tx,actor);metadata={...metadata,signature:hashSecurity({source:metadata.signature,security:security.evidence})};}
  }else{
   metadata=installed?await targetCore.inspectInTransaction(tx,actor):await sourceCore.inspectAdditiveInTransaction(tx,actor,{extensions:additions.map(row=>row.name),operationalReportsOnly:['CAPTURE_REPORTS_ONLY','CAPTURE_REPORTS_ONLY_V2','CAPTURE_REPORTS_ONLY_V3'].includes(profile),columnReportsOnly:['CAPTURE_REPORTS_ONLY_V2','CAPTURE_REPORTS_ONLY_V3'].includes(profile),chatReportsOnly:profile==='CAPTURE_REPORTS_ONLY_V3'});
  }
  if(global.reasons.some(reason=>reason!=='MONTHLY_INSTALL_PLAN_TRANSITION_REQUIRED'))fail('REPORT_EVENT_INSTALL_ACTIVE_WORK');
  if(global.fences.length&&!metadata.guardsInstalled)fail();
  const packet={...scope,...description,schema,installed,catalogueSignature:metadata.signature,controlsSignature:controls.signature,globalStateSignature:global.signature};
  return {packet,global,controls,metadata};
 }
 return Object.freeze({describe:()=>copy(description),
  inspect:(actor,input)=>{const scope=scopeInput(input);return transaction(actor,true,async(tx,admittedActor)=>({packet:(await observe(tx,admittedActor,scope)).packet,eligible:true,reasons:[]}))},
  install:(actor,input)=>{
   if(!enabled)fail('REPORT_EVENT_INSTALL_DISABLED');
   if(input?.explicitAuthorization!==true)fail('REPORT_EVENT_INSTALL_AUTHORIZATION_REQUIRED');
   const scope=scopeInput(input),packet=copy(input.packet);if(packet?.sourceRevision!==sourceRevision||packet.oldPlanHash!==oldPlanHash||packet.targetPlanHash!==targetPlanHash)fail();
   const apply=()=>transaction(actor,false,async(tx,admittedActor)=>{
    await tx.$queryRawUnsafe("SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('mws:monthly-snapshot-install-v1',0))");
    const schema=(await tx.$queryRawUnsafe('SELECT current_schema() AS schema'))[0]?.schema;if(schema!==packet.schema)fail();
    const relations=await tx.$queryRawUnsafe(`SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relkind IN ('r','p','f') ORDER BY c.relname LIMIT 601`,schema);
    const allowed=new Set([...target.knownTables,'StoreLifecycleFence','StoreLifecycleExecution','StoreLifecycleTombstone','StoreLifecycleRuntime']);
    if(weeklyLabTransition)for(const table of reportSupplierDepositTables)allowed.add(table);
    if(relations.length>600||relations.some(row=>!allowed.has(row.name)))fail();
    const names=relations.map(row=>row.name),ordered=[...(names.includes('StoreLifecycleFence')?['StoreLifecycleFence']:[]),...names.filter(name=>name!=='StoreLifecycleFence').sort()];
    try{
     for(const name of ordered)await tx.$executeRawUnsafe(`LOCK TABLE ${quote(schema)}.${quote(name)} IN EXCLUSIVE MODE NOWAIT`);
    }catch(error){
     if(weeklyLabTransition&&isLockConflict(error))fail('REPORT_EVENT_INSTALL_BUSY');
     throw error;
    }
    const before=await observe(tx,admittedActor,scope);if(JSON.stringify(before.packet)!==JSON.stringify(packet))fail('REPORT_EVENT_INSTALL_STATE_CHANGED');
    if(!packet.installed){
     const statements=reportTypeTransition
      ? readFileSync(new URL(invoiceTransition?'../../scripts/sql/automatic-report-invoice-stock-exclusion.sql':'../../scripts/sql/automatic-report-monthly-inventory-summary.sql',import.meta.url),'utf8').split(';').map(sql=>sql.trim()).filter(sql=>sql&&sql!=='BEGIN'&&sql!=='COMMIT')
      : securityTransition?[]:migrations;
     for(const sql of statements)await tx.$executeRawUnsafe(sql);
     for(const fence of before.global.fences){
      const changed=await tx.$executeRawUnsafe(`UPDATE ${quote(schema)}."StoreLifecycleFence" SET "planHash"=$1 WHERE "storeId"=$2 AND "companyId"=$3 AND "planHash"=$4 AND "generation"=$5::bigint AND NOT "maintenance" AND NOT "retired" AND "operationId" IS NULL`,targetPlanHash,fence.storeId,fence.companyId,oldPlanHash,fence.generation);
      if(changed!==1)fail('REPORT_EVENT_INSTALL_STATE_CHANGED');
     }
    }
    if(!securityTransition&&!reportTypeTransition)await targetCore.installInTransaction(tx,admittedActor,scope);
    const after=await observe(tx,admittedActor,scope);if(!after.packet.installed)fail();
    for(const fence of before.global.fences){const next=after.global.fences.find(row=>row.storeId===fence.storeId);if(!next||next.generation!==fence.generation||next.companyId!==fence.companyId)fail();}
    return {...description,installed:true,enrolled:true,companyId:scope.companyId,storeId:scope.storeId,transitionedEnrollments:packet.installed?0:before.global.fences.length,catalogueSignature:after.packet.catalogueSignature,productionActivated:false};
   });
   return weeklyLabTransition?retryReportInstallationLock(apply):apply();
  }
 });
}
