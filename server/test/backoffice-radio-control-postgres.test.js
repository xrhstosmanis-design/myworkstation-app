import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {ensureBackofficeStaffSchema} from '../src/backoffice-staff-bootstrap.js';
import {upgradeBackofficePartnerSchema} from '../src/backoffice-partner-bootstrap.js';
import {staffRadioControl} from '../src/services/backoffice-radio-control.js';
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&['/mws_v2_test','/myworkstation_test'].includes(u.pathname)}catch{return false}};
test('native delegated radio changes only selected store and rejects revoked, foreign and inactive access',{skip:!isolated(),timeout:90000},async()=>{
 const schema='radio_'+crypto.randomBytes(8).toString('hex'),admin=new PrismaClient(),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()});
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

  await db.$executeRaw`INSERT INTO "CompanyModule" ("id","companyId","moduleKey") VALUES ('radio-A','A','ONLINE_RADIO')`;
  await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "profile"='PARTNER',"capabilities"='["radio.read","radio.control"]'::jsonb WHERE "userId"='old'`;
  await db.$executeRaw`INSERT INTO "UserSession" ("id","userId","expiresAt") VALUES ('radio-session','old',NOW()+INTERVAL '1 hour')`;
  await db.$executeRawUnsafe(`CREATE TABLE "OnlineRadioStation" ("id" TEXT PRIMARY KEY,"name" TEXT NOT NULL,"streamUrl" TEXT NOT NULL,"active" BOOLEAN DEFAULT TRUE,"sortOrder" INT DEFAULT 0)`);
  await db.$executeRawUnsafe(`CREATE TABLE "StoreOnlineRadioConfig" ("storeId" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"enabled" BOOLEAN DEFAULT FALSE,"allowedStationIds" JSONB DEFAULT '[]')`);
  await db.$executeRawUnsafe(`CREATE TABLE "PosOnlineRadioState" ("companyId" TEXT,"storeId" TEXT,"terminalPos" TEXT,"stationId" TEXT,"volume" NUMERIC(5,4),"updatedAt" TIMESTAMPTZ DEFAULT NOW(),PRIMARY KEY("companyId","storeId","terminalPos"))`);
  await db.$executeRaw`INSERT INTO "StorePaidModule" ("companyId","storeId","moduleKey","active") VALUES ('A','A1','ONLINE_RADIO',true)`;
  await db.$executeRaw`INSERT INTO "OnlineRadioStation" ("id","name","streamUrl") VALUES ('allowed','Allowed','https://radio.invalid/allowed'),('other','Other','https://radio.invalid/other')`;
  await db.$executeRaw`INSERT INTO "StoreOnlineRadioConfig" ("companyId","storeId","enabled","allowedStationIds") VALUES ('A','A1',true,'["allowed"]')`;
  await db.$executeRaw`INSERT INTO "PosOnlineRadioState" ("companyId","storeId","terminalPos","stationId","volume") VALUES ('A','A1','MAIN','allowed',0.4),('A','A2','MAIN','other',0.8),('B','B1','MAIN','other',0.9)`;
  const req={user:{id:'old',companyId:'A',storeId:'A1',role:'EMPLOYEE',tokenType:'BACKOFFICE_USER',staffAccess:true,sessionId:'radio-session',sessionVersion:0},staffGrant:{capability:'radio.control'}};
  const controls=await db.$queryRaw`SELECT * FROM "PosOnlineRadioState" WHERE "storeId"!='A1' ORDER BY "storeId"`;
  const result=await staffRadioControl(db,req,'A1');assert.deepEqual(result.stations.map(s=>s.id),['allowed']);assert.equal(result.availableStations,undefined);
  await staffRadioControl(db,req,'A1',{stationId:'allowed',volume:.25});
  assert.equal(Number((await db.$queryRaw`SELECT "volume" FROM "PosOnlineRadioState" WHERE "storeId"='A1'`)[0].volume),.25);
  await assert.rejects(staffRadioControl(db,req,'A1',{stationId:'other',volume:.75}),e=>e.status===403);
  await assert.rejects(staffRadioControl(db,req,'B1'),e=>e.status===403);
  await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"='["radio.read"]'::jsonb WHERE "userId"='old'`;
  await assert.rejects(staffRadioControl(db,req,'A1',{stationId:'allowed',volume:.75}),e=>e.status===403);
  await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"='["radio.read","radio.control"]'::jsonb WHERE "userId"='old'`;
  await db.$executeRaw`UPDATE "StorePaidModule" SET "active"=false WHERE "storeId"='A1'`;
  await assert.rejects(staffRadioControl(db,req,'A1',{stationId:'allowed',volume:.75}),e=>e.status===403);
  await db.$executeRaw`UPDATE "StorePaidModule" SET "active"=true WHERE "storeId"='A1'`;
  await db.$executeRaw`UPDATE "UserSession" SET "revokedAt"=NOW() WHERE "id"='radio-session'`;
  await assert.rejects(staffRadioControl(db,req,'A1',{stationId:'allowed',volume:.75}),e=>e.status===401);
  assert.deepEqual(await db.$queryRaw`SELECT * FROM "PosOnlineRadioState" WHERE "storeId"!='A1' ORDER BY "storeId"`,controls);
  assert.equal(Number((await db.$queryRaw`SELECT "volume" FROM "PosOnlineRadioState" WHERE "storeId"='A1'`)[0].volume),.25);
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
