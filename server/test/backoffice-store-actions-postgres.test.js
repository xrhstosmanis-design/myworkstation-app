import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import express from 'express';
import {z} from 'zod';
import {enforceBackofficeStaff,requireStaffAction,requireStaffGrant,staffError} from '../src/services/backoffice-staff-access.js';
import {ensureStoreBakingSchema,recordBaking,readBakingPolicy,readStoreBakingState} from '../src/store-baking.js';
import {sameProductBakingSchema,changeSameProductBakedStock} from '../src/store-baking-same-product.js';
import {staffRequestCapability,validStaffCapabilities,changeStaffCapability} from '../../shared/backoffice-staff.mjs';

test('store action catalogue has explicit read dependencies and no generic writer admission',()=>{
 for(const [cap,read] of [['baking.create','baking.read'],['handover.create','handover.read'],['handover.acknowledge','handover.read'],['radio.control','radio.read']]){
  assert.equal(validStaffCapabilities([cap]),false);assert.equal(validStaffCapabilities([read,cap]),true);
  assert.deepEqual(new Set(changeStaffCapability([],cap,true)),new Set([cap,read]));
 }
 assert.equal(staffRequestCapability('POST','/api/store-pos/stores/s/baking',{}),'baking.create');
 assert.equal(staffRequestCapability('POST','/api/commerce/handover',{}),'handover.create');
 assert.equal(staffRequestCapability('POST','/api/commerce/handover/h/ack',{}),'handover.acknowledge');
 assert.equal(validStaffCapabilities(['supplier-returns.manage']),false);
 assert.equal(validStaffCapabilities(['supplier-returns.manage','invoices.read','products.read']),true);
 for(const [method,path]of [['GET','/api/logistics/store-pos/suppliers'],['GET','/api/logistics/store-pos/supplier-return-drafts'],['POST','/api/logistics/store-pos/supplier-return-drafts'],['GET','/api/logistics/store-pos/supplier-return-drafts/n'],['POST','/api/logistics/store-pos/supplier-return-drafts/n/finalize'],['GET','/api/logistics/store-pos/supplier-return-drafts/n/exchange'],['POST','/api/logistics/store-pos/supplier-return-drafts/n/exchange'],['POST','/api/logistics/store-pos/supplier-return-drafts/n/issue-with-stock']])assert.equal(staffRequestCapability(method,path,{}, {storeId:'s'}),'supplier-returns.manage');
 for(const [method,path]of [['GET','/api/logistics/dispatch-notes'],['POST','/api/logistics/dispatch-notes/n/exchange'],['POST','/api/logistics/provider-outbox/o/validate'],['DELETE','/api/logistics/store-pos/supplier-return-drafts/n'],['POST','/api/logistics/store-pos/supplier-return-drafts/n']])assert.equal(staffRequestCapability(method,path,{}),null);

 for(const [method,path] of [['DELETE','/api/commerce/handover/h'],['POST','/api/commerce/handover/h/attachment'],['POST','/api/store-pos/stores/s/baking/extra']])assert.equal(staffRequestCapability(method,path,{}),null);
});
const isolated=()=>{try{const url=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['127.0.0.1','localhost','postgres'].includes(url.hostname)&&/test/i.test(url.pathname)}catch{return false}};
test('native actual handover and baking routes honor explicit PARTNER writes, live revocation and selected-store stock',{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema='staff_actions_'+crypto.randomBytes(6).toString('hex'),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
 const db=new PrismaClient({datasourceUrl:url.toString()});let server;
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  const definitions={
   Company:'"id" text primary key,"name" text,"active" boolean,"licenseStatus" text,"subscriptionEndsAt" timestamptz',
   CompanyModule:'"id" text primary key,"companyId" text,"moduleKey" text,"active" boolean,"startsAt" timestamptz,"endsAt" timestamptz',
   Store:'"id" text primary key,"companyId" text,"name" text,"active" boolean',
   StorePaidModule:'"storeId" text,"companyId" text,"moduleKey" text,"active" boolean,"startsAt" timestamptz,"endsAt" timestamptz',
   User:'"id" text primary key,"companyId" text,"role" text,"fullName" text,"email" text,"mustChangePassword" boolean,"sessionVersion" integer',
   UserSession:'"id" text primary key,"userId" text,"revokedAt" timestamptz,"expiresAt" timestamptz',
   BackofficeStaffAccount:'"userId" text primary key,"companyId" text,"username" text,"active" boolean,"revision" integer',
   BackofficeStaffGrant:'"userId" text,"companyId" text,"storeId" text,"profile" text,"capabilities" jsonb,"active" boolean,"revision" integer',
   Product:'"id" text primary key,"companyId" text,"name" text,"sku" text,"vatRate" numeric default 13,"active" boolean,"trackStock" boolean',
   StoreProduct:'"storeId" text,"productId" text,"active" boolean,"currentStock" numeric,"updatedAt" timestamptz,primary key("storeId","productId")',
   StockMovement:'"id" text primary key,"storeId" text,"productId" text,"movementType" text,"quantity" numeric,"unitCost" numeric,"sourceType" text,"sourceId" text,"note" text,"createdByUserId" text,"idempotencyKey" text',
   ShiftHandover:'"id" text primary key,"storeId" text,"fromEmployeeId" text,"toEmployeeId" text,"priority" text,"message" text,"fromName" text,"attachmentData" text,"attachmentMimeType" text,"attachmentFilename" text,"attachmentChecksum" text,"status" text default \'OPEN\',"createdAt" timestamptz default now(),"acknowledgedAt" timestamptz,"acknowledgedById" text,"acknowledgedByName" text'
  };
  for(const [name,columns]of Object.entries(definitions))await db.$executeRawUnsafe(`CREATE TABLE "${name}"(${columns})`);
  await ensureStoreBakingSchema(db);
  await db.$executeRaw`INSERT INTO "Company" VALUES ('c','Synthetic',true,'ACTIVE',null)`;
  await db.$executeRaw`INSERT INTO "CompanyModule"("id","companyId","moduleKey","active") VALUES ('mode','c','STORE_MODE',true),('handover','c','SHIFT_HANDOVER',true)`;
  await db.$executeRaw`INSERT INTO "Store" VALUES ('s','c','Selected',true),('control','c','Control',true),('foreign','other','Foreign',true)`;
  await db.$executeRaw`INSERT INTO "User" VALUES ('staff','c','EMPLOYEE','Partner','partner@isolated.invalid',false,0)`;
  await db.$executeRaw`INSERT INTO "UserSession" VALUES ('session','staff',null,NOW()+INTERVAL '1 hour')`;
  await db.$executeRaw`INSERT INTO "BackofficeStaffAccount" VALUES ('staff','c','partner@isolated.invalid',true,1)`;
  await db.$executeRaw`INSERT INTO "BackofficeStaffGrant" VALUES ('staff','c','s','PARTNER','["baking.read","handover.read"]'::jsonb,true,1)`;
  await db.$executeRaw`INSERT INTO "Product"("id","companyId","name","sku","active","trackStock") VALUES ('raw','c','Raw','R',true,true),('baked','c','Baked','B',true,true)`;
  await db.$executeRaw`INSERT INTO "StoreProduct" VALUES ('s','raw',true,10,NOW()),('s','baked',true,0,NOW()),('control','raw',true,100,NOW())`;
  await db.$executeRaw`INSERT INTO "StoreBakingPolicy"("companyId","storeId","productId","sourceProductId","mode","updatedBy") VALUES ('c','s','baked','raw','BAKED','staff')`;
  await db.$executeRaw`INSERT INTO "ShiftHandover"("id","storeId","message") VALUES ('control-note','control','Do not acknowledge')`;
  const principal={id:'staff',companyId:'c',role:'EMPLOYEE',tokenType:'BACKOFFICE_USER',staffAccess:true,sessionId:'session',sessionVersion:0,fullName:'Partner'};
  const grants=async capabilities=>db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"=${JSON.stringify(capabilities)}::jsonb WHERE "userId"='staff'`;
  const all=['baking.read','baking.create','handover.read','handover.create','handover.acknowledge'];
  const app=express();app.use(express.json());app.use(async(req,res,next)=>{try{req.user={...principal};await enforceBackofficeStaff(db,req,res);if(req.get('x-revoke-after-auth'))await grants(['baking.read','handover.read']);next()}catch(error){next(error)}});
  const source=fs.readFileSync(new URL('../src/routes/commerce-v1.js',import.meta.url),'utf8'),start=source.indexOf('router.get("/handover",'),end=source.indexOf('\nrouter.get("/documents/inbox",',start),router=express.Router();
  const image=source.slice(source.indexOf('function imageAttachment('),source.indexOf('async function ownedStore('));
  new Function('router','requireCompanyModule','prisma','ownedStore','requireStaffGrant','requireStaffAction','staffError','z','id','crypto',image+source.slice(start,end))(router,()=> (_req,_res,next)=>next(),db,async(companyId,id)=>db.store.findFirst({where:{companyId,id},select:{id:true}}),requireStaffGrant,requireStaffAction,staffError,z,()=>crypto.randomUUID(),crypto);
  app.use('/api/commerce',router);
  const bakingSource=fs.readFileSync(new URL('../src/routes/store-baking.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export default router;','return router;');
  const bindings={Router:express.Router,prisma:db,auth:(_req,_res,next)=>next(),requireStaffGrant,requireStaffAction,staffError,ensureStoreBakingSchema,recordBaking,readBakingPolicy,readStoreBakingState,sameProductBakingSchema,changeSameProductBakedStock};
  app.use('/api/store-pos',new Function(...Object.keys(bindings),bakingSource)(...Object.values(bindings)));
  app.use((error,_req,res,_next)=>res.status(error.status||500).json({code:error.code,error:error.message}));
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const request=async(path,body={},extra={})=>{const response=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method:'POST',headers:{'content-type':'application/json','x-backoffice-store-id':'s',...extra},body:JSON.stringify(body)});return {status:response.status,body:await response.json()}};
  const handover={storeId:'s',message:'Synthetic handover'},baking={productId:'baked',sourceProductId:'raw',quantity:4,idempotencyKey:crypto.randomUUID()};
  assert.equal((await request('/api/commerce/handover',handover)).status,403);
  assert.equal((await request('/api/store-pos/stores/s/baking',baking)).status,403);
  await grants(all);
  assert.equal((await request('/api/commerce/handover',{...handover,storeId:'control'})).status,403);
  assert.equal((await request('/api/commerce/handover',{...handover,toEmployeeId:'other'})).status,400);
  const created=await request('/api/commerce/handover',handover);assert.equal(created.status,201,JSON.stringify(created));
  assert.equal((await request('/api/commerce/handover/control-note/ack')).status,404);
  assert.equal((await request(`/api/commerce/handover/${created.body.id}/ack`)).status,200);
  const [saved]=await db.$queryRaw`SELECT * FROM "ShiftHandover" WHERE "id"=${created.body.id}`;assert.equal(saved.acknowledgedById,'staff');assert.equal(saved.fromName,'Partner');
  const first=await request('/api/store-pos/stores/s/baking',baking);assert.equal(first.status,201,JSON.stringify(first));assert.equal((await request('/api/store-pos/stores/s/baking',baking)).status,200);
  const stock=()=>db.$queryRaw`SELECT "storeId","productId","currentStock" FROM "StoreProduct" ORDER BY "storeId","productId"`;
  const before=await stock();assert.deepEqual(before.map(row=>Number(row.currentStock)),[100,4,6]);
  assert.equal((await request('/api/store-pos/stores/control/baking',{...baking,idempotencyKey:crypto.randomUUID()})).status,403);
  assert.equal((await request('/api/store-pos/stores/s/baking',{...baking,idempotencyKey:crypto.randomUUID()},{'x-revoke-after-auth':'1'})).status,403);
  assert.deepEqual(await stock(),before);assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) AS n FROM "StockMovement"`)[0].n),2);
  await grants(all);await db.$executeRaw`UPDATE "CompanyModule" SET "active"=false WHERE "moduleKey"='SHIFT_HANDOVER'`;
  assert.equal((await request('/api/commerce/handover',handover)).status,403);
  assert.equal((await db.$queryRaw`SELECT "status" FROM "ShiftHandover" WHERE "id"='control-note'`)[0].status,'OPEN');
 }finally{if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
