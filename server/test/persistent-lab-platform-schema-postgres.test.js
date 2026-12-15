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
    async $queryRaw(parts){trace.push(parts.join('?'));return [];},
    async $executeRawUnsafe(sql){trace.push(sql);}
  };
  const state=await inspectPlatformSchemaReadiness(tx);
  assert.equal(state.ready,false);
  assert(state.missing.includes('Company.active'));
  assert(state.missing.includes('AuthAudit_createdAt_idx'));
  assert(state.missing.includes('UserRole.SUPER_ADMIN'));
  assert.equal(trace.length,3);
  assert(trace.every(sql=>/^\s*SELECT/.test(sql)));
  await assert.rejects(ensurePersistentLabPlatformSchema(tx),/LAB_PLATFORM_SCHEMA_INCOMPLETE/);
  assert(trace.some(sql=>/^ALTER TABLE/.test(sql)));
  assert(!trace.some(sql=>/^\s*(INSERT|UPDATE|DELETE|TRUNCATE|DROP)\b/.test(sql)));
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
      await tx.$executeRawUnsafe(`CREATE TYPE "UserRole" AS ENUM ('OWNER','SUPER_ADMIN')`);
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
