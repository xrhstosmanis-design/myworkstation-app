// LAB-only catalog readiness. Normal platform bootstrap is not called here.
import {ensurePlatformSchemaOnly} from './platform-schema-only.js';
import {LabSafetyError} from './persistent-lab-guard.js';

// The columns explicitly covered by the existing DDL, not a full Prisma schema check.
const columns = Object.freeze({
  Company: ['active','plan','trialEndsAt','licenseStatus','subscriptionStartsAt','subscriptionEndsAt','autoRenew','commercialNotes'],
  Store: ['responsibleEmail','cashCloseEmailEnabled'],
  User: ['mustChangePassword','totpSecret','totpEnabled','totpRecoveryCodes','sessionVersion'],
  OwnerCompanyAccess: ['ownerId','companyId','createdAt'],
  CompanyModule: ['id','companyId','moduleKey','active','startsAt','endsAt','notes','createdAt','updatedAt'],
  CompanyManagedControlTerms: ['companyId','controlPlan','monthlyPrice','notes','updatedAt'],
  PlatformPosDraft: ['id','layoutJson','version','updatedBy','updatedAt'],
  StorePosLayout: ['storeId','companyId','layoutJson','version','publishedBy','publishedAt'],
  PilotStoreProfile: ['storeId','companyId','pcName','operatingHours','responsibleName','notes','backupConfirmedAt','designFrozenAt','databaseFrozenAt','updatedBy','updatedAt','loginTestedAt','shiftOpenTestedAt','shiftCloseTestedAt','kioskUnaffectedAt'],
  UserSession: ['id','userId','deviceName','userAgent','ipAddress','createdAt','lastSeenAt','expiresAt','revokedAt'],
  AuthAudit: ['id','userId','email','event','success','deviceName','userAgent','ipAddress','createdAt']
});
const indexes = Object.freeze({
  OwnerCompanyAccess_company_idx: ['OwnerCompanyAccess',false,['companyId']],
  CompanyModule_companyId_moduleKey_key: ['CompanyModule',true,['companyId','moduleKey']],
  CompanyModule_companyId_idx: ['CompanyModule',false,['companyId']],
  StorePosLayout_company_idx: ['StorePosLayout',false,['companyId']],
  PilotStoreProfile_company_idx: ['PilotStoreProfile',false,['companyId']],
  UserSession_userId_idx: ['UserSession',false,['userId']],
  UserSession_expiresAt_idx: ['UserSession',false,['expiresAt']],
  AuthAudit_userId_idx: ['AuthAudit',false,['userId']],
  AuthAudit_createdAt_idx: ['AuthAudit',false,['createdAt']]
});
export async function inspectPlatformSchemaReadiness(tx) {
  // current_schema is checked against the pinned LAB schema by the enclosing runner.
  // Fixed catalog-only SQL; no tenant rows and no schema changes.
  const actualColumns = await tx.$queryRaw`
    SELECT t.relname::text AS relation,a.attname::text AS column_name
    FROM pg_catalog.pg_class t
    JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid
    WHERE n.nspname=current_schema() AND t.relkind IN ('r','p')
      AND a.attnum>0 AND NOT a.attisdropped
      AND t.relname IN ('Company','Store','User','OwnerCompanyAccess','CompanyModule','CompanyManagedControlTerms','PlatformPosDraft','StorePosLayout','PilotStoreProfile','UserSession','AuthAudit')`;
  const actualIndexes = await tx.$queryRaw`
    SELECT idx.relname::text AS name,t.relname::text AS relation,
      i.indisunique AS is_unique,i.indisvalid AND i.indisready AND i.indislive AS valid,
      i.indpred IS NULL AND i.indexprs IS NULL AS plain,
      ARRAY(SELECT a.attname::text FROM unnest(i.indkey) WITH ORDINALITY AS k(attnum,ord)
        JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid AND a.attnum=k.attnum
        ORDER BY k.ord) AS columns
    FROM pg_catalog.pg_index i
    JOIN pg_catalog.pg_class idx ON idx.oid=i.indexrelid
    JOIN pg_catalog.pg_class t ON t.oid=i.indrelid
    JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname=current_schema()
      AND idx.relname IN ('OwnerCompanyAccess_company_idx','CompanyModule_companyId_moduleKey_key','CompanyModule_companyId_idx','StorePosLayout_company_idx','PilotStoreProfile_company_idx','UserSession_userId_idx','UserSession_expiresAt_idx','AuthAudit_userId_idx','AuthAudit_createdAt_idx')`;
  const role = await tx.$queryRaw`
    SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_enum e JOIN pg_catalog.pg_type t ON t.oid=e.enumtypid
      JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace
      WHERE n.nspname=current_schema() AND t.typname='UserRole' AND e.enumlabel='SUPER_ADMIN') AS installed`;
  const seen = new Set(actualColumns.map(r=>JSON.stringify([r.relation,r.column_name])));
  const seenIndexes = new Map(actualIndexes.map(r=>[r.name,r]));
  const missing = [];
  for(const [table,names] of Object.entries(columns)) for(const name of names)
    if(!seen.has(JSON.stringify([table,name]))) missing.push(`${table}.${name}`);
  for(const [name,[table,unique,keys]] of Object.entries(indexes)) {
    const found=seenIndexes.get(name);
    if(!found || found.relation!==table || found.is_unique!==unique || !found.valid || !found.plain ||
      JSON.stringify(found.columns)!==JSON.stringify(keys)) missing.push(name);
  }
  if(role[0]?.installed!==true) missing.push('UserRole.SUPER_ADMIN');
  return {ready:missing.length===0,missing};
}
export async function ensurePersistentLabPlatformSchema(tx) {
  const before=await inspectPlatformSchemaReadiness(tx);
  if(before.ready) return {ddlSkipped:true};
  await ensurePlatformSchemaOnly(tx);
  const after=await inspectPlatformSchemaReadiness(tx);
  // CREATE IF NOT EXISTS cannot repair incorrect existing objects. Don't commit a false success.
  if(!after.ready) throw new LabSafetyError('LAB_PLATFORM_SCHEMA_INCOMPLETE');
  return {ddlSkipped:false};
}
