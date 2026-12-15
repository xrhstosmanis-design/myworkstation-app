import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ensurePlatformSchemaOnly} from '../src/platform-schema-only.js';
import {inspectPlatformSchemaReadiness,ensurePersistentLabPlatformSchema} from '../src/persistent-lab-platform-schema.js';

// The only real-database fixture for this test is an isolated CI disposable schema.
function isolated() {
  try {
    const url=new URL(process.env.DATABASE_URL);
    return process.env.NODE_ENV==='test' && ['localhost','127.0.0.1','postgres'].includes(url.hostname) && /test/i.test(url.pathname);
  } catch {return false;}
}
test('LAB readiness is catalog-only and missing catalog causes repair, never false PASS',async()=>{
  const trace=[];
  const tx={
    async $queryRaw(parts){const sql=parts.join('?');trace.push(sql);return sql.includes('e.enumlabel::text AS label')?['OWNER','ADMIN','MANAGER','EMPLOYEE'].map(label=>({label})):[];},
    async $executeRawUnsafe(sql){trace.push(sql);}
  };
  const state=await inspectPlatformSchemaReadiness(tx);
  assert.equal(state.ready,false);
  assert(state.missing.includes('Company.active'));
  assert(state.missing.includes('AuthAudit_createdAt_idx'));
  assert(state.missing.includes('UserRole.SUPER_ADMIN'));
  assert.equal(trace.length,4);
  assert(trace.every(sql=>/^\s*SELECT/.test(sql)));
  await assert.rejects(ensurePersistentLabPlatformSchema(tx),/LAB_PLATFORM_SCHEMA_INCOMPLETE/);
  assert(trace.some(sql=>/^ALTER TABLE/.test(sql)));
  assert(!trace.some(sql=>/^\s*(INSERT|UPDATE|DELETE|TRUNCATE|DROP)\b/.test(sql)));
});
test('LAB malformed or absent core role enum refuses DDL',async()=>{
  const statements=[];
  const tx={
    async $queryRaw(parts){statements.push(parts.join('?'));return [];},
    async $executeRawUnsafe(sql){statements.push(sql);assert.fail('malformed role schema attempted DDL');}
  };
  const state=await inspectPlatformSchemaReadiness(tx);
  assert.equal(state.ready,false);
  assert(state.incompatible.includes('UserRole.ADMIN'));
  await assert.rejects(ensurePersistentLabPlatformSchema(tx),/LAB_PLATFORM_SCHEMA_INCOMPATIBLE/);
  assert(statements.every(sql=>/^\s*SELECT/.test(sql)));
});
test('LAB ready schema skips all DDL under active reads; repairs missing index and rejects wrong shape', {skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client');
  const db=new PrismaClient(),reader=new PrismaClient();
  const schema='persistent_lab_schema_'+randomUUID().replaceAll('-','');
  let created=false;
  const run=(client,fn)=>client.$transaction(async tx=>{
    await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}"`);
    await tx.$executeRawUnsafe("SET LOCAL lock_timeout='500ms'");
    return fn(tx);
  },{timeout:10000});
  try {
    await db.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); created=true;
    await run(db,async tx=>{
      await tx.$executeRawUnsafe(`CREATE TYPE "UserRole" AS ENUM ('OWNER','ADMIN','MANAGER','EMPLOYEE','SUPER_ADMIN')`);
      for(const name of ['Company','Store','User']) {
        await tx.$executeRawUnsafe(`CREATE TABLE "${name}" (id text PRIMARY KEY)`);
        await tx.$executeRawUnsafe(`INSERT INTO "${name}" VALUES ('synthetic')`);
      }
      await ensurePlatformSchemaOnly(tx);
      const status=await inspectPlatformSchemaReadiness(tx);
      assert.deepEqual(status,{ready:true,missing:[]});
    });
    await run(reader,async tx=>{
      for(const name of ['Company','Store','User','PilotStoreProfile','CompanyModule','OwnerCompanyAccess','AuthAudit'])
        await tx.$queryRawUnsafe(`SELECT * FROM "${name}" LIMIT 1`);
      // Guard against accidental DDL: any executeRaw call here is a regression,
      // independent of lock behavior on a particular PostgreSQL version.
      await run(db,async startup=>{
        const noDdl={$queryRaw:(...args)=>startup.$queryRaw(...args),$executeRawUnsafe:async()=>assert.fail('ready LAB attempted DDL')};
        assert.deepEqual(await ensurePersistentLabPlatformSchema(noDdl),{ddlSkipped:true});
      });
    });
    // New identity regression: every mutation runs in a rollback-only synthetic
    // transaction; a real database is touched only under the existing CI guard.
    const rollback=new Error('synthetic malformed-identity rollback');
    const inRollback=async fn=>{
      let value;
      try{await run(db,async tx=>{value=await fn(tx);throw rollback;});}
      catch(e){if(e!==rollback)throw e;}
      return value;
    };
    const variants=[
      ['UserSession nullable expiry',[
        'ALTER TABLE "UserSession" ALTER COLUMN "expiresAt" DROP NOT NULL'
      ],'UserSession.expiresAt'],
      ['UserSession wrong lastSeenAt timestamp precision',[
        'ALTER TABLE "UserSession" ALTER COLUMN "lastSeenAt" TYPE TIMESTAMP(6)'
      ],'UserSession.lastSeenAt'],
      ['UserSession wrong revokedAt type',[
        'ALTER TABLE "UserSession" ALTER COLUMN "revokedAt" TYPE text USING "revokedAt"::text'
      ],'UserSession.revokedAt'],
      ['UserSession missing primary key',[
        'ALTER TABLE "UserSession" DROP CONSTRAINT "UserSession_pkey"'
      ],'UserSession.primary(id)'],
      ['UserSession missing user foreign key',[
        'ALTER TABLE "UserSession" DROP CONSTRAINT "UserSession_userId_fkey"'
      ],'UserSession.foreign(userId)'],
      ['UserSession foreign key targets same-name other schema',[
        `CREATE SCHEMA "${schema}_other"`,
        `CREATE TABLE "${schema}_other"."User" ("id" text PRIMARY KEY)`,
        'ALTER TABLE "UserSession" DROP CONSTRAINT "UserSession_userId_fkey"',
        `ALTER TABLE "UserSession" ADD FOREIGN KEY ("userId") REFERENCES "${schema}_other"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE`
      ],'UserSession.foreign(userId)'],
      ['UserSession deferrable foreign key',[
        'ALTER TABLE "UserSession" ALTER CONSTRAINT "UserSession_userId_fkey" DEFERRABLE INITIALLY DEFERRED'
      ],'UserSession.foreign(userId)'],
      ['UserSession unvalidated foreign key',[
        'ALTER TABLE "UserSession" DROP CONSTRAINT "UserSession_userId_fkey"',
        'ALTER TABLE "UserSession" ADD FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID'
      ],'UserSession.foreign(userId)'],
      ['OwnerCompanyAccess wrong timestamp zone',[
        'ALTER TABLE "OwnerCompanyAccess" ALTER COLUMN "createdAt" TYPE timestamp'
      ],'OwnerCompanyAccess.createdAt'],
      ['OwnerCompanyAccess incomplete composite key',[
        'ALTER TABLE "OwnerCompanyAccess" DROP CONSTRAINT "OwnerCompanyAccess_pkey"',
        'ALTER TABLE "OwnerCompanyAccess" ADD PRIMARY KEY ("ownerId")'
      ],'OwnerCompanyAccess.primary(ownerId,companyId)'],
      ['OwnerCompanyAccess missing company foreign key',[
        'ALTER TABLE "OwnerCompanyAccess" DROP CONSTRAINT "OwnerCompanyAccess_companyId_fkey"'
      ],'OwnerCompanyAccess.foreign(companyId)'],
      ['OwnerCompanyAccess wrong deletion action',[
        'ALTER TABLE "OwnerCompanyAccess" DROP CONSTRAINT "OwnerCompanyAccess_ownerId_fkey"',
        'ALTER TABLE "OwnerCompanyAccess" ADD FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE NO ACTION'
      ],'OwnerCompanyAccess.foreign(ownerId)'],
      ['UserRole missing ADMIN and EMPLOYEE',[
        'ALTER TYPE "UserRole" RENAME TO "OriginalUserRole"',
        `CREATE TYPE "UserRole" AS ENUM ('OWNER','MANAGER','SUPER_ADMIN')`
      ],'UserRole.ADMIN'],
      ['UserRole unexpected extra label',[
        `ALTER TYPE "UserRole" ADD VALUE 'OTHER'`
      ],'UserRole.unexpected'],
      ['UserSession existing partially shaped table',[
        'ALTER TABLE "UserSession" DROP COLUMN "deviceName"'
      ],'UserSession.deviceName']
    ];
    // New platform commercial/store shapes: no false readiness after restore
    // and no attempted DDL for existing incompatible fields.
    variants.push(
      ['Company active wrong type', ['ALTER TABLE "Company" ALTER COLUMN "active" DROP DEFAULT, ALTER COLUMN "active" TYPE text USING "active"::text'], 'Company.active'],
      ['Company nullable plan', ['ALTER TABLE "Company" ALTER COLUMN "plan" DROP NOT NULL'], 'Company.plan'],
      ['Company trial ends type', ['ALTER TABLE "Company" ALTER COLUMN "trialEndsAt" TYPE timestamptz'], 'Company.trialEndsAt'],
      ['Store nullable flag', ['ALTER TABLE "Store" ALTER COLUMN "cashCloseEmailEnabled" DROP NOT NULL'], 'Store.cashCloseEmailEnabled'],
      ['Store responsibleEmail type', ['ALTER TABLE "Store" ALTER COLUMN "responsibleEmail" TYPE integer USING NULL::integer'], 'Store.responsibleEmail'],
      ['CompanyModule timestamp precision', ['ALTER TABLE "CompanyModule" ALTER COLUMN "startsAt" TYPE timestamp(6)'], 'CompanyModule.startsAt'],
      ['CompanyModule active nullable', ['ALTER TABLE "CompanyModule" ALTER COLUMN "active" DROP NOT NULL'], 'CompanyModule.active'],
      ['CompanyModule notes type', ['ALTER TABLE "CompanyModule" ALTER COLUMN "notes" TYPE integer USING NULL::integer'], 'CompanyModule.notes']
    );
    for (const [title,mutations,diagnostic] of variants) {
      await inRollback(async tx=>{
        for (const sql of mutations) await tx.$executeRawUnsafe(sql);
        const failure=await inspectPlatformSchemaReadiness(tx);
        assert.equal(failure.ready,false,title);
        assert(failure.incompatible?.includes(diagnostic),title);
        const noDdl={$queryRaw:(...args)=>tx.$queryRaw(...args),$executeRawUnsafe:async()=>assert.fail(title+' attempted DDL')};
        await assert.rejects(ensurePersistentLabPlatformSchema(noDdl),/LAB_PLATFORM_SCHEMA_INCOMPATIBLE/,title);
      });
      assert.deepEqual(await run(db,tx=>inspectPlatformSchemaReadiness(tx)),{ready:true,missing:[]},title+' fixture restored');
    }
    for(const table of ['UserSession','OwnerCompanyAccess']) {
      await inRollback(async tx=>{
        await tx.$executeRawUnsafe('DROP TABLE "'+table+'"');
        const before=await inspectPlatformSchemaReadiness(tx);
        assert.equal(before.ready,false);
        assert(!before.incompatible?.length);
        assert.deepEqual(await ensurePersistentLabPlatformSchema(tx),{ddlSkipped:false});
        assert.deepEqual(await inspectPlatformSchemaReadiness(tx),{ready:true,missing:[]});
      });
    }
    await run(db,async tx=>{
      await tx.$executeRawUnsafe('DROP INDEX "AuthAudit_createdAt_idx"');
      assert.deepEqual(await inspectPlatformSchemaReadiness(tx),{ready:false,missing:['AuthAudit_createdAt_idx']});
      assert.deepEqual(await ensurePersistentLabPlatformSchema(tx),{ddlSkipped:false});
      assert.equal((await inspectPlatformSchemaReadiness(tx)).ready,true);
    });
    await run(db,async tx=>{
      await tx.$executeRawUnsafe('DROP INDEX "AuthAudit_createdAt_idx"');
      await tx.$executeRawUnsafe('CREATE INDEX "AuthAudit_createdAt_idx" ON "AuthAudit" ("userId")');
    });
    await assert.rejects(run(db,tx=>ensurePersistentLabPlatformSchema(tx)),/LAB_PLATFORM_SCHEMA_INCOMPLETE/);
    await run(db,async tx=>assert.deepEqual(await inspectPlatformSchemaReadiness(tx),{ready:false,missing:['AuthAudit_createdAt_idx']}));
  } finally {
    try {if(created)await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);}
    finally {await Promise.all([db.$disconnect(),reader.$disconnect()]);}
  }
});
