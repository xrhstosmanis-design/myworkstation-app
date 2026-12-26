import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('a new store prints only from its own confirmed register departments',{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client'),{readRbsDepartments,saveRbsDepartments,confirmedRbsDepartments}=await import('../src/services/rbs-store-departments.js');
 const {ensureRbsInstallationSettings}=await import('../src/services/rbs-installation-settings.js'),{resolveRbsCapDriverFiscalProfile}=await import('../src/rbs-capdriver-v1.js');
 const schema='rbsdep_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
 const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}});
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  for(const statement of [
   `CREATE TABLE "Store" ("id" text PRIMARY KEY,"companyId" text,"name" text)`,
   `CREATE TABLE "Product" ("id" text PRIMARY KEY,"companyId" text,"vatDepartmentId" text,"vatRate" numeric(5,2),"active" boolean DEFAULT true)`,
   `CREATE TABLE "ManagementVatDepartment" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"legacyVatCode" text,"cashRegisterDepartment" integer,"description" text NOT NULL,"vatRate" numeric(6,3) NOT NULL DEFAULT 0,"commerce" boolean NOT NULL DEFAULT true,"active" boolean NOT NULL DEFAULT true,"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
   `INSERT INTO "Store" VALUES('s','c','Νέο'),('s2','c','Δεύτερο'),('x','other','Ξένο')`,
   `INSERT INTO "ManagementVatDepartment" ("id","companyId","legacyVatCode","description","vatRate") VALUES('a','c','1','ΕΙΔΗ 13',13),('b','c',NULL,'ΕΙΔΗ 24',24),('z','other',NULL,'ΞΕΝΟ',13)`,
   `INSERT INTO "Product" ("id","companyId","vatDepartmentId","vatRate") VALUES('p1','c','a',13),('p2','c','b',24),('p3','c','b',13),('p4','c',NULL,13)`
  ])await db.$executeRawUnsafe(statement);
  const at={companyId:'c',storeId:'s'},read=settings=>readRbsDepartments(db,{...at,settings});
  let view=await read(null);
  assert.deepEqual(view.rows.map(r=>[r.id,r.number,r.vatRate,r.confirmed,r.products,r.otherVat]),[['a',null,13,false,1,0],['b',null,24,false,2,1]]);
  assert.equal(view.fixed,false);assert.equal(view.confirmed,false);assert.equal(view.productsWithoutDepartment,1);
  await assert.rejects(confirmedRbsDepartments(db,{...at,storeCompanyId:'c',settings:null}),/Ρυθμίσεις RBS/);
  await ensureRbsInstallationSettings(db);
  const row=(id,number,vatRate)=>({id,number,vatRate}),good=[row('a',1,13),row('b',2,24)];
  const save=(departments,store='s')=>db.$transaction(async tx=>{
   await saveRbsDepartments(tx,{companyId:'c',storeId:store,departments});
   return (await tx.$queryRaw`INSERT INTO "StoreRbsInstallationSettings" ("companyId","storeId","terminalPos","fiscalDeviceCode","storeEftposCode","cashCode","cardCode","workFolder","confirmedBy") VALUES('c',${store},'POS','F','E','1','2','C:\\capture','u') ON CONFLICT ("companyId","storeId","terminalPos") DO UPDATE SET "confirmedAt"=NOW() RETURNING *`)[0];
  });
  for(const [departments,message] of [
   [undefined,/invalid|Επιβεβαίωσε/i],[{confirmed:false,rows:good},/Επιβεβαίωσε/],[{confirmed:true,rows:[good[0]]},/άλλαξαν στο μεταξύ/],
   [{confirmed:true,rows:[row('a',1,24),good[1]]},/άλλαξαν στο μεταξύ/],[{confirmed:true,rows:[...good,row('z',3,13)]},/άλλαξαν στο μεταξύ/],
   [{confirmed:true,rows:[good[0],row('b',null,24)]},/2 είδη/],[{confirmed:true,rows:[good[0],row('b',1,24)]},/δύο φορές/],
   [{confirmed:true,rows:good,added:[{number:2,name:'ΚΑΡΤΕΣ',vatRate:0}]},/δύο φορές/],[{confirmed:true,rows:[row('a',100,13),good[1]]},/./]
  ])await assert.rejects(save(departments),message);
  assert.deepEqual((await read(null)).rows.map(r=>r.number),[null,null],'a refused save changes nothing');
  const settings=await save({confirmed:true,rows:good,added:[{number:3,name:'ΚΑΡΤΕΣ',vatRate:0}]});
  view=await read(settings);assert.equal(view.confirmed,true);assert.deepEqual(view.rows.map(r=>[r.number,r.vatRate,r.confirmed]),[[1,13,true],[2,24,true],[3,0,true]]);
  const line=async(department,vatRate,current=settings)=>resolveRbsCapDriverFiscalProfile({...at,storeCompanyId:'c',vatCode:'1',department,vatRate,confirmedDepartments:await confirmedRbsDepartments(db,{...at,storeCompanyId:'c',settings:current})});
  assert.deepEqual(await line('1',13),{department:1,vatRate:13});assert.deepEqual(await line('3',0),{department:3,vatRate:0});
  for(const wrong of [['1',24],['4',13],['3',null],['3','']])await assert.rejects(line(...wrong),/δεν υπάρχει στα τμήματα/);
  // A later fiscal change closes only that department until it is confirmed again.
  await db.$executeRawUnsafe(`UPDATE "ManagementVatDepartment" SET "cashRegisterDepartment"=5,"updatedAt"=clock_timestamp()+interval '1 second' WHERE "id"='b'`);
  await assert.rejects(line('5',24),/άλλαξε μετά την επιβεβαίωση/);await assert.rejects(line('2',24),/δεν υπάρχει/);assert.deepEqual(await line('1',13),{department:1,vatRate:13});
  assert.equal((await read(settings)).confirmed,false);
  await db.$executeRawUnsafe(`UPDATE "ManagementVatDepartment" SET "updatedAt"="updatedAt"-interval '2 seconds' WHERE "id"='b'`);
  const rows=(await read(settings)).rows.map(({id,number,vatRate})=>({id,number,vatRate})),again=await save({confirmed:true,rows});
  assert.deepEqual(await line('5',24,again),{department:5,vatRate:24});
  // The second store of the same company may confirm, but not renumber what the first one prints with.
  assert.equal((await readRbsDepartments(db,{companyId:'c',storeId:'s2',settings:null})).sharedWith,'Νέο');
  await assert.rejects(save({confirmed:true,rows:rows.map(r=>r.id==='a'?{...r,number:9}:r)},'s2'),/κοινά με το κατάστημα «Νέο»/);
  await save({confirmed:true,rows},'s2');
  assert.deepEqual(await db.$queryRawUnsafe(`SELECT "cashRegisterDepartment" AS n FROM "ManagementVatDepartment" WHERE "id"='z'`),[{n:null}],'another company is untouched');
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
