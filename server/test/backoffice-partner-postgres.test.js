import express from 'express';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {ensureBackofficeStaffSchema} from '../src/backoffice-staff-bootstrap.js';
import {upgradeBackofficePartnerSchema} from '../src/backoffice-partner-bootstrap.js';
import {createStaffAccount,updateStaffAccount,verifyStaffLogin} from '../src/services/backoffice-staff-accounts.js';
import {requireStaffGrant,enforceBackofficeStaff,requireStaffAction} from '../src/services/backoffice-staff-access.js';
import {requireStaffCompanyGrant} from '../src/services/backoffice-staff-company.js';
import {partnerCapabilities} from '../../shared/backoffice-partner.mjs';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&['/mws_v2_test','/myworkstation_test'].includes(u.pathname)}catch{return false}};
test('native old-schema upgrade, email/password creation, live store isolation and explicit partner action grants',{skip:!isolated(),timeout:90000},async()=>{
 const schema='partner_'+crypto.randomBytes(8).toString('hex'),admin=new PrismaClient(),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
 const db=new PrismaClient({datasourceUrl:url.toString()});
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  for(const sql of [
   `CREATE TYPE "UserRole" AS ENUM ('SUPER_ADMIN','OWNER','ADMIN','MANAGER','EMPLOYEE')`,
   `CREATE TABLE "Company" ("id" TEXT PRIMARY KEY,"name" TEXT NOT NULL,"active" BOOLEAN NOT NULL DEFAULT true,"licenseStatus" TEXT NOT NULL DEFAULT 'ACTIVE',"subscriptionEndsAt" TIMESTAMPTZ)`,
   `CREATE TABLE "CompanyModule" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL REFERENCES "Company"("id"),"moduleKey" TEXT NOT NULL,"active" BOOLEAN NOT NULL DEFAULT true,"startsAt" TIMESTAMPTZ,"endsAt" TIMESTAMPTZ)`,
   `CREATE TABLE "Store" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL REFERENCES "Company"("id"),"name" TEXT NOT NULL,"active" BOOLEAN NOT NULL DEFAULT true,UNIQUE("id","companyId"))`,
   `CREATE TABLE "StorePaidModule" ("storeId" TEXT,"companyId" TEXT,"moduleKey" TEXT,"active" BOOLEAN,"startsAt" TIMESTAMPTZ,"endsAt" TIMESTAMPTZ)`,
   `CREATE TABLE "User" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL REFERENCES "Company"("id"),"email" TEXT UNIQUE NOT NULL,"fullName" TEXT NOT NULL,"role" "UserRole" NOT NULL,"passwordHash" TEXT NOT NULL,"mustChangePassword" BOOLEAN NOT NULL DEFAULT false,"sessionVersion" INTEGER NOT NULL DEFAULT 0,"totpSecret" TEXT,"totpEnabled" BOOLEAN NOT NULL DEFAULT false,"totpRecoveryCodes" TEXT,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE("id","companyId"))`,
   `CREATE TABLE "UserSession" ("id" TEXT PRIMARY KEY,"userId" TEXT NOT NULL REFERENCES "User"("id"),"deviceName" TEXT,"userAgent" TEXT,"ipAddress" TEXT,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"lastSeenAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"expiresAt" TIMESTAMPTZ NOT NULL,"revokedAt" TIMESTAMPTZ)`,
   `CREATE TABLE "BackofficeStaffAccount" ("userId" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"username" TEXT UNIQUE NOT NULL CHECK ("username" ~ '^[a-z0-9][a-z0-9._-]{2,79}$'),"pinHash" TEXT NOT NULL,"active" BOOLEAN NOT NULL DEFAULT true,"revision" INTEGER NOT NULL DEFAULT 1,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE("userId","companyId"))`,
   `CREATE TABLE "BackofficeStaffGrant" ("userId" TEXT NOT NULL,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"profile" TEXT NOT NULL CHECK ("profile" IN ('MANAGER','STOCKTAKER','AUDITOR')),"capabilities" JSONB NOT NULL,"active" BOOLEAN NOT NULL DEFAULT true,"revision" INTEGER NOT NULL DEFAULT 1,"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY("userId","storeId"))`,
  ])await db.$executeRawUnsafe(sql);
  await db.$executeRaw`INSERT INTO "Company" ("id","name") VALUES ('A','A'),('B','B')`;
  await db.$executeRaw`INSERT INTO "Store" ("id","companyId","name") VALUES ('A1','A','A1'),('A2','A','A2'),('B1','B','B1')`;
  await db.$executeRaw`INSERT INTO "CompanyModule" ("id","companyId","moduleKey") SELECT 'A-'||key,'A',key FROM unnest(ARRAY['CORE','INVENTORY','CASH_CONTROL','STORE_MODE','DOCUMENTS','AI_READER','STORE_CHAT']) AS key`;
  await db.$executeRaw`INSERT INTO "User" ("id","companyId","email","fullName","role","passwordHash") VALUES ('owner','A','owner@isolated.invalid','Owner','OWNER','unused'),('old','A','old@isolated.invalid','Old staff','EMPLOYEE','unused')`;
  await db.$executeRaw`INSERT INTO "UserSession" ("id","userId","expiresAt") VALUES ('owner-session','owner',NOW()+INTERVAL '1 hour')`;
  await db.$executeRaw`INSERT INTO "BackofficeStaffAccount" ("userId","companyId","username","pinHash") VALUES ('old','A','old.username','old-hash')`;
  await db.$executeRaw`INSERT INTO "BackofficeStaffGrant" ("userId","companyId","storeId","profile","capabilities") VALUES ('old','A','A1','AUDITOR','["cash.read"]'::jsonb)`;
  await ensureBackofficeStaffSchema(db);
  await db.$transaction(tx=>upgradeBackofficePartnerSchema(tx));
  assert.equal((await db.$queryRaw`SELECT "username","pinHash" FROM "BackofficeStaffAccount" WHERE "userId"='old'`)[0].pinHash,'old-hash');
  assert.equal((await db.$queryRaw`SELECT "profile" FROM "BackofficeStaffGrant" WHERE "userId"='old'`)[0].profile,'AUDITOR');
  const owner={id:'owner',companyId:'A',role:'OWNER',platformRole:'OWNER',tokenType:'BACKOFFICE_USER',sessionId:'owner-session',sessionVersion:0};
  const input={username:'partner@isolated.invalid',fullName:'Synthetic Partner',password:'isolated-partner-password',grants:[{storeId:'A1',profile:'PARTNER',capabilities:[...partnerCapabilities]}]};
  const created=await createStaffAccount(db,owner,input);
  const stored=(await db.$queryRaw`SELECT a."pinHash",u."passwordHash",u."role" FROM "BackofficeStaffAccount" a JOIN "User" u ON u."id"=a."userId" WHERE a."userId"=${created.id}`)[0];
  assert.equal(stored.role,'EMPLOYEE');assert.notEqual(stored.passwordHash,input.password);assert.ok(stored.pinHash.startsWith('$2'));
  let issued=0;
  const issue=async()=>{issued++;return {issued:true}};
  assert.equal((await verifyStaffLogin(db,{username:input.username,password:'wrong-password'},'isolated-ip','isolated-hmac',issue)).ok,false);
  assert.equal(issued,0);
  await verifyStaffLogin(db,{username:input.username,password:input.password},'isolated-ip','isolated-hmac',issue);assert.equal(issued,1);
  await db.$executeRaw`INSERT INTO "UserSession" ("id","userId","expiresAt") VALUES ('partner-session',${created.id},NOW()+INTERVAL '1 hour')`;
  const user={id:created.id,companyId:'A',role:'EMPLOYEE',tokenType:'BACKOFFICE_USER',staffAccess:true,sessionId:'partner-session',sessionVersion:0};
  await requireStaffGrant(db,user,'A1','cash.read');
  await assert.rejects(updateStaffAccount(db,owner,'old',{expectedRevision:1,active:true,grants:input.grants}),{code:'STAFF_PARTNER_NEW_IDENTITY'});
  await db.$executeRawUnsafe(`ALTER TABLE "BackofficeStaffAccount" ADD COLUMN "companyCapabilities" JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await db.$executeRaw`UPDATE "BackofficeStaffAccount" SET "companyCapabilities"='["products.read"]'::jsonb WHERE "userId"=${created.id}`;
  await assert.rejects(requireStaffCompanyGrant(db,user,'products.read'),{code:'STAFF_PARTNER_STORE_ONLY'});
  await assert.rejects(updateStaffAccount(db,owner,created.id,{expectedRevision:1,active:true,grants:input.grants}),{code:'STAFF_PARTNER_STORE_ONLY'});
  await db.$executeRaw`UPDATE "BackofficeStaffAccount" SET "companyCapabilities"='[]'::jsonb WHERE "userId"=${created.id}`;

  for(const [actor,store,cap] of [[user,'A2','cash.read'],[user,'B1','cash.read'],[{...user,companyId:'B'},'B1','cash.read'],[user,'A1','payments.cash'],[user,'A1','products.edit']])await assert.rejects(requireStaffGrant(db,actor,store,cap));
  for(const policy of [ ['cash.read','mws:pos-permission-ceiling:v1','mws:pos-permission-ceiling:v1:cash'],['cash.read','mws:backoffice-read-ceiling:v1','mws:backoffice-read-ceiling:v1:products.read'] ]){
    await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"=${JSON.stringify(policy)}::jsonb WHERE "userId"=${created.id}`;
    await requireStaffGrant(db,user,'A1','cash.read');
    await assert.rejects(requireStaffGrant(db,user,'A1','operator-profiles.manage-permissions'),{code:'STAFF_ACCESS_DENIED'});
    await assert.rejects(requireStaffGrant(db,user,'A1','staff-grants.manage-reads'),{code:'STAFF_ACCESS_DENIED'});
  }
  await db.$executeRawUnsafe(`CREATE TABLE "PartnerWriteFixture" ("companyId" TEXT,"storeId" TEXT PRIMARY KEY,"value" INTEGER NOT NULL DEFAULT 0)`);
  await db.$executeRaw`INSERT INTO "PartnerWriteFixture" ("companyId","storeId") VALUES ('A','A1'),('A','A2'),('B','B1')`;
  const app=express();app.use(express.json());let businessEntries=0,currentActor=user;
  app.use(async(req,res,next)=>{try{req.user={...currentActor};await enforceBackofficeStaff(db,req,res);next()}catch(error){next(error)}});
  app.patch('/api/owner-products/p/card',async(req,res,next)=>{try{
    await db.$transaction(async tx=>{await requireStaffAction(tx,req,req.user.storeId,'products.edit');businessEntries++;await tx.$executeRaw`UPDATE "PartnerWriteFixture" SET "value"="value"+1 WHERE "companyId"=${req.user.companyId} AND "storeId"=${req.user.storeId}`});res.json({ok:true});
  }catch(error){next(error)}});
  app.use((error,_req,res,_next)=>res.status(error.status||500).json({code:error.code||'ERROR'}));
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const request=async(storeId='A1',body={})=>fetch(`http://127.0.0.1:${server.address().port}/api/owner-products/p/card`,{method:'PATCH',headers:{'content-type':'application/json','x-backoffice-store-id':storeId},body:JSON.stringify(body)});
  const totals=()=>db.$queryRaw`SELECT "storeId","value" FROM "PartnerWriteFixture" ORDER BY "storeId"`;
  try{
    await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"='["products.read"]'::jsonb WHERE "userId"=${created.id}`;
    assert.equal((await request()).status,403);assert.equal(businessEntries,0);
    await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"='["products.read","products.edit"]'::jsonb WHERE "userId"=${created.id}`;
    assert.equal((await request()).status,200);assert.equal(businessEntries,1);
    const after=await totals();assert.deepEqual(after,[{storeId:'A1',value:1},{storeId:'A2',value:0},{storeId:'B1',value:0}]);
    for(const store of ['A2','B1'])assert.equal((await request(store)).status,403);
    assert.equal((await request('A1',{storeId:'A2'})).status,403);
    currentActor={...user,companyId:'B'};assert.equal((await request('B1')).status,401);currentActor=user;
    await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"='["products.read"]'::jsonb WHERE "userId"=${created.id}`;
    assert.equal((await request()).status,403);assert.equal(businessEntries,1);assert.deepEqual(await totals(),after);
  }finally{server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve))}
  // Explicitly persisted capabilities authorize actions; the profile is not a ceiling.
  await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"='["payments.read","payments.cash"]'::jsonb WHERE "userId"=${created.id}`;
  await assert.rejects(requireStaffGrant(db,user,'A1','payments.cash'),{code:'STAFF_ACCESS_DENIED'});
  await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"='["payments.read","sales.read","payments.cash"]'::jsonb WHERE "userId"=${created.id}`;
  await requireStaffGrant(db,user,'A1','payments.cash');
  await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"='["cash.read"]'::jsonb,"active"=false WHERE "userId"=${created.id}`;
  await assert.rejects(requireStaffGrant(db,user,'A1','cash.read'),{code:'STAFF_ACCESS_DENIED'});
  await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "active"=true WHERE "userId"=${created.id}`;
  await db.$executeRaw`UPDATE "UserSession" SET "revokedAt"=NOW() WHERE "id"='partner-session'`;
  await assert.rejects(requireStaffGrant(db,user,'A1','cash.read'),{code:'STAFF_SESSION_INVALID'});
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
