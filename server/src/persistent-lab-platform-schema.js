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
// Readiness must also preserve the platform's commercial/store data contract.
// These shapes match both the exact Prisma model and the historical additive DDL.
// Present incompatible columns require separate repair; absence remains additive.
const platformColumnShapes = Object.freeze({
  Company: {
    active: ['boolean',true], plan: ['text',true],
    trialEndsAt: ['timestamp(3) without time zone',false], licenseStatus: ['text',true],
    subscriptionStartsAt: ['timestamp(3) without time zone',false],
    subscriptionEndsAt: ['timestamp(3) without time zone',false],
    autoRenew: ['boolean',true], commercialNotes: ['text',false]
  },
  Store: {
    responsibleEmail: ['text',false], cashCloseEmailEnabled: ['boolean',true]
  },
  CompanyModule: {
    id: ['text',true], companyId: ['text',true], moduleKey: ['text',true],
    active: ['boolean',true], startsAt: ['timestamp(3) without time zone',false],
    endsAt: ['timestamp(3) without time zone',false], notes: ['text',false],
    createdAt: ['timestamp(3) without time zone',true], updatedAt: ['timestamp(3) without time zone',true]
  }
});
// Authentication columns are a minimal hard admission boundary: a restored
// relation with the same names but different types/nullability is not ready.
// Do not coerce or repair incompatible existing data in this schema-only runner.
const authColumnShapes = Object.freeze({
  mustChangePassword: ['boolean', true],
  totpSecret: ['text', false],
  totpEnabled: ['boolean', true],
  totpRecoveryCodes: ['text', false],
  sessionVersion: ['integer', true]
});
// Existing identity tables cannot be safely repaired by CREATE IF NOT EXISTS.
// Admit only required exact current-schema columns and enforced relationships.
// Absent tables are still eligible for the existing additive DDL.
const identityColumnShapes = Object.freeze({
  UserSession: {
    id: ['text',true], userId: ['text',true], deviceName: ['text',false],
    userAgent: ['text',false], ipAddress: ['text',false],
    createdAt: ['timestamp(3) without time zone',true],
    lastSeenAt: ['timestamp(3) without time zone',true],
    expiresAt: ['timestamp(3) without time zone',true],
    revokedAt: ['timestamp(3) without time zone',false]
  },
  OwnerCompanyAccess: {
    ownerId: ['text',true], companyId: ['text',true], createdAt: ['timestamp with time zone',true]
  }
});
const identityConstraints = Object.freeze({
  UserSession: [
    ['primary', ['id']],
    ['foreign', ['userId'], 'User', ['id'], 'c']
  ],
  OwnerCompanyAccess: [
    ['primary', ['ownerId','companyId']],
    ['foreign', ['ownerId'], 'User', ['id'], 'a'],
    ['foreign', ['companyId'], 'Company', ['id'], 'a']
  ]
});
const coreRoles = Object.freeze(['OWNER','ADMIN','MANAGER','EMPLOYEE']);
const expectedRoles = Object.freeze([...coreRoles,'SUPER_ADMIN']);
const sameKeys = (a,b) => JSON.stringify(a)===JSON.stringify(b);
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
    SELECT t.relname::text AS relation,a.attname::text AS column_name,
      pg_catalog.format_type(a.atttypid,a.atttypmod) AS data_type,a.attnotnull AS not_null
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
  // Introspect the exact local relations even if they contain no columns or
  // constraints; never accept an identically named foreign target via search_path.
  const actualIdentityConstraints = await tx.$queryRaw`
    SELECT t.relname::text AS relation,t.relkind::text AS relation_kind,
      c.contype::text AS constraint_type,c.convalidated AS validated,
      c.condeferrable AS deferrable,c.condeferred AS deferred,
      COALESCE(i.indisvalid AND i.indisready AND i.indislive AND i.indisunique,false) AS valid_index,
      ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum,ord)
        JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid AND a.attnum=k.attnum
        ORDER BY k.ord) AS keys,
      rt.relname::text AS reference_relation,rn.nspname=current_schema() AS local_reference,
      ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY AS k(attnum,ord)
        JOIN pg_catalog.pg_attribute a ON a.attrelid=rt.oid AND a.attnum=k.attnum
        ORDER BY k.ord) AS reference_keys,
      c.confdeltype::text AS delete_action,c.confupdtype::text AS update_action,
      c.confmatchtype::text AS match_type
    FROM pg_catalog.pg_class t
    JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace
    LEFT JOIN pg_catalog.pg_constraint c ON c.conrelid=t.oid AND c.contype IN ('p','f')
    LEFT JOIN pg_catalog.pg_index i ON i.indexrelid=c.conindid
    LEFT JOIN pg_catalog.pg_class rt ON rt.oid=c.confrelid
    LEFT JOIN pg_catalog.pg_namespace rn ON rn.oid=rt.relnamespace
    WHERE n.nspname=current_schema() AND t.relname IN ('UserSession','OwnerCompanyAccess')`;
  const roles = await tx.$queryRaw`
    SELECT e.enumlabel::text AS label
    FROM pg_catalog.pg_enum e JOIN pg_catalog.pg_type t ON t.oid=e.enumtypid
    JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace
    WHERE n.nspname=current_schema() AND t.typname='UserRole'`;
  const seen = new Set(actualColumns.map(r=>JSON.stringify([r.relation,r.column_name])));
  const seenIndexes = new Map(actualIndexes.map(r=>[r.name,r]));
  const missing = [];
  const incompatible = [];
  for (const [table,shapes] of Object.entries(platformColumnShapes)) {
    const foundColumns = new Map(actualColumns.filter(row=>row.relation===table).map(row=>[row.column_name,row]));
    for (const [name,[type,notNull]] of Object.entries(shapes)) {
      const found = foundColumns.get(name);
      if (found && (found.data_type!==type || found.not_null!==notNull)) incompatible.push(table+'.'+name);
    }
  }
  const userColumns = new Map(actualColumns.filter(row=>row.relation==='User').map(row=>[row.column_name,row]));
  for (const [name,[type,notNull]] of Object.entries(authColumnShapes)) {
    const found = userColumns.get(name);
    if (found && (found.data_type!==type || found.not_null!==notNull)) incompatible.push('User.'+name);
  }
  for (const [table,shapes] of Object.entries(identityColumnShapes)) {
    const foundConstraints = actualIdentityConstraints.filter(row=>row.relation===table);
    if (!foundConstraints.length) continue; // wholly absent; existing DDL may create
    if (!['r','p'].includes(foundConstraints[0].relation_kind)) {
      incompatible.push(table+'.relation');
      continue;
    }
    const foundColumns = new Map(actualColumns.filter(row=>row.relation===table).map(row=>[row.column_name,row]));
    for (const [name,[type,notNull]] of Object.entries(shapes)) {
      const found = foundColumns.get(name);
      if (!found || found.data_type!==type || found.not_null!==notNull) incompatible.push(table+'.'+name);
    }
    for (const [kind,keys,reference,referenceKeys,updateAction] of identityConstraints[table]) {
      const compatible = foundConstraints.some(c=>c.constraint_type===(kind==='primary'?'p':'f') &&
        c.validated && !c.deferrable && !c.deferred && c.valid_index && sameKeys(c.keys,keys) &&
        (kind==='primary' || (c.local_reference && c.reference_relation===reference &&
          sameKeys(c.reference_keys,referenceKeys) && c.delete_action==='c' &&
          c.update_action===updateAction && c.match_type==='s')));
      if (!compatible) incompatible.push(table+'.'+kind+'('+keys.join(',')+')');
    }
  }
  const labels = new Set(roles.map(r=>r.label));
  for (const core of coreRoles) if (!labels.has(core)) incompatible.push('UserRole.'+core);
  if ([...labels].some(label=>!expectedRoles.includes(label))) incompatible.push('UserRole.unexpected');
  for(const [table,names] of Object.entries(columns)) for(const name of names)
    if(!seen.has(JSON.stringify([table,name]))) missing.push(`${table}.${name}`);
  for(const [name,[table,unique,keys]] of Object.entries(indexes)) {
    const found=seenIndexes.get(name);
    if(!found || found.relation!==table || found.is_unique!==unique || !found.valid || !found.plain ||
      JSON.stringify(found.columns)!==JSON.stringify(keys)) missing.push(name);
  }
  if(!labels.has('SUPER_ADMIN')) missing.push('UserRole.SUPER_ADMIN');
  return {ready:missing.length===0 && incompatible.length===0,missing,...(incompatible.length ? {incompatible} : {})};
}
export async function ensurePersistentLabPlatformSchema(tx) {
  const before=await inspectPlatformSchemaReadiness(tx);
  if(before.ready) return {ddlSkipped:true};
  if(before.incompatible?.length) throw new LabSafetyError('LAB_PLATFORM_SCHEMA_INCOMPATIBLE');
  await ensurePlatformSchemaOnly(tx);
  const after=await inspectPlatformSchemaReadiness(tx);
  // CREATE IF NOT EXISTS cannot repair incorrect existing objects. Don't commit a false success.
  if(!after.ready) throw new LabSafetyError('LAB_PLATFORM_SCHEMA_INCOMPLETE');
  return {ddlSkipped:false};
}
