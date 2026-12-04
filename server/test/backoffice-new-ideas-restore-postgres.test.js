import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {PrismaClient} from '@prisma/client';
import {parse} from '@babel/parser';
import {ensureBackofficeStaffSchema} from '../src/backoffice-staff-bootstrap.js';
import {ensureDispatchExchangeSchema} from '../src/services/dispatch-exchange.js';
import {partnerCapabilities} from '../../shared/backoffice-partner.mjs';

// This is an ordinary full PostgreSQL archive roundtrip of synthetic data. It
// grants no lifecycle/COMPANY profile authority and does not change manifests.
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['postgres:','postgresql:'].includes(u.protocol)&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&!u.search&&!u.hash&&/^\/[^/]*test[^/]*$/i.test(decodeURIComponent(u.pathname))}catch{return false}};
const execute=promisify(execFile),quote=value=>'"'+value.replaceAll('"','""')+'"';
const tables=['Company','User','Store','Product','StoreProduct','BackofficeStaffAccount','BackofficeStaffGrant','BackofficeStaffAudit','BackofficeStaffLoginGuard','DispatchNote','DispatchNoteLine','DispatchExchangeLink','DispatchStockPosting'];
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function snapshot(db){
 const rows={};for(const table of tables)rows[table]=await db.$queryRawUnsafe(`SELECT row_to_json(t)::text AS row FROM ${quote(table)} t ORDER BY row_to_json(t)::text`);
 const constraints=await db.$queryRaw`SELECT t.relname AS "table",c.conname AS name,c.contype::text AS kind,c.convalidated AS validated,c.condeferrable AS deferrable,c.condeferred AS deferred,pg_get_constraintdef(c.oid,true) AS definition FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND t.relname=ANY(${tables}::text[]) ORDER BY t.relname,c.conname`;
 const columns=await db.$queryRaw`SELECT table_name,column_name,ordinal_position,data_type,is_nullable,column_default,character_maximum_length,numeric_precision,numeric_scale,datetime_precision,is_identity,is_generated FROM information_schema.columns WHERE table_schema='public' AND table_name=ANY(${tables}::text[]) ORDER BY table_name,ordinal_position`;
 const indexes=await db.$queryRaw`SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename=ANY(${tables}::text[]) ORDER BY tablename,indexname`;
 return {rows,constraints,columns,indexes};
}
async function dispatchBase(db){
 const source=await readFile(new URL('../src/extended-modules-bootstrap.js',import.meta.url),'utf8'),statements=[];
 const walk=node=>{if(!node||typeof node!=='object')return;if(node.type==='TemplateLiteral'&&node.expressions.length===0){const sql=node.quasis[0].value.cooked;if(/^CREATE TABLE IF NOT EXISTS "DispatchNote(?:Line)?" \(/.test(sql))statements.push(sql)}for(const value of Object.values(node)){if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value)}};
 walk(parse(source,{sourceType:'module'}));assert.equal(statements.length,2,'Use the two canonical existing Dispatch CREATE statements');
 for(const sql of statements)await db.$executeRawUnsafe(sql);
 await ensureDispatchExchangeSchema(db);
}
function pgEnvironment(url,database){return {...process.env,PGHOST:url.hostname,PGPORT:url.port||'5432',PGUSER:decodeURIComponent(url.username),PGPASSWORD:decodeURIComponent(url.password),PGDATABASE:database,PGCONNECT_TIMEOUT:'10'};}
async function pgCommand(binary,args,env){
 // A process failure reports the command/category only, never URL, password,
 // source rows, archive contents or raw PostgreSQL diagnostic text.
 try{return await execute(binary,args,{env,timeout:30000,maxBuffer:1024*1024})}catch(error){throw new Error(`Synthetic PostgreSQL ${binary===process.env.PG_RESTORE_BIN||binary==='pg_restore'?'restore':'archive'} command failed (${error.code||'PROCESS_ERROR'}).`)}
}

test('native pg_dump/pg_restore preserves PARTNER email, legacy staff and exact dispatch schema/data/constraints',{skip:!isolated(),timeout:120000},async()=>{
 const url=new URL(process.env.DATABASE_URL),admin=new PrismaClient(),suffix=randomBytes(8).toString('hex'),sourceName=`mws_retail_source_${suffix}_test`,targetName=`mws_retail_restore_${suffix}_test`,directory=await mkdtemp(join(tmpdir(),'mws-retail-restore-'));
 const dump=process.env.PG_DUMP_BIN||'pg_dump',restore=process.env.PG_RESTORE_BIN||'pg_restore',clients=[],created=[];
 const connect=name=>{const target=new URL(url);target.pathname='/'+name;const db=new PrismaClient({datasourceUrl:target.href});clients.push(db);return db;};
 try{
  // Refuse an unavailable/mismatched client before creating the two test DBs.
  const env=pgEnvironment(url,url.pathname.slice(1)),versions=await Promise.all([pgCommand(dump,['--version'],env),pgCommand(restore,['--version'],env)]);
  const major=versions.map(row=>Number(row.stdout.match(/\b(\d+)(?:\.\d+)?(?:\s|$)/)?.[1]));
  const [server]=await admin.$queryRaw`SELECT current_setting('server_version_num') AS version`;
  assert.ok(major.every(Number.isFinite)&&major[0]===major[1]&&major[0]>=Math.floor(Number(server.version)/10000),'Use compatible native dump/restore clients');
  for(const name of [sourceName,targetName]){await admin.$executeRawUnsafe(`CREATE DATABASE ${quote(name)}`);created.push(name);}
  const source=connect(sourceName),target=connect(targetName);
  for(const sql of [
   'CREATE TABLE "Company"("id" text primary key,"name" text not null)',
   'CREATE TABLE "User"("id" text primary key,"companyId" text not null REFERENCES "Company"("id"),"email" text not null unique,"passwordHash" text not null)',
   'CREATE TABLE "Store"("id" text primary key,"companyId" text not null REFERENCES "Company"("id"),"name" text not null)',
   'CREATE TABLE "Product"("id" text primary key,"companyId" text not null REFERENCES "Company"("id"),"name" text not null)',
   'CREATE TABLE "StoreProduct"("id" text primary key,"storeId" text not null REFERENCES "Store"("id"),"productId" text not null REFERENCES "Product"("id"),"currentStock" numeric(22,8) not null)'
  ])await source.$executeRawUnsafe(sql);
  await ensureBackofficeStaffSchema(source);
  // All three proposed COMPANY target profiles share this optional account
  // column. Its presence here is only data/schema coverage, not profile approval.
  await source.$executeRawUnsafe('ALTER TABLE "BackofficeStaffAccount" ADD COLUMN "companyCapabilities" JSONB NOT NULL DEFAULT \'[]\'::jsonb');
  await dispatchBase(source);
  await source.$executeRaw`INSERT INTO "Company"("id","name") VALUES ('company','Synthetic Retail')`;
  await source.$executeRaw`INSERT INTO "User"("id","companyId","email","passwordHash") VALUES ('old','company','old@isolated.invalid','synthetic-old-hash'),('partner','company','partner@isolated.invalid','synthetic-partner-hash')`;
  await source.$executeRaw`INSERT INTO "Store"("id","companyId","name") VALUES ('store','company','Synthetic Store')`;
  await source.$executeRaw`INSERT INTO "Product"("id","companyId","name") VALUES ('product','company','Synthetic product')`;
  await source.$executeRaw`INSERT INTO "StoreProduct"("id","storeId","productId","currentStock") VALUES ('stock','store','product',12345678901234.12345678)`;
  await source.$executeRaw`INSERT INTO "BackofficeStaffAccount"("userId","companyId","username","pinHash") VALUES ('old','company','old.username','synthetic-old-pin'),('partner','company','partner@isolated.invalid','synthetic-partner-pin')`;
  await source.$executeRaw`INSERT INTO "BackofficeStaffGrant"("userId","companyId","storeId","profile","capabilities") VALUES ('old','company','store','AUDITOR','["cash.read"]'::jsonb),('partner','company','store','PARTNER',${JSON.stringify(partnerCapabilities)}::jsonb)`;
  await source.$executeRaw`INSERT INTO "DispatchNote"("id","companyId","storeId","documentNumber","recipientName","destinationAddress","createdByUserId","supplierId","status") VALUES ('note','company','store','SYNTHETIC-DA-1','Synthetic Supplier','Synthetic address','old','supplier','FINAL')`;
  await source.$executeRaw`INSERT INTO "DispatchNoteLine"("id","dispatchNoteId","productId","description","quantity") VALUES ('outgoing','note','product','Synthetic return',2.125)`;
  await source.$executeRaw`INSERT INTO "DispatchExchangeLink"("noteId","orderId","lineId","companyId","storeId","reopenVersion","createdByUserId") VALUES ('note','synthetic-order','synthetic-zero-line','company','store',3,'old')`;
  await source.$executeRaw`INSERT INTO "DispatchStockPosting"("noteId","companyId","storeId","proofReference","createdByUserId") VALUES ('note','company','store','SYNTHETIC-PROVIDER-PROOF','old')`;
  const before=await snapshot(source),archive=join(directory,'synthetic.dump');
  await pgCommand(dump,['--dbname',sourceName,'--format=custom','--no-owner','--no-acl','--file',archive],pgEnvironment(url,sourceName));
  const bytes=await readFile(archive);assert.equal(bytes.subarray(0,5).toString(),'PGDMP');assert.ok(bytes.length>100);
  await pgCommand(restore,['--dbname',targetName,'--no-owner','--no-acl','--exit-on-error',archive],pgEnvironment(url,targetName));
  const restored=await snapshot(target);assert.deepEqual(restored,before);assert.equal(digest(restored),digest(before));
  const rows=await target.$queryRaw`SELECT a."username",a."pinHash",g."profile",g."capabilities" FROM "BackofficeStaffAccount" a JOIN "BackofficeStaffGrant" g ON g."userId"=a."userId" AND g."companyId"=a."companyId" ORDER BY a."userId"`;
  assert.equal(rows[0].username,'old.username');assert.equal(rows[0].profile,'AUDITOR');assert.equal(rows[1].username,'partner@isolated.invalid');assert.equal(rows[1].profile,'PARTNER');assert.deepEqual(rows[1].capabilities,[...partnerCapabilities]);
  assert.equal((await target.$queryRaw`SELECT "currentStock"::text AS stock FROM "StoreProduct"`)[0].stock,'12345678901234.12345678');
  assert.equal((await target.$queryRaw`SELECT "supplierId" FROM "DispatchNote"`)[0].supplierId,'supplier');
  assert.equal((await target.$queryRaw`SELECT "proofReference" FROM "DispatchStockPosting"`)[0].proofReference,'SYNTHETIC-PROVIDER-PROOF');
  for(const query of [
   ()=>target.$executeRaw`UPDATE "BackofficeStaffAccount" SET "username"='UPPER@isolated.invalid' WHERE "userId"='partner'`,
   ()=>target.$executeRaw`UPDATE "BackofficeStaffGrant" SET "profile"='SUPER_ADMIN' WHERE "userId"='partner'`,
   ()=>target.$executeRaw`UPDATE "DispatchExchangeLink" SET "noteId"='missing-note'`,
   ()=>target.$executeRaw`UPDATE "DispatchStockPosting" SET "noteId"='missing-note'`,
   ()=>target.$executeRaw`INSERT INTO "DispatchExchangeLink"("noteId","orderId","lineId","companyId","storeId","reopenVersion","createdByUserId") VALUES ('note','different-order','synthetic-zero-line','company','store',3,'old')`
  ])await assert.rejects(query,'Restored CHECK/FK/unique guards must still reject invalid rows');
  await ensureBackofficeStaffSchema(target);await ensureDispatchExchangeSchema(target);
  assert.deepEqual(await snapshot(target),before,'Canonical bootstrap stays idempotent after actual restore');
 }finally{
  for(const db of clients)await db.$disconnect();
  for(const name of created.reverse())await admin.$executeRawUnsafe(`DROP DATABASE ${quote(name)}`);
  await admin.$disconnect();await rm(directory,{recursive:true,force:true});
 }
});
