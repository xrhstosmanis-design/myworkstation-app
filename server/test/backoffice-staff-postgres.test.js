import {assertSingleBarcode} from '../src/lib/product-barcode-codes.js';
import {staffInventoryAction} from '../src/services/backoffice-staff-inventory-actions.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {readFile} from 'node:fs/promises';
import express from 'express';
import jwt from 'jsonwebtoken';
import {z} from 'zod';
import {PrismaClient,Prisma} from '@prisma/client';
import {ensureBackofficeStaffSchema} from '../src/backoffice-staff-bootstrap.js';
import {assertAdvanceNotDuplicate} from '../src/lib/duplicate-payment-cancel.js';
import {assertPurchasesNotCancelled} from '../src/lib/cancelled-purchase-source.js';
import {enforceBackofficeStaff,requireStaffGrant,requireStaffAction,requireStaffOrderAction} from '../src/services/backoffice-staff-access.js';
import {createStaffAccount,updateStaffAccount,verifyStaffLogin} from '../src/services/backoffice-staff-accounts.js';
import {createBackofficeStaffRouter} from '../src/routes/backoffice-staff.js';
import {issueSession} from '../src/routes/auth.js';
import {assertCustomerDemoRuntimeClosed} from '../src/customer-demo-runtime.js';
import {finalizeInventoryStocktake} from '../src/lib/inventory-stocktake-finalize.js';
import {lockDraftInventoryStocktake} from '../src/lib/inventory-stocktake-draft.js';
import {inventoryStocktakeScopeAllowed,inventoryStoreScopeAllowed} from '../src/lib/inventory-stocktake-scope.js';
import {reviewedFreshStoreManifest} from '../src/services/store-lifecycle-manifest.js';
import {lifecyclePreview} from '../src/services/store-lifecycle-preview.js';
import {lifecycleStateHandler} from '../src/routes/store-lifecycle-state.js';
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&u.pathname==='/myworkstation_test'}catch{return false}};
test('native personal BackOffice identities, hashed PIN, scoped HTTP count, revocation and immutable audit',{skip:!isolated(),timeout:90000},async t=>{
  const schema='staff_'+crypto.randomBytes(8).toString('hex'),admin=new PrismaClient(),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const db=new PrismaClient({datasourceUrl:url.toString()}),oldSecret=process.env.JWT_SECRET;process.env.JWT_SECRET||='isolated-staff-only';let server;
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of [
      `CREATE TYPE "UserRole" AS ENUM ('SUPER_ADMIN','OWNER','ADMIN','MANAGER','EMPLOYEE')`,
      `CREATE TABLE "Company" ("id" TEXT PRIMARY KEY,"name" TEXT NOT NULL,"active" BOOLEAN NOT NULL DEFAULT true,"licenseStatus" TEXT NOT NULL DEFAULT 'ACTIVE',"subscriptionEndsAt" TIMESTAMPTZ)`,
      `CREATE TABLE "CompanyModule" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL REFERENCES "Company"("id"),"moduleKey" TEXT NOT NULL,"active" BOOLEAN NOT NULL DEFAULT true,"startsAt" TIMESTAMPTZ,"endsAt" TIMESTAMPTZ)`,
      `CREATE TABLE "Store" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL REFERENCES "Company"("id"),"name" TEXT NOT NULL,"active" BOOLEAN NOT NULL DEFAULT true)`,
      `CREATE TABLE "StorePaidModule" ("storeId" TEXT,"moduleKey" TEXT,"active" BOOLEAN,"startsAt" TIMESTAMPTZ,"endsAt" TIMESTAMPTZ)`,
      `CREATE TABLE "User" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL REFERENCES "Company"("id"),"email" TEXT UNIQUE NOT NULL,"fullName" TEXT NOT NULL,"role" "UserRole" NOT NULL,"passwordHash" TEXT NOT NULL,"mustChangePassword" BOOLEAN NOT NULL DEFAULT false,"sessionVersion" INTEGER NOT NULL DEFAULT 0,"totpSecret" TEXT,"totpEnabled" BOOLEAN NOT NULL DEFAULT false,"totpRecoveryCodes" TEXT,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
      `CREATE TABLE "UserSession" ("id" TEXT PRIMARY KEY,"userId" TEXT NOT NULL REFERENCES "User"("id"),"deviceName" TEXT,"userAgent" TEXT,"ipAddress" TEXT,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"lastSeenAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"expiresAt" TIMESTAMPTZ NOT NULL,"revokedAt" TIMESTAMPTZ)`,
      `CREATE TABLE "AuthAudit" ("id" TEXT PRIMARY KEY,"userId" TEXT,"email" TEXT NOT NULL,"event" TEXT NOT NULL,"success" BOOLEAN NOT NULL,"deviceName" TEXT,"userAgent" TEXT,"ipAddress" TEXT,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
      `CREATE TABLE "Stocktake" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"name" TEXT,"inventoryVersion" INTEGER DEFAULT 2,"status" TEXT DEFAULT 'DRAFT',"scopeType" TEXT DEFAULT 'FULL',"scopeJson" JSONB DEFAULT '{}',"liveDuringTrading" BOOLEAN DEFAULT false,"recountPolicy" TEXT DEFAULT 'NONE',"startedAt" TIMESTAMPTZ DEFAULT NOW(),"finalizedAt" TIMESTAMPTZ,"snapshotJson" JSONB)`,
      `CREATE TABLE "StocktakeLine" ("id" TEXT PRIMARY KEY,"stocktakeId" TEXT NOT NULL REFERENCES "Stocktake"("id"),"productId" TEXT NOT NULL,"expectedQuantity" NUMERIC DEFAULT 0,"countedQuantity" NUMERIC,"unitCost" NUMERIC DEFAULT 0,"zoneId" TEXT,"countVersion" INTEGER NOT NULL DEFAULT 0,"recountRequired" BOOLEAN DEFAULT false,"countedByUserId" TEXT REFERENCES "User"("id"),"countedAt" TIMESTAMPTZ,"countSource" TEXT,"updatedAt" TIMESTAMPTZ DEFAULT NOW())`,
      `CREATE TABLE "Product" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"name" TEXT,"sku" TEXT)`,
      `CREATE TABLE "ProductBarcode" ("productId" TEXT,"barcode" TEXT,"createdAt" TIMESTAMPTZ DEFAULT NOW())`,
      `CREATE TABLE "InventoryCountEvent" ("id" TEXT PRIMARY KEY,"companyId" TEXT,"storeId" TEXT,"stocktakeId" TEXT,"lineId" TEXT,"zoneId" TEXT,"eventType" TEXT,"previousQuantity" NUMERIC,"countedQuantity" NUMERIC,"expectedQuantity" NUMERIC,"actorId" TEXT,"actorName" TEXT,"deviceId" TEXT,"source" TEXT,"clientEventId" TEXT,"createdAt" TIMESTAMPTZ DEFAULT NOW())`,
      `CREATE TABLE "Sale" ("id" TEXT PRIMARY KEY,"amount" NUMERIC)`,
      `CREATE TABLE "StockMovement" ("id" TEXT PRIMARY KEY,"quantity" NUMERIC)`
    ])await db.$executeRawUnsafe(sql);
    await db.$executeRaw`INSERT INTO "Company" ("id","name") VALUES ('a','A'),('b','B')`;
    await db.$executeRaw`INSERT INTO "Store" ("id","companyId","name") VALUES ('a1','a','A1'),('a2','a','A2'),('b1','b','B1')`;
    await db.$executeRaw`INSERT INTO "CompanyModule" ("id","companyId","moduleKey") SELECT 'a-'||key,'a',key FROM unnest(ARRAY['CORE','INVENTORY','CASH_CONTROL','STORE_CHAT','AI_READER','STORE_MODE','DOCUMENTS','ORDER_SUGGESTIONS','ONLINE_RADIO']) AS key`;
    await db.$executeRaw`INSERT INTO "User" ("id","companyId","email","fullName","role","passwordHash") VALUES ('owner-a','a','a@isolated.invalid','Owner A','OWNER','unused'),('owner-b','b','b@isolated.invalid','Owner B','OWNER','unused')`;
    await db.$executeRaw`INSERT INTO "UserSession" ("id","userId","expiresAt") VALUES ('session-owner-a','owner-a',NOW()+INTERVAL '1 hour'),('session-owner-b','owner-b',NOW()+INTERVAL '1 hour')`;
    await ensureBackofficeStaffSchema(db);await ensureBackofficeStaffSchema(db);
    const owner={id:'owner-a',companyId:'a',role:'OWNER',platformRole:'OWNER',tokenType:'BACKOFFICE_USER',sessionId:'session-owner-a',sessionVersion:0};
    const input={username:'counter.fixture',fullName:'Isolated Counter',password:'isolated-password-624918',pin:'624918',grants:[{storeId:'a1',profile:'STOCKTAKER',capabilities:['inventory.read','inventory.count']}]};
    const created=await createStaffAccount(db,owner,input),staffId=created.id;
    await assert.rejects(createStaffAccount(db,owner,{...input,username:'foreign.fixture',grants:[{...input.grants[0],storeId:'b1'}]}),{code:'STAFF_STORE_INVALID'});
    await assert.rejects(createStaffAccount(db,{...owner,sessionId:'session-owner-b'},{...input,username:'session.fixture'}),{code:'STAFF_ACCESS_DENIED'});
    await assert.rejects(createStaffAccount(db,owner,input));
    const saved=(await db.$queryRaw`SELECT u."passwordHash",a."pinHash" FROM "User" u JOIN "BackofficeStaffAccount" a ON a."userId"=u."id" WHERE u."id"=${staffId}`)[0];
    assert.notEqual(saved.passwordHash,input.password);assert.notEqual(saved.pinHash,input.pin);assert.notEqual(saved.pinHash,saved.passwordHash);
    const authSource=(await readFile(new URL('../src/middleware/auth.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace('export async function auth','async function auth');
    const auth=new Function('jwt','crypto','prisma','assertCustomerDemoRuntimeClosed','authorizeChatOperator','enforceBackofficeStaff',authSource+'\nreturn auth;')(jwt,crypto,db,assertCustomerDemoRuntimeClosed,async()=>null,enforceBackofficeStaff);
    const inventorySource=(await readFile(new URL('../src/routes/inventory-v2.js',import.meta.url),'utf8')).replace(/^import[\s\S]*?;\n/gm,'').replace(/^export .*;\n/gm,'');
    let beforeCount,beforeInventoryAction;
    const inventoryAction=async(...args)=>{if(beforeInventoryAction){const wait=beforeInventoryAction;beforeInventoryAction=null;await wait()}return staffInventoryAction(...args)};
    const countGrant=async(...args)=>{if(beforeCount){const wait=beforeCount;beforeCount=null;await wait()}return requireStaffGrant(...args)};
    const inventory=new Function('Router','z','crypto','prisma','jwt','assertCustomerDemoRuntimeClosed','finalizeInventoryStocktake','lockDraftInventoryStocktake','inventoryStocktakeScopeAllowed','inventoryStoreScopeAllowed','requireStaffGrant','staffInventoryAction','assertSingleBarcode',inventorySource+'\nreturn router;')(express.Router,z,crypto,db,jwt,assertCustomerDemoRuntimeClosed,finalizeInventoryStocktake,lockDraftInventoryStocktake,inventoryStocktakeScopeAllowed,inventoryStoreScopeAllowed,countGrant,inventoryAction,assertSingleBarcode);
    const reportReads=[],repository={generation:async()=>'0',read:async(scope,period)=>{reportReads.push({...scope,period});return {...scope,period,text:'Isolated read-only report',rows:[]}}};
    const commerceSource=await readFile(new URL('../src/routes/commerce-v1.js',import.meta.url),'utf8');
    const fileStart=commerceSource.indexOf('router.get("/documents/inbox/:inboxId/file",');
    const fileEnd=commerceSource.indexOf('\nrouter.get("/ai-reader/status",',fileStart);
    assert.ok(fileStart>=0&&fileEnd>fileStart);let fileHandlers;
    new Function('router','requireCompanyModule','prisma','requireStaffGrant',commerceSource.slice(fileStart,fileEnd))({get:(_path,...handlers)=>{fileHandlers=handlers}},()=> (_req,_res,next)=>next(),db,requireStaffGrant);
    let beforeInventoryRead,beforeInventoryList,beforeTransferRead;
    const staffReadDb=new Proxy(db,{get(target,key){
      if(key==='$queryRaw')return async(strings,...values)=>{
        if(beforeInventoryList&&strings.join('?').includes('FROM "Stocktake" s')){const run=beforeInventoryList;beforeInventoryList=null;await run()}
        if(beforeInventoryRead&&strings.join('?').includes('FROM "StocktakeLine"')){const run=beforeInventoryRead;beforeInventoryRead=null;await run()}
        if(beforeTransferRead&&strings.join('?').includes('FROM "StoreTransaction" t')){const run=beforeTransferRead;beforeTransferRead=null;await run()}
        return target.$queryRaw(strings,...values);
      };
      const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
    }});
    const app=express();app.use(express.json());app.use('/api/backoffice-staff',createBackofficeStaffRouter({db:staffReadDb,authenticate:auth,issueSession,repository}));app.use('/api/inventory-v2',auth,inventory);app.get('/api/lifecycle/stores/:storeId',auth,lifecycleStateHandler(db));app.get('/api/platform/companies',auth,(_req,res)=>res.json({leak:true}));app.get(['/api/transactions/stores/:storeId/overview','/api/cash/stores/:storeId/overview','/api/store-pos/stores/:storeId/sales/recent'],auth,(req,res)=>res.json({storeId:req.user.storeId,capability:req.staffGrant.capability}));app.post('/api/transactions/stores/:storeId',auth,(_req,res)=>res.json({leak:true}));app.get('/api/commerce/documents/inbox/:inboxId/file',auth,...fileHandlers);app.use((e,_req,res,_next)=>res.status(e.status||500).json({code:e.code,error:e.message}));
    server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
    const request=async(path,{token,method='GET',body,storeId}={})=>{
      const r=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,signal:AbortSignal.timeout(15000),headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...(storeId?{'x-backoffice-store-id':storeId}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json(),headers:r.headers};
    };
    let token;
    await t.test('username/PIN and username/password use personal revocable UserSession and omit secrets',async()=>{
      for(const credential of [{pin:input.pin},{password:input.password}]){
        const r=await request('/api/backoffice-staff/login',{method:'POST',body:{username:input.username,...credential}});assert.equal(r.status,200,JSON.stringify(r.data));token=r.data.token;
        const claims=jwt.verify(token,process.env.JWT_SECRET);assert.equal(claims.id,staffId);assert.equal(claims.role,'EMPLOYEE');assert.equal(claims.staffAccess,true);assert.equal(r.data.user.staffAccess,true);
        assert.ok(!JSON.stringify(r.data).includes(input.password));assert.ok(!JSON.stringify(r.data).includes(saved.pinHash));
      }
      const r=await request('/api/backoffice-staff/me',{token});assert.equal(r.status,200);assert.deepEqual(r.data.stores.map(s=>s.id),['a1']);assert.match(r.headers.get('cache-control'),/no-store/);
    });
    await db.$executeRaw`INSERT INTO "Stocktake" ("id","companyId","storeId","name") VALUES ('sta','a','a1','A'),('sta2','a','a2','Other own store'),('stb','b','b1','Foreign')`;
    await db.$executeRaw`INSERT INTO "Product" VALUES ('pa','a','Product A','SKU-A')`;
    await db.$executeRaw`INSERT INTO "StocktakeLine" ("id","stocktakeId","productId","expectedQuantity","unitCost") VALUES ('line-a','sta','pa',5,17.23),('line-a2','sta2','pa',8,22)`;
    await db.$executeRaw`INSERT INTO "Sale" VALUES ('control',77.33)`;await db.$executeRaw`INSERT INTO "StockMovement" VALUES ('control',42)`;
    await t.test('direct unknown/admin/foreign store/object/finalization calls are denied before writers',async()=>{
      for(const [path,options] of [['/api/platform/companies',{}],['/api/backoffice-staff/admin',{}],['/api/inventory-v2/stocktakes',{}],['/api/inventory-v2/stocktakes/sta/finalize',{method:'POST',body:{}}],['/api/inventory-v2/stocktakes/sta2/count',{method:'POST',body:{}}],['/api/backoffice-staff/inventory/stores/a2/stocktakes',{storeId:'a2'}],['/api/backoffice-staff/inventory/stores/b1/stocktakes',{storeId:'b1'}],['/api/backoffice-staff/inventory/stores/a1/stocktakes/sta2',{}],['/api/backoffice-staff/cash/stores/a1',{}]]){
        const r=await request(path,{token,storeId:'a1',...options});assert.ok([403,404].includes(r.status),path+' '+JSON.stringify(r));
      }
      const list=await request('/api/backoffice-staff/inventory/stores/a1/stocktakes',{token,storeId:'a1'});assert.equal(list.status,200);assert.deepEqual(list.data.stocktakes.map(s=>s.id),['sta']);
      const detail=await request('/api/backoffice-staff/inventory/stores/a1/stocktakes/sta',{token,storeId:'a1'});assert.equal(detail.status,200);assert.equal(detail.data.lines.length,1);assert.equal(Object.hasOwn(detail.data.lines[0],'unitCost'),false);assert.equal(Object.hasOwn(detail.data.lines[0],'expectedQuantity'),false);
    });
    const count={lineId:'line-a',quantity:7,expectedVersion:0,clientEventId:crypto.randomUUID(),source:'BACKOFFICE'};
    await t.test('actual existing count writer attributes one native count/event and replays once without stock/financial writes',async()=>{
      for(let i=0;i<2;i++){const r=await request('/api/inventory-v2/stocktakes/sta/count',{token,storeId:'a1',method:'POST',body:count});assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(i?r.data.replayed:r.data.ok,true)}
      const line=(await db.$queryRaw`SELECT "countedQuantity","countVersion","countedByUserId" FROM "StocktakeLine" WHERE "id"='line-a'`)[0];assert.equal(Number(line.countedQuantity),7);assert.equal(line.countVersion,1);assert.equal(line.countedByUserId,staffId);
      const events=await db.$queryRaw`SELECT "actorId" FROM "InventoryCountEvent"`;assert.deepEqual(events,[{actorId:staffId}]);
      assert.equal(Number((await db.$queryRaw`SELECT "amount" FROM "Sale"`)[0].amount),77.33);assert.equal(Number((await db.$queryRaw`SELECT "quantity" FROM "StockMovement"`)[0].quantity),42);
      const foreign=(await db.$queryRaw`SELECT "countedQuantity","countVersion" FROM "StocktakeLine" WHERE "id"='line-a2'`)[0];assert.equal(foreign.countedQuantity,null);assert.equal(foreign.countVersion,0);
    });
    await t.test('current license, disabled user, wrong session owner, withdrawn grant and role demotion refuse cached token',async()=>{
      await db.$executeRaw`UPDATE "CompanyModule" SET "active"=false WHERE "companyId"='a' AND "moduleKey"='INVENTORY'`;
      assert.equal((await request('/api/inventory-v2/stocktakes/sta/count',{token,storeId:'a1',method:'POST',body:count})).status,403);
      await db.$executeRaw`UPDATE "CompanyModule" SET "active"=true WHERE "companyId"='a'`;
      const claims=jwt.verify(token,process.env.JWT_SECRET),wrong=jwt.sign({...claims,sessionId:'session-owner-b'},process.env.JWT_SECRET);assert.equal((await request('/api/backoffice-staff/me',{token:wrong})).status,401);
      await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "active"=false WHERE "userId"=${staffId}`;assert.equal((await request('/api/inventory-v2/stocktakes/sta/count',{token,storeId:'a1',method:'POST',body:count})).status,403);await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "active"=true WHERE "userId"=${staffId}`;
      await db.$executeRaw`UPDATE "BackofficeStaffAccount" SET "active"=false WHERE "userId"=${staffId}`;assert.equal((await request('/api/backoffice-staff/me',{token})).status,401);await db.$executeRaw`UPDATE "BackofficeStaffAccount" SET "active"=true WHERE "userId"=${staffId}`;
      await db.$executeRaw`UPDATE "User" SET "role"='MANAGER' WHERE "id"=${staffId}`;assert.equal((await request('/api/backoffice-staff/me',{token})).status,401);await db.$executeRaw`UPDATE "User" SET "role"='EMPLOYEE' WHERE "id"=${staffId}`;
    });
    await t.test('withdrawal after HTTP admission but before native count transaction refuses without a second event',async()=>{
      let reached,release;const entered=new Promise(r=>{reached=r}),wait=new Promise(r=>{release=r});beforeCount=async()=>{reached();await wait};
      const pending=request('/api/inventory-v2/stocktakes/sta/count',{token,storeId:'a1',method:'POST',body:{...count,quantity:9,expectedVersion:1,clientEventId:crypto.randomUUID()}});
      await Promise.race([entered,pending.then(result=>{throw Error("Count did not reach the transaction admission hook: "+JSON.stringify(result))})]);
      try{await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "active"=false WHERE "userId"=${staffId}`;}finally{release()}
      assert.equal((await pending).status,403);
      assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) AS n FROM "InventoryCountEvent"`)[0].n),1);
      assert.equal(Number((await db.$queryRaw`SELECT "countedQuantity" FROM "StocktakeLine" WHERE "id"='line-a'`)[0].countedQuantity),7);
      await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "active"=true WHERE "userId"=${staffId}`;
    });
    await t.test('revision-checked administration revokes live sessions and audit stores no credentials',async()=>{
      await assert.rejects(updateStaffAccount(db,owner,staffId,{expectedRevision:9,active:true,grants:[]}),{code:'STAFF_STALE'});
      await updateStaffAccount(db,owner,staffId,{expectedRevision:1,active:false,grants:input.grants});assert.equal((await request('/api/backoffice-staff/me',{token})).status,401);
      const audit=await db.$queryRaw`SELECT "event","detail" FROM "BackofficeStaffAudit" WHERE "companyId"='a' ORDER BY "createdAt"`;
      assert.deepEqual(audit.map(a=>a.event),['CREATED','UPDATED']);for(const secret of [input.pin,input.password,saved.pinHash,saved.passwordHash])assert.ok(!JSON.stringify(audit).includes(secret));
    });
    await t.test('native columns/FKs match reviewed catalogue; scoped reset retains grants and shared security metadata',async()=>{
      const manifest=reviewedFreshStoreManifest();
      const columns=await db.$queryRaw`SELECT c.relname AS "table",a.attname AS name,format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS "notNull" FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=${schema} AND c.relname LIKE 'BackofficeStaff%' AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum`;
      for(const name of ['BackofficeStaffAccount','BackofficeStaffGrant','BackofficeStaffAudit','BackofficeStaffLoginGuard'])assert.deepEqual(columns.filter(c=>c.table===name).map(c=>[c.name,c.type,c.notNull]),manifest.knownColumns[name]);
      await assert.rejects(db.$executeRaw`INSERT INTO "BackofficeStaffGrant" ("userId","companyId","storeId","profile","capabilities") VALUES (${staffId},'b','b1','AUDITOR','["cash.read"]'::jsonb)`);
      const before=await db.$queryRaw`SELECT "userId","companyId","storeId","active","revision" FROM "BackofficeStaffGrant" ORDER BY "userId","storeId"`;
      for(const mode of ['RESET','DELETE']){
        const preview=await lifecyclePreview(db,{id:'isolated-platform',isSuperAdmin:true},{companyId:'a',storeId:'a1'},mode);
        const row=preview.inventory.find(r=>r.table==='BackofficeStaffGrant');assert.equal(row.count,1);assert.equal(row.action,mode==='RESET'?'KEEP':'REMOVE');assert.equal(preview.executionAvailable,false);
        for(const name of ['BackofficeStaffAccount','BackofficeStaffAudit','BackofficeStaffLoginGuard'])assert.equal(preview.inventory.some(r=>r.table===name),false);
      }
      assert.deepEqual(await db.$queryRaw`SELECT "userId","companyId","storeId","active","revision" FROM "BackofficeStaffGrant" ORDER BY "userId","storeId"`,before);
    });
    await t.test('unknown username attempts persist and block without creating accounts or sessions',async()=>{
      for(let i=0;i<5;i++)assert.equal((await verifyStaffLogin(db,{username:'absent.fixture',pin:'999999'},'fixture-ip',process.env.JWT_SECRET)).ok,false);
      assert.equal((await verifyStaffLogin(db,{username:'absent.fixture',pin:'999999'},'other-ip',process.env.JWT_SECRET)).limited,true);
      assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) AS n FROM "BackofficeStaffAccount"`)[0].n),1);
    });
    await t.test('owner POS ceiling persists with archived grant data and blocks a mixed-permission copy atomically',async()=>{
      const {decodeStoredStaffCapabilities,posPermissionKeys}=await import('../src/services/staff-pos-permission-ceiling.js');
      const {POS_PERMISSIONS}=await import('../../shared/pos-operator-permissions.mjs');
      const {staffError}=await import('../src/services/backoffice-staff-access.js');
      const name='pos.ceiling.fixture';
      const capabilities=['operator-profiles.manage-permissions','operator-profiles.copy-permissions'];
      const a1={storeId:'a1',profile:'AUDITOR',capabilities};
      const a2={storeId:'a2',profile:'AUDITOR',capabilities,posPermissionCeiling:[]};
      const ceilingAccount=await createStaffAccount(db,owner,{...input,username:name,grants:[
        {...a1,posPermissionCeiling:['orders']},a2
      ]});
      const actorId=ceilingAccount.id;
      await updateStaffAccount(db,owner,actorId,{expectedRevision:1,active:true,grants:[a2]});
      await updateStaffAccount(db,owner,actorId,{expectedRevision:2,active:true,grants:[a1,a2]});
      const persisted=await db.$queryRaw`SELECT "storeId","capabilities" FROM "BackofficeStaffGrant" WHERE "userId"=${actorId} ORDER BY "storeId"`;
      assert.deepEqual(persisted.map(row=>decodeStoredStaffCapabilities(row.capabilities)),[
        {capabilities,posPermissionCeiling:['orders'],backofficeReadDelegationCeiling:[]},{capabilities,posPermissionCeiling:[],backofficeReadDelegationCeiling:[]}
      ]);
      const login=await request('/api/backoffice-staff/login',{method:'POST',body:{username:name,pin:input.pin}});
      assert.equal(login.status,200,JSON.stringify(login.data));
      const token=login.data.token,claims={...jwt.verify(token,process.env.JWT_SECRET),storeId:'a1'};
      const me=await request('/api/backoffice-staff/me',{token});
      assert.deepEqual(me.data.stores.map(row=>row.capabilities),[capabilities,capabilities]);
      assert.doesNotMatch(JSON.stringify(me.data),/mws:pos-permission-ceiling/);
      for(const sql of [
        'CREATE TABLE "Employee" ("id" text,"storeId" text,"userId" text,"active" bool)',
        'CREATE TABLE "StoreOperatorCredential" ("id" text,"companyId" text,"storeId" text,"employeeId" text,"role" text,"active" bool,"displayName" text)',
        `CREATE TABLE "StoreOperatorProfile" ("id" text,"companyId" text,"storeId" text,"employeeId" text,"permissions" jsonb DEFAULT '{}',"backofficeMenu" jsonb DEFAULT '{}',"posAccess" bool DEFAULT true,"createdBy" text,"updatedAt" timestamptz,UNIQUE("storeId","employeeId"))`,
        'CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"operatorId" text,"actorId" text,"eventType" text,"details" jsonb,"createdAt" timestamptz DEFAULT now())'
      ])await db.$executeRawUnsafe(sql);
      await db.$executeRaw`INSERT INTO "Employee" VALUES ('source','a1',NULL,true),('target','a1',NULL,true),('other','a2',NULL,true),('self','a1',${actorId},true)`;
      await db.$executeRaw`INSERT INTO "StoreOperatorCredential" VALUES ('c1','a','a1','source','EMPLOYEE',true,'Source'),('c2','a','a1','target','EMPLOYEE',true,'Target'),('c3','a','a2','other','EMPLOYEE',true,'Other'),('c4','a','a1','self','EMPLOYEE',true,'Self')`;
      await db.$executeRaw`INSERT INTO "StoreOperatorProfile" ("id","companyId","storeId","employeeId","permissions","backofficeMenu") VALUES
        ('src','a','a1','source','{"cash":true}'::jsonb,'{"orders":true}'::jsonb),
        ('dst','a','a1','target','{}'::jsonb,'{"privateMenu":true}'::jsonb)`;
      const source=(await readFile(new URL('../src/routes/operator-permission-delegation.js',import.meta.url),'utf8'))
        .replace(/^import .*;\n/gm,'').replace('export default router;','');
      const handlers={};
      const router=()=>({get:(_path,handler)=>handlers.read=handler,post:(path,handler)=>{
        if(path.endsWith('/copy-permissions'))handlers.copy=handler;
      },patch:(path,handler)=>{
        if(path.endsWith('/:employeeId'))handlers.toggle=handler;
      }});
      new Function('Router','z','crypto','prisma','requireStaffAction','staffError','POS_PERMISSIONS','operatorPermissionKeys',source)(
        router,z,crypto,db,requireStaffAction,staffError,POS_PERMISSIONS,posPermissionKeys);
      const invoke=(handler,capability,body,employeeId='target')=>new Promise((resolve,reject)=>{
        const req={params:{storeId:'a1',employeeId},body,user:claims,staffGrant:{capability}};
        handlers[handler](req,{json:resolve},reject);
      });
      const toggle=(key,enabled,employeeId)=>invoke('toggle',capabilities[0],{key,enabled,expected:!enabled},employeeId);
      const before=Object.fromEntries(posPermissionKeys.map(key=>[key,false]));
      const copy=expectedTarget=>invoke('copy',capabilities[1],{sourceEmployeeId:'source',
        expectedSource:{...before,orders:true,cash:true},expectedTarget});
      const read=await invoke('read',capabilities[0]);
      assert.deepEqual(read.editableKeys,['orders']);
      assert.deepEqual(read.items.map(row=>row.employeeId),['source','target']);
      await assert.rejects(toggle('cash',true),{code:'STAFF_POS_PERMISSION_CEILING'});
      await assert.rejects(toggle('orders',true,'other'),{status:404});
      await assert.rejects(toggle('orders',true,'self'),{status:404});
      await assert.rejects(copy(before),{code:'STAFF_POS_PERMISSION_CEILING'});
      assert.deepEqual(await db.$queryRaw`SELECT "id" FROM "StoreOperatorAudit"`,[]);
      await db.$executeRaw`UPDATE "StoreOperatorProfile" SET "permissions"='{"cash":true}'::jsonb WHERE "id"='dst'`;
      await copy({...before,cash:true});
      const profile=(await db.$queryRaw`SELECT "permissions","backofficeMenu" FROM "StoreOperatorProfile" WHERE "id"='dst'`)[0];
      assert.deepEqual(profile,{permissions:{cash:true},backofficeMenu:{privateMenu:true,orders:true}});
      await toggle('orders',false);
      assert.equal((await db.$queryRaw`SELECT "id" FROM "StoreOperatorAudit"`).length,2);
      await updateStaffAccount(db,owner,actorId,{expectedRevision:3,active:true,grants:[{...a1,posPermissionCeiling:[]},a2]});
      await assert.rejects(toggle('orders',true),{code:'STAFF_SESSION_INVALID'});
      assert.equal((await db.$queryRaw`SELECT "id" FROM "StoreOperatorAudit"`).length,2);
    });
    await t.test('BackOffice read subdelegation is owner bounded, preserves other grants and revokes the target session',async()=>{
      const {decodeStoredStaffCapabilities}=await import('../src/services/staff-pos-permission-ceiling.js');
      const cap='staff-grants.manage-reads',actorName='delegated.reads.fixture',targetName='delegated.target.fixture';
      const a1={storeId:'a1',profile:'AUDITOR'};
      const actorGrant={...a1,capabilities:[cap,'products.read','radio.read','inventory.read']};
      const targetGrant={...a1,capabilities:['products.read','products.create'],posPermissionCeiling:['orders']};
      const target=await createStaffAccount(db,owner,{...input,username:targetName,grants:[targetGrant,
        {storeId:'a2',profile:'AUDITOR',capabilities:['radio.read']}]});
      const bounded=await createStaffAccount(db,owner,{...input,username:actorName,grants:[
        {...actorGrant,backofficeReadDelegationCeiling:['products.read','radio.read','shifts.read']}]});
      await updateStaffAccount(db,owner,bounded.id,{expectedRevision:1,active:true,grants:[actorGrant]});
      const signIn=async username=>{
        const result=await request('/api/backoffice-staff/login',{method:'POST',body:{username,pin:input.pin}});
        assert.equal(result.status,200,JSON.stringify(result.data));return result.data.token;
      };
      const targetToken=await signIn(targetName),actorToken=await signIn(actorName);
      const path='/api/backoffice-staff/stores/a1/delegated-reads';
      const invoke=(suffix='',method='GET',body,storeId='a1')=>request(path+suffix,{token:actorToken,method,body,storeId});
      const change=(userId,key,enabled,expectedRevision)=>invoke('/'+userId,'PATCH',{key,enabled,expectedRevision});
      const visible=await invoke();
      assert.equal(visible.status,200,JSON.stringify(visible.data));
      assert.deepEqual(visible.data.editableKeys,['products.read','radio.read']);
      assert.equal(visible.data.items.some(item=>item.userId===bounded.id),false);
      assert.doesNotMatch(JSON.stringify(visible.data),/products.create|mws:/);
      const listed=visible.data.items.find(item=>item.userId===target.id);
      assert.ok(listed);
      assert.equal((await change(target.id,cap,true,listed.revision)).status,400);
      assert.equal((await change(target.id,'shifts.read',true,listed.revision)).status,403);
      assert.equal((await change(target.id,'inventory.read',true,listed.revision)).status,403);
      assert.equal((await change(bounded.id,'radio.read',true,listed.revision)).status,403);
      assert.equal((await invoke('', 'GET',undefined,'a2')).status,403);
      const dependent=await change(target.id,'products.read',false,listed.revision);
      assert.equal(dependent.status,409);assert.equal(dependent.data.code,'STAFF_READ_DELEGATION_DEPENDENCY');
      assert.equal((await request('/api/backoffice-staff/me',{token:targetToken})).status,200);
      const control=await db.$queryRaw`SELECT "capabilities","revision" FROM "BackofficeStaffGrant" WHERE "userId"=${target.id} AND "storeId"='a2'`;
      const permitted=await change(target.id,'radio.read',true,listed.revision);
      assert.equal(permitted.status,200,JSON.stringify(permitted.data));
      assert.deepEqual(permitted.data,{storeId:'a1',userId:target.id,revision:listed.revision+1,capabilities:['products.read','radio.read']});
      const row=(await db.$queryRaw`SELECT "capabilities","revision" FROM "BackofficeStaffGrant" WHERE "userId"=${target.id} AND "storeId"='a1'`)[0];
      assert.deepEqual(decodeStoredStaffCapabilities(row.capabilities),{
        capabilities:['products.read','products.create','radio.read'],posPermissionCeiling:['orders'],backofficeReadDelegationCeiling:[]
      });
      assert.deepEqual(await db.$queryRaw`SELECT "capabilities","revision" FROM "BackofficeStaffGrant" WHERE "userId"=${target.id} AND "storeId"='a2'`,control);
      assert.equal((await request('/api/backoffice-staff/me',{token:targetToken})).status,401);
      assert.equal((await change(target.id,'radio.read',false,listed.revision)).status,409);
      const freshTargetToken=await signIn(targetName);
      const noOp=await change(target.id,'radio.read',true,listed.revision+1);
      assert.equal(noOp.status,200);assert.equal(noOp.data.revision,listed.revision+1);
      assert.equal((await request('/api/backoffice-staff/me',{token:freshTargetToken})).status,200);
      const audit=await db.$queryRaw`SELECT "actorId","targetUserId","detail" FROM "BackofficeStaffAudit" WHERE "event"='BACKOFFICE_READ_DELEGATED'`;
      assert.deepEqual(audit,[{actorId:bounded.id,targetUserId:target.id,
        detail:{storeId:'a1',key:'radio.read',before:false,enabled:true,revision:listed.revision+1}}]);
      await assert.rejects(updateStaffAccount(db,owner,target.id,{expectedRevision:1,active:true,grants:[targetGrant]}),{code:'STAFF_STALE'});
      await updateStaffAccount(db,owner,bounded.id,{expectedRevision:2,active:true,grants:[{...actorGrant,backofficeReadDelegationCeiling:[]}]});
      assert.equal((await change(target.id,'radio.read',false,listed.revision+1)).status,401);
      const freshActor=await signIn(actorName);
      assert.deepEqual((await request(path,{token:freshActor,storeId:'a1'})).data,{storeId:'a1',editableKeys:[],items:[]});
    });
    await t.test('native auditor HTTP admits only own read projection and manager label cannot restore unchecked actions',async()=>{
      for(const [profile,capabilities] of [['AUDITOR',['cash.read']],['MANAGER',['inventory.read']]]){
        const username=profile.toLowerCase()+'.fixture';
        await createStaffAccount(db,owner,{...input,username,fullName:profile,grants:[{storeId:'a1',profile,capabilities}]});
        const login=await request('/api/backoffice-staff/login',{method:'POST',body:{username,pin:input.pin}});assert.equal(login.status,200);const roleToken=login.data.token;
        assert.equal(jwt.verify(roleToken,process.env.JWT_SECRET).role,'EMPLOYEE');
        const cash=await request('/api/backoffice-staff/cash/stores/a1?from=2026-10-29&to=2026-10-29',{token:roleToken,storeId:'a1'});assert.equal(cash.status,profile==='AUDITOR'?200:403);
        if(profile==='AUDITOR'){assert.equal(cash.data.text,'Isolated read-only report');assert.deepEqual(reportReads.at(-1),{companyId:'a',storeId:'a1',generation:'0',period:{from:'2026-10-29',to:'2026-10-29'}})}
        assert.equal((await request('/api/inventory-v2/stocktakes/sta/count',{token:roleToken,storeId:'a1',method:'POST',body:count})).status,403);
        assert.equal((await request('/api/backoffice-staff/admin',{token:roleToken})).status,403);
      }
    });
    await t.test('PIN-only four-digit accounts keep independent password hashes, scoped sessions and durable lockout',async()=>{
      const {password,...original}=input;
      const short={...original,username:'pin.only.fixture',pin:'0483'};
      const first=await createStaffAccount(db,owner,short);
      const second=await createStaffAccount(db,owner,{...short,username:'pin.other.fixture'});
      const hashes=await db.$queryRaw`SELECT u."id",u."passwordHash",a."pinHash" FROM "User" u JOIN "BackofficeStaffAccount" a ON a."userId"=u."id" WHERE u."id" IN (${first.id},${second.id})`;
      assert.equal(hashes.length,2);assert.notEqual(hashes[0].passwordHash,hashes[1].passwordHash);
      for(const row of hashes){assert.equal(await bcrypt.compare(short.pin,row.pinHash),true);assert.equal(await bcrypt.compare(short.pin,row.passwordHash),false);assert.notEqual(row.pinHash,row.passwordHash)}
      const passwordFallback=await request('/api/backoffice-staff/login',{method:'POST',body:{username:short.username,password:short.pin}});assert.equal(passwordFallback.status,401);
      const login=await request('/api/backoffice-staff/login',{method:'POST',body:{username:short.username,pin:short.pin}});assert.equal(login.status,200);assert.equal(jwt.verify(login.data.token,process.env.JWT_SECRET).staffAccess,true);
      const me=await request('/api/backoffice-staff/me',{token:login.data.token});assert.equal(me.status,200);assert.deepEqual(me.data.stores.map(s=>s.id),['a1']);
      assert.equal((await request('/api/backoffice-staff/admin',{token:login.data.token})).status,403);
      assert.equal((await request('/api/backoffice-staff/inventory/stores/a2/stocktakes',{token:login.data.token,storeId:'a2'})).status,403);
      const audit=(await db.$queryRaw`SELECT "detail" FROM "BackofficeStaffAudit" WHERE "targetUserId"=${first.id}`)[0];
      assert.deepEqual(audit.detail,{username:short.username,fullName:short.fullName,active:true,grants:short.grants});
      for(let i=0;i<5;i++)assert.equal((await verifyStaffLogin(db,{username:short.username,pin:'9999'},'short-fixture-ip',process.env.JWT_SECRET)).ok,false);
      assert.equal((await verifyStaffLogin(db,{username:short.username,pin:short.pin},'different-fixture-ip',process.env.JWT_SECRET)).limited,true);
      const optional='isolated-optional-password';
      await updateStaffAccount(db,owner,second.id,{expectedRevision:1,active:true,grants:short.grants,password:optional});
      for(const credential of [{pin:short.pin},{password:optional}]){const r=await request('/api/backoffice-staff/login',{method:'POST',body:{username:'pin.other.fixture',...credential}});assert.equal(r.status,200);assert.equal(r.data.user.staffAccess,true)}
      assert.equal(Number((await db.$queryRaw`SELECT "amount" FROM "Sale"`)[0].amount),77.33);assert.equal(Number((await db.$queryRaw`SELECT "quantity" FROM "StockMovement"`)[0].quantity),42);
    });
    await t.test('owner-defined cross-profile rights execute only explicit operations and revoke the existing session on edit',async()=>{
      const username='custom.rights.fixture';
      const grants=[{storeId:'a1',profile:'STOCKTAKER',capabilities:['inventory.read','cash.read']}];
      const created=await createStaffAccount(db,owner,{...input,username,grants});
      const login=await request('/api/backoffice-staff/login',{method:'POST',body:{username,pin:input.pin}});
      assert.equal(login.status,200);const customToken=login.data.token;
      assert.equal(jwt.verify(customToken,process.env.JWT_SECRET).role,'EMPLOYEE');
      assert.equal((await request('/api/backoffice-staff/cash/stores/a1?from=2026-10-29&to=2026-10-29',{token:customToken,storeId:'a1'})).status,200);
      assert.equal((await request('/api/backoffice-staff/inventory/stores/a1/stocktakes',{token:customToken,storeId:'a1'})).status,200);
      assert.equal((await request('/api/inventory-v2/stocktakes/sta/count',{token:customToken,storeId:'a1',method:'POST',body:count})).status,403);
      assert.equal((await request('/api/backoffice-staff/cash/stores/a2?from=2026-10-29&to=2026-10-29',{token:customToken,storeId:'a2'})).status,403);
      assert.equal((await request('/api/backoffice-staff/admin',{token:customToken})).status,403);
      await db.$executeRaw`UPDATE "CompanyModule" SET "active"=false WHERE "companyId"='a' AND "moduleKey"='INVENTORY'`;
      assert.equal((await request('/api/lifecycle/stores/a1',{token:customToken})).status,200);
      await db.$executeRaw`UPDATE "CompanyModule" SET "active"=true WHERE "companyId"='a' AND "moduleKey"='INVENTORY'`;
      await updateStaffAccount(db,owner,created.id,{expectedRevision:1,active:true,grants:[{storeId:'a1',profile:'MANAGER',capabilities:[]}]});
      assert.equal((await request('/api/backoffice-staff/me',{token:customToken})).status,401);
      const next=await request('/api/backoffice-staff/login',{method:'POST',body:{username,pin:input.pin}});assert.equal(next.status,200);
      assert.equal((await request('/api/backoffice-staff/cash/stores/a1?from=2026-10-29&to=2026-10-29',{token:next.data.token,storeId:'a1'})).status,403);
      assert.equal((await request('/api/backoffice-staff/inventory/stores/a1/stocktakes',{token:next.data.token,storeId:'a1'})).status,403);
      assert.equal(Number((await db.$queryRaw`SELECT "amount" FROM "Sale"`)[0].amount),77.33);
      assert.equal(Number((await db.$queryRaw`SELECT "quantity" FROM "StockMovement"`)[0].quantity),42);
    });
    await t.test('native sales read admission keeps exact selected store, module licence, explicit zero-write scope and live withdrawal',async()=>{
      const username='sales.read.fixture',grants=[{storeId:'a1',profile:'AUDITOR',capabilities:['sales.read']}];
      const created=await createStaffAccount(db,owner,{...input,username,grants});
      const login=await request('/api/backoffice-staff/login',{method:'POST',body:{username,pin:input.pin}});assert.equal(login.status,200);const salesToken=login.data.token;
      for(const path of ['/api/transactions/stores/a1/overview','/api/cash/stores/a1/overview','/api/store-pos/stores/a1/sales/recent']){
        const r=await request(path,{token:salesToken,storeId:'a1'});assert.equal(r.status,200);assert.deepEqual(r.data,{storeId:'a1',capability:'sales.read'});
        assert.equal((await request(path.replace('/a1/','/a2/'),{token:salesToken,storeId:'a1'})).status,403);
      }
      assert.equal((await request('/api/transactions/stores/a1',{token:salesToken,storeId:'a1',method:'POST',body:{storeId:'a1',amount:1}})).status,403);
      await db.$executeRaw`UPDATE "CompanyModule" SET "active"=false WHERE "companyId"='a' AND "moduleKey"='STORE_MODE'`;
      assert.equal((await request('/api/transactions/stores/a1/overview',{token:salesToken,storeId:'a1'})).status,403);
      await db.$executeRaw`UPDATE "CompanyModule" SET "active"=true WHERE "companyId"='a' AND "moduleKey"='STORE_MODE'`;
      await updateStaffAccount(db,owner,created.id,{expectedRevision:1,active:false,grants});
      assert.equal((await request('/api/transactions/stores/a1/overview',{token:salesToken,storeId:'a1'})).status,401);
      assert.equal(Number((await db.$queryRaw`SELECT "amount" FROM "Sale"`)[0].amount),77.33);assert.equal(Number((await db.$queryRaw`SELECT "quantity" FROM "StockMovement"`)[0].quantity),42);
    });
    await t.test('owner saves and reads back exactly the four manager permissions for one store',async()=>{
      const username='manager.four.fixture';
      const capabilities=['invoices.read','invoices.reopen','invoices.cancel','shifts.read'];
      const savedGrant={storeId:'a1',profile:'MANAGER',capabilities};
      const originalGrants=[
        {...savedGrant,capabilities:[...capabilities,'inventory.read','cash.read']},
        {storeId:'a2',profile:'MANAGER',capabilities:['shifts.read']},
      ];
      const created=await createStaffAccount(db,owner,{...input,username,grants:originalGrants});
      const login=async()=>{
        const result=await request('/api/backoffice-staff/login',{method:'POST',body:{username,pin:input.pin}});
        assert.equal(result.status,200,JSON.stringify(result.data));
        return result.data.token;
      };
      const beforeToken=await login();
      const adminToken=jwt.sign(owner,process.env.JWT_SECRET);
      const updatePath='/api/backoffice-staff/admin/accounts/'+created.id;
      const payload={expectedRevision:created.revision,active:true,grants:[savedGrant]};
      const updated=await request(updatePath,{token:adminToken,method:'PUT',body:payload});
      assert.equal(updated.status,200,JSON.stringify(updated.data));
      assert.equal(updated.data.revision,created.revision+1);
      const stale=await request(updatePath,{token:adminToken,method:'PUT',body:{...payload,grants:originalGrants}});
      assert.equal(stale.status,409);
      assert.equal(stale.data.code,'STAFF_STALE');
      assert.equal((await request('/api/backoffice-staff/me',{token:beforeToken})).status,401);

      const admin=await request('/api/backoffice-staff/admin',{token:adminToken});
      assert.equal(admin.status,200,JSON.stringify(admin.data));
      const account=admin.data.accounts.find(account=>account.id===created.id);
      assert.deepEqual(account.grants.map(({storeId,profile,capabilities})=>({storeId,profile,capabilities})),[savedGrant]);
      const token=await login();
      const me=await request('/api/backoffice-staff/me',{token});
      assert.equal(me.status,200,JSON.stringify(me.data));
      assert.deepEqual(me.data.stores.map(({id,profile,capabilities})=>({storeId:id,profile,capabilities})),[savedGrant]);
      const user=jwt.verify(token,process.env.JWT_SECRET);
      await requireStaffGrant(db,user,'a1','shifts.read');
      await assert.rejects(requireStaffGrant(db,user,'a1','cash.read'),{code:'STAFF_ACCESS_DENIED'});
      await assert.rejects(requireStaffGrant(db,user,'a2','shifts.read'),{code:'STAFF_ACCESS_DENIED'});
      await assert.rejects(requireStaffGrant(db,user,'b1','shifts.read'),{code:'STAFF_ACCESS_DENIED'});

      const restrictedGrant={...savedGrant,capabilities:capabilities.filter(capability=>capability!=='shifts.read')};
      const revoked=await request(updatePath,{token:adminToken,method:'PUT',body:{...payload,expectedRevision:updated.data.revision,grants:[restrictedGrant]}});
      assert.equal(revoked.status,200,JSON.stringify(revoked.data));
      assert.equal((await request('/api/backoffice-staff/me',{token})).status,401);
      const afterToken=await login();
      const afterUser=jwt.verify(afterToken,process.env.JWT_SECRET);
      await assert.rejects(requireStaffGrant(db,afterUser,'a1','shifts.read'),{code:'STAFF_ACCESS_DENIED'});
      await requireStaffGrant(db,afterUser,'a1','invoices.read');
    });
    await t.test('native original invoice file stays inside both inbox and attachment store with live read grant',async()=>{
      await db.$executeRawUnsafe('CREATE TABLE "DocumentInbox" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"attachmentId" text)');
      await db.$executeRawUnsafe('CREATE TABLE "DocumentAttachment" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"contentData" text,"filename" text,"mimeType" text)');
      await db.$executeRaw`INSERT INTO "DocumentAttachment" VALUES ('file-a','a','a1','data:application/pdf;base64,JVBERi0=','Synthetic.pdf','application/pdf'),('file-a2','a','a2','PRIVATE-CONTROL','Control.pdf','application/pdf')`;
      await db.$executeRaw`INSERT INTO "DocumentInbox" VALUES ('invoice-a','a','a1','file-a'),('invoice-a2','a','a2','file-a2'),('mismatch','a','a1','file-a2')`;
      const username='invoices.read.fixture',grants=[{storeId:'a1',profile:'AUDITOR',capabilities:['invoices.read']}];
      const created=await createStaffAccount(db,owner,{...input,username,grants});
      const login=await request('/api/backoffice-staff/login',{method:'POST',body:{username,pin:input.pin}});assert.equal(login.status,200);const invoiceToken=login.data.token;
      const original=await request('/api/commerce/documents/inbox/invoice-a/file',{token:invoiceToken,storeId:'a1'});
      assert.equal(original.status,200);assert.equal(original.data.filename,'Synthetic.pdf');assert.match(original.headers.get('cache-control'),/no-store/);
      for(const id of ['invoice-a2','mismatch']){const r=await request('/api/commerce/documents/inbox/'+id+'/file',{token:invoiceToken,storeId:'a1'});assert.equal(r.status,404);assert.ok(!JSON.stringify(r.data).includes('PRIVATE-CONTROL'))}
      assert.equal((await request('/api/commerce/documents/inbox/invoice-a/file',{token:invoiceToken,storeId:'a2'})).status,403);
      await db.$executeRaw`UPDATE "CompanyModule" SET "active"=false WHERE "companyId"='a' AND "moduleKey"='DOCUMENTS'`;
      assert.equal((await request('/api/commerce/documents/inbox/invoice-a/file',{token:invoiceToken,storeId:'a1'})).status,403);
      await db.$executeRaw`UPDATE "CompanyModule" SET "active"=true WHERE "companyId"='a' AND "moduleKey"='DOCUMENTS'`;
      await updateStaffAccount(db,owner,created.id,{expectedRevision:1,active:false,grants});
      assert.equal((await request('/api/commerce/documents/inbox/invoice-a/file',{token:invoiceToken,storeId:'a1'})).status,401);
      assert.equal(Number((await db.$queryRaw`SELECT "amount" FROM "Sale"`)[0].amount),77.33);assert.equal(Number((await db.$queryRaw`SELECT "quantity" FROM "StockMovement"`)[0].quantity),42);
    });
    await t.test('native separately delegated create/count/finalize replays creation and posts one audited adjustment',async()=>{
      for(const sql of [
        'ALTER TABLE "Product" ADD COLUMN "costPrice" numeric DEFAULT 0, ADD COLUMN "active" boolean DEFAULT true, ADD COLUMN "categoryId" text',
        'ALTER TABLE "Stocktake" ADD COLUMN "createdByUserId" text REFERENCES "User"("id"), ADD COLUMN "finalizedByUserId" text REFERENCES "User"("id"), ADD COLUMN "updatedAt" timestamptz DEFAULT now()',
        'CREATE TABLE "StoreProduct" ("storeId" text,"productId" text,"currentStock" numeric,"active" boolean DEFAULT true,"updatedAt" timestamptz DEFAULT now(),"costPriceOverride" numeric,"categoryIdOverride" text,"subcategoryIdOverride" text,"vatDepartmentIdOverride" text,PRIMARY KEY("storeId","productId"))',
        'ALTER TABLE "StockMovement" ADD COLUMN "storeId" text, ADD COLUMN "productId" text, ADD COLUMN "movementType" text, ADD COLUMN "unitCost" numeric, ADD COLUMN "sourceType" text, ADD COLUMN "sourceId" text, ADD COLUMN "note" text, ADD COLUMN "createdByUserId" text REFERENCES "User"("id")'
      ])await db.$executeRawUnsafe(sql);
      await db.$executeRaw`INSERT INTO "StoreProduct" ("storeId","productId","currentStock") VALUES ('a1','pa',10),('a2','pa',42)`;
      const username='inventory.lifecycle.fixture',grants=[{storeId:'a1',profile:'AUDITOR',capabilities:['inventory.read','inventory.create','inventory.count']}];
      const created=await createStaffAccount(db,owner,{...input,username,grants});
      const login=async()=>{const r=await request('/api/backoffice-staff/login',{method:'POST',body:{username,pin:input.pin}});assert.equal(r.status,200);assert.equal(r.data.user.role,'EMPLOYEE');return r.data.token};
      let inventoryToken=await login();
      const send=(path,body,method='POST')=>request(path,{token:inventoryToken,storeId:'a1',method,body});
      const create={storeId:'a1',name:'Synthetic delegated inventory',scopeType:'FULL',recountPolicy:'NONE',clientEventId:crypto.randomUUID()};
      const first=await send('/api/inventory-v2/stocktakes',create);assert.equal(first.status,201,JSON.stringify(first.data));
      const stId=first.data.id;
      const replay=await send('/api/inventory-v2/stocktakes',create);assert.equal(replay.status,200);assert.equal(replay.data.id,stId);assert.equal(replay.data.replayed,true);
      assert.equal((await send('/api/inventory-v2/stocktakes',{...create,name:'Changed'})).status,409);
      const {clientEventId,...missingNonce}=create;assert.equal((await send('/api/inventory-v2/stocktakes',missingNonce)).status,400);
      assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) AS n FROM "Stocktake" WHERE "createdByUserId"=${created.id}`)[0].n),1);
      const line=(await db.$queryRaw`SELECT "id","expectedQuantity" FROM "StocktakeLine" WHERE "stocktakeId"=${stId}`)[0];assert.equal(Number(line.expectedQuantity),10);
      const counted=await send('/api/inventory-v2/stocktakes/'+stId+'/count',{lineId:line.id,quantity:12,expectedVersion:0,clientEventId:crypto.randomUUID(),source:'BACKOFFICE'});assert.equal(counted.status,200,JSON.stringify(counted.data));
      const finalPath='/api/inventory-v2/stocktakes/'+stId+'/finalize';
      assert.equal((await send(finalPath,{reason:'Synthetic correction'})).status,403);
      assert.equal(Number((await db.$queryRaw`SELECT "currentStock" FROM "StoreProduct" WHERE "storeId"='a1'`)[0].currentStock),10);
      grants[0].capabilities.push('inventory.finalize');await updateStaffAccount(db,owner,created.id,{expectedRevision:1,active:true,grants});
      assert.equal((await send(finalPath,{reason:'Synthetic correction'})).status,401);inventoryToken=await login();
      const finalized=await send(finalPath,{reason:'Synthetic correction'});assert.equal(finalized.status,200,JSON.stringify(finalized.data));
      assert.equal((await send(finalPath,{reason:'Synthetic correction'})).status,409);
      const movements=await db.$queryRaw`SELECT "quantity","createdByUserId","note" FROM "StockMovement" WHERE "sourceId"=${stId}`;
      assert.equal(movements.length,1);assert.equal(Number(movements[0].quantity),2);assert.equal(movements[0].createdByUserId,created.id);assert.match(movements[0].note,/Synthetic correction/);
      const detail=await send('/api/backoffice-staff/inventory/stores/a1/stocktakes/'+stId,undefined,'GET');assert.equal(detail.status,200,JSON.stringify(detail.data));assert.equal(detail.data.status,'FINALIZED');assert.equal(Number(detail.data.lines[0].expectedQuantity),10);assert.equal(Number(detail.data.lines[0].countedQuantity),12);
      const stocks=await db.$queryRaw`SELECT "storeId","currentStock" FROM "StoreProduct" ORDER BY "storeId"`;assert.deepEqual(stocks.map(r=>[r.storeId,Number(r.currentStock)]),[['a1',12],['a2',42]]);
      assert.equal(Number((await db.$queryRaw`SELECT "amount" FROM "Sale" WHERE "id"='control'`)[0].amount),77.33);assert.equal(Number((await db.$queryRaw`SELECT "quantity" FROM "StockMovement" WHERE "id"='control'`)[0].quantity),42);
    });
    await t.test('native canonical delegated expense is confirmed, attributed, atomic and single-write; stale grant, cash and foreign store refuse',async()=>{
      for(const sql of [
        'CREATE TABLE "StoreTransaction" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"sessionId" text,"type" text,"amount" numeric,"description" text,"supplierId" text,"supplierName" text,"invoiceDocumentNumber" text,"invoicePaymentKey" text,"subtractFromShift" boolean,"paymentMethod" text,"actorId" text REFERENCES "User"("id"),"actorName" text,"attachmentData" text,"attachmentMimeType" text,"attachmentFilename" text,"attachmentChecksum" text,"occurredAt" timestamptz DEFAULT now(),"createdAt" timestamptz DEFAULT now(),"reversedAt" timestamptz)',
        'CREATE TABLE "OtherExpenseReview" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"transactionId" text UNIQUE,"status" text,"reviewedBy" text,"reviewedAt" timestamptz,"reviewNote" text)',
        'CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"operatorId" text,"actorId" text,"eventType" text,"details" jsonb,"createdAt" timestamptz DEFAULT now())'
      ])await db.$executeRawUnsafe(sql);
      const grants=[{storeId:'a1',profile:'AUDITOR',capabilities:['sales.read','payments.read','payments.expense']}],username='actions.expense.fixture';
      const created=await createStaffAccount(db,owner,{...input,username,grants});
      const login=await request('/api/backoffice-staff/login',{method:'POST',body:{username,pin:input.pin}});assert.equal(login.status,200);
      const principal={...jwt.verify(login.data.token,process.env.JWT_SECRET),storeId:'a1'};
      const source=await readFile(new URL('../src/routes/store-transactions.js',import.meta.url),'utf8');
      const schema=source.slice(source.indexOf('const SUPPLIER_PAYMENT_PHOTO_MAX_BYTES ='),source.indexOf('const supplierSettlementSchema='));
      const start=source.indexOf('router.post("/stores/:storeId",'),end=source.indexOf('\nrouter.get("/:transactionId/attachment",',start);assert.ok(start>0&&end>start);
      let handler,beforeWriter;
      const runtime={$transaction:async callback=>{if(beforeWriter){const change=beforeWriter;beforeWriter=null;await change()}return db.$transaction(callback)}};
      const bindings={router:{post:(_path,h)=>handler=h},route:h=>h,z,prisma:runtime,crypto,
        assertStoreAccess:(req,id)=>{assert.equal(req.user.storeId,id)},ownedStore:async id=>({id}),requestTerminal:async()=> 'POS2',parseAttachment:()=>null,
        paymentId:(company,store,key)=>'pay_'+crypto.createHash('sha256').update(`${company}:${store}:${key}`).digest('hex'),invoicePaymentReference:()=>'',
        requireStaffAction,expenseReviewStatus:()=> 'PENDING_REVIEW',normalize:row=>({...row,amount:Number(row.amount)}),
        virtualBankAccount:()=>assert.fail('employee reimbursement must not create a bank ledger'),notifyLedgerAlert:()=>assert.fail('expense must not send a notification')};
      new Function(...Object.keys(bindings),schema+source.slice(start,end))(...Object.values(bindings));
      const body={type:'OTHER_EXPENSE',amount:2.15,description:'Synthetic delegated expense',evidenceMode:'NO_DOCUMENT',responsibilityAcknowledged:true,paymentSource:'EXTERNAL',paymentMethod:'EMPLOYEE_REIMBURSEMENT',idempotencyKey:'native-fixed-expense'};
      const invoke=async overrides=>{const req={user:principal,staffGrant:{capability:'payments.expense'},params:{storeId:'a1'},body:{...body,...overrides},get:()=> 'POS2'},out={status:200};const res={status(value){out.status=value;return this},json(value){out.body=value;return this}};try{await handler(req,res)}catch(error){out.status=error.status||(['23505','P2010'].includes(error.code)?409:500);out.body={code:error.code,error:error.message}}return out};
      const controls=async()=>JSON.stringify({sale:await db.$queryRaw`SELECT * FROM "Sale" ORDER BY "id"`,stock:await db.$queryRaw`SELECT * FROM "StoreProduct" ORDER BY "storeId","productId"`,movement:await db.$queryRaw`SELECT * FROM "StockMovement" ORDER BY "id"`});
      const before=await controls();const first=await invoke();assert.equal(first.status,201,JSON.stringify(first));assert.equal(first.body.amount,2.15);assert.equal(first.body.actorId,created.id);assert.equal(first.body.sessionId,null);
      const review=(await db.$queryRaw`SELECT * FROM "OtherExpenseReview"`)[0];assert.equal(review.status,'CONFIRMED');assert.equal(review.reviewedBy,created.id);
      const audit=(await db.$queryRaw`SELECT * FROM "StoreOperatorAudit" WHERE "eventType"='BACKOFFICE_STAFF_EXPENSE_RECORDED'`)[0];assert.equal(audit.actorId,created.id);assert.equal(audit.details.responsibilityAcknowledged,true);
      assert.equal((await invoke()).status,409);assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) AS count FROM "StoreTransaction"`)[0].count),1);
      assert.equal((await invoke({idempotencyKey:'no-declaration',responsibilityAcknowledged:false})).status,400);
      assert.equal((await invoke({idempotencyKey:'cash-not-granted',paymentSource:'CASH_SHIFT',paymentMethod:'CASH_SHIFT'})).status,403);
      await assert.rejects(db.$transaction(tx=>requireStaffAction(tx,{user:principal,staffGrant:{capability:'payments.expense'},body,get:()=> 'POS2'},'a2','payments.expense')),{status:403});
      beforeWriter=()=>updateStaffAccount(db,owner,created.id,{expectedRevision:1,active:false,grants});
      assert.equal((await invoke({idempotencyKey:'revoked-between-admission-and-write'})).status,401);
      assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) AS count FROM "StoreTransaction"`)[0].count),1);assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) AS count FROM "OtherExpenseReview"`)[0].count),1);assert.equal(await controls(),before);
    });
    await t.test('native delegated supplier settlement posts immediately, requires its separate cash right and never duplicates a payment',async()=>{
      for(const sql of [
        'CREATE TABLE "Supplier" ("id" text PRIMARY KEY,"companyId" text,"name" text,"taxId" text,"active" boolean DEFAULT true)',
        'CREATE TABLE "PurchaseDocument" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"supplierId" text,"documentNumber" text,"documentDate" timestamptz,"totalGross" numeric,"status" text,"settlementMode" text)',
        'CREATE TABLE "SupplierPaymentSettlement" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"transactionId" text,"supplierId" text,"status" text,"paymentMethod" text,"paidAt" timestamptz,"note" text,"createdBy" text REFERENCES "User"("id"),"createdByName" text)',
        'CREATE TABLE "SupplierPaymentAllocation" ("id" text PRIMARY KEY,"companyId" text,"settlementId" text,"purchaseDocumentId" text,"amount" numeric)'
      ])await db.$executeRawUnsafe(sql);
      await db.$executeRaw`INSERT INTO "Supplier" ("id","companyId","name") VALUES ('supplier-a','a','Synthetic'),('supplier-b','b','Foreign control')`;
      const username='actions.supplier.fixture',grants=[{storeId:'a1',profile:'AUDITOR',capabilities:['sales.read','payments.read','payments.supplier']}];
      const created=await createStaffAccount(db,owner,{...input,username,grants}),login=await request('/api/backoffice-staff/login',{method:'POST',body:{username,pin:input.pin}});assert.equal(login.status,200);
      const principal={...jwt.verify(login.data.token,process.env.JWT_SECRET),storeId:'a1'};
      const source=await readFile(new URL('../src/routes/store-transactions.js',import.meta.url),'utf8'),start=source.indexOf('router.post("/stores/:storeId/supplier-settlements",'),end=source.indexOf('\nfunction isSuperAdminReview',start);let handler;
      const schema=source.slice(source.indexOf('const supplierSettlementSchema='),source.indexOf('function parseAttachment('));
      const bindings={router:{post:(_path,h)=>handler=h},route:h=>h,z,crypto,prisma:db,requireStaffAction,assertPurchasesNotCancelled,assertAdvanceNotDuplicate,
        assertStoreAccess:(req,id)=>assert.equal(req.user.storeId,id),ownedStore:async id=>({id}),requestTerminal:async()=> 'POS2',parseAttachment:()=>null,supplierProofMismatch:()=>null,
        paymentId:(company,store,key)=>'pay_'+crypto.createHash('sha256').update(`${company}:${store}:${key}`).digest('hex'),normalize:row=>({...row,amount:Number(row.amount)}),
        unsettledMyDataInvoice:new Function('Prisma',source.slice(source.indexOf('const openInvoiceEligible='),source.indexOf('// The operator sees only the still allocatable balance'))+';return unsettledMyDataInvoice;')(Prisma)};
      new Function(...Object.keys(bindings),schema+source.slice(start,end))(...Object.values(bindings));
      const body={supplierId:'supplier-a',paymentMethod:'EMPLOYEE_REIMBURSEMENT',totalAmount:2,advanceAcknowledged:true,paidAt:'2026-10-31T08:00:00Z',idempotencyKey:'native-fixed-supplier',evidenceMode:'NO_DOCUMENT',noDocumentAcknowledged:true,allocations:[]};
      const invoke=async changes=>{const req={user:principal,staffGrant:{capability:'payments.supplier'},params:{storeId:'a1'},body:{...body,...changes},get:()=> 'POS2'},out={status:200},res={status(value){out.status=value;return this},json(value){out.body=value;return this}};try{await handler(req,res)}catch(error){out.status=error.status||500;out.body={error:error.message}}return out};
      const before=Number((await db.$queryRaw`SELECT COUNT(*) AS count FROM "StoreTransaction"`)[0].count);
      assert.equal((await invoke({paymentMethod:'CASH_SHIFT'})).status,403);assert.equal((await invoke({supplierId:'supplier-b'})).status,404);
      const saved=await invoke();assert.equal(saved.status,201,JSON.stringify(saved));assert.equal(saved.body.status,'CONFIRMED');assert.equal(saved.body.transaction.actorId,created.id);assert.equal(saved.body.advanceAmount,2);
      const settlement=(await db.$queryRaw`SELECT * FROM "SupplierPaymentSettlement"`)[0];assert.equal(settlement.status,'CONFIRMED');assert.equal(settlement.createdBy,created.id);
      assert.equal((await invoke()).status,409);assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) AS count FROM "StoreTransaction"`)[0].count),before+1);assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) AS count FROM "SupplierPaymentSettlement"`)[0].count),1);
      assert.equal(Number((await db.$queryRaw`SELECT "amount" FROM "Sale" WHERE "id"='control'`)[0].amount),77.33);assert.equal(Number((await db.$queryRaw`SELECT "currentStock" FROM "StoreProduct" WHERE "storeId"='a2'`)[0].currentStock),42);
    });
    await t.test('delegated transfer history shows recorded status only for the selected store, with no payment mutation',async()=>{
      const username='transfer.history.fixture';
      const grants=[{storeId:'a1',profile:'AUDITOR',capabilities:['payments.read']}];
      const manager=await createStaffAccount(db,owner,{...input,username,grants});
      const login=await request('/api/backoffice-staff/login',{method:'POST',body:{username,pin:input.pin}});
      assert.equal(login.status,200);
      await db.$executeRaw`INSERT INTO "PurchaseDocument" ("id","companyId","storeId","supplierId","documentNumber","status") VALUES
        ('transfer-invoice','a','a1','supplier-a','INV-A','APPROVED'),
        ('transfer-invoice-peer','a','a2','supplier-a','INV-PEER','APPROVED'),
        ('transfer-invoice-foreign','b','b1','supplier-b','INV-FOREIGN','APPROVED')`;
      await db.$executeRaw`INSERT INTO "SupplierPaymentAllocation" ("id","companyId","settlementId","purchaseDocumentId","amount") VALUES
        ('transfer-allocation-a','a','transfer-review-a','transfer-invoice',12.4),
        ('transfer-allocation-peer','a','transfer-review-a','transfer-invoice-peer',1),
        ('transfer-allocation-foreign','a','transfer-review-a','transfer-invoice-foreign',1)`;
      await db.$executeRaw`
        INSERT INTO "StoreTransaction" ("id","companyId","storeId","type","amount","paymentMethod","supplierName","occurredAt","reversedAt","attachmentData") VALUES
        ('transfer-a','a','a1','SUPPLIER_PAYMENT',12.40,'BANK_TRANSFER','Synthetic','2026-11-13T12:00Z',NULL,'private-proof'),
        ('transfer-b','a','a1','OTHER_EXPENSE',3.50,'BANK_TRANSFER',NULL,'2026-11-13T12:00Z',NULL,NULL),
        ('transfer-c','a','a1','SUPPLIER_PAYMENT',4.00,'BANK_TRANSFER','Synthetic','2026-11-13T11:00Z',NOW(),NULL),
        ('transfer-card','a','a1','SUPPLIER_PAYMENT',7,'CORPORATE_CARD','Synthetic','2026-11-13T13:00Z',NULL,NULL),
        ('transfer-peer','a','a2','SUPPLIER_PAYMENT',8,'BANK_TRANSFER','Peer','2026-11-13T13:00Z',NULL,NULL),
        ('transfer-foreign','b','b1','SUPPLIER_PAYMENT',9,'BANK_TRANSFER','Foreign','2026-11-13T13:00Z',NULL,NULL)
      `;
      await db.$executeRaw`
        INSERT INTO "SupplierPaymentSettlement" ("id","companyId","storeId","transactionId","supplierId","status","note") VALUES
        ('transfer-review-a','a','a1','transfer-a','supplier-a','PENDING_REVIEW','private-review'),
        ('transfer-review-c','a','a1','transfer-c','supplier-a','CONFIRMED',NULL)
      `;
      await db.$executeRaw`INSERT INTO "OtherExpenseReview" ("id","companyId","storeId","transactionId","status") VALUES ('transfer-review-b','a','a1','transfer-b','DISCREPANCY')`;
      const snapshot=async()=>JSON.stringify(await db.$queryRaw`SELECT * FROM "StoreTransaction" ORDER BY "id"`);
      const before=await snapshot(),path='/api/backoffice-staff/payments/stores/a1',options={token:login.data.token,storeId:'a1'};
      assert.equal((await request('/api/backoffice-staff/sales/stores/a1/terminals',options)).status,403);
      const result=await request(path,options);
      assert.equal(result.status,200,JSON.stringify(result.data));
      assert.deepEqual(result.data.recentBankTransfers,[
        {id:'transfer-b',occurredAt:'2026-11-13T12:00:00.000Z',amount:3.5,supplierName:null,type:'OTHER_EXPENSE',status:'DISCREPANCY',documentNumbers:[]},
        {id:'transfer-a',occurredAt:'2026-11-13T12:00:00.000Z',amount:12.4,supplierName:'Synthetic',type:'SUPPLIER_PAYMENT',status:'PENDING_REVIEW',documentNumbers:['INV-A']},
        {id:'transfer-c',occurredAt:'2026-11-13T11:00:00.000Z',amount:4,supplierName:'Synthetic',type:'SUPPLIER_PAYMENT',status:'CANCELLED',documentNumbers:[]}
      ]);
      assert.equal((await request(path,{token,storeId:'a1'})).status,401);
      assert.equal((await request('/api/backoffice-staff/payments/stores/a2',{...options,storeId:'a2'})).status,403);
      beforeTransferRead=()=>db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"='["sales.read"]'::jsonb WHERE "userId"=${manager.id}`;
      assert.equal((await request(path,options)).status,403);
      assert.equal(await snapshot(),before);
    });
    await t.test('independent inventory actions enforce live scoped authority, atomic versions, exact replay, audit and protected controls',async()=>{
      await db.$executeRawUnsafe('CREATE TABLE "WorkforceAuditLog" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"actorUserId" text,"action" text,"entityType" text,"entityId" text,"afterJson" jsonb,"createdAt" timestamptz)');
      await db.$executeRawUnsafe('ALTER TABLE "StocktakeLine" DROP CONSTRAINT "StocktakeLine_stocktakeId_fkey", ADD CONSTRAINT "StocktakeLine_stocktakeId_fkey" FOREIGN KEY ("stocktakeId") REFERENCES "Stocktake"("id") ON DELETE CASCADE');
      await db.$executeRawUnsafe('ALTER TABLE "InventoryCountEvent" ADD CONSTRAINT "InventoryCountEvent_stocktake_fkey" FOREIGN KEY ("stocktakeId") REFERENCES "Stocktake"("id") ON DELETE CASCADE');
      const actors={};
      for(const key of ['clear','bulk-zero','delete','count','read']){
        const capabilities=key==='read'?['inventory.read']:['inventory.read','inventory.'+key],username='action.'+key;
        const created=await createStaffAccount(db,owner,{...input,username,grants:[{storeId:'a1',profile:'AUDITOR',capabilities}]});
        const login=await request('/api/backoffice-staff/login',{method:'POST',body:{username,pin:input.pin}});assert.equal(login.status,200,JSON.stringify(login.data));actors[key]={id:created.id,token:login.data.token};
      }
      await db.$executeRaw`INSERT INTO "Product" ("id","companyId","name","sku") VALUES ('action-product-2','a','Second isolated item','ACT-2')`;
      const path='/api/inventory-v2/stocktakes/action-take';
      await db.$executeRaw`INSERT INTO "Stocktake" ("id","companyId","storeId","name") VALUES ('action-take','a','a1','Isolated actions'),('foreign-action','a','a2','Control')`;
      await db.$executeRaw`INSERT INTO "StocktakeLine" ("id","stocktakeId","productId","expectedQuantity","countedQuantity") VALUES ('action-line','action-take','pa',5,3),('action-line-2','action-take','action-product-2',7,4),('foreign-line','foreign-action','pa',9,8)`;
      const invoke=(who,suffix,method,body,storeId='a1')=>request(path+suffix,{token:actors[who].token,storeId,method,body});
      const clear={expectedVersion:0,clientEventId:crypto.randomUUID()},bulk={lines:[{lineId:'action-line',expectedVersion:1},{lineId:'action-line-2',expectedVersion:0}],clientBatchId:crypto.randomUUID()},del={clientEventId:crypto.randomUUID(),confirmed:true};
      const controls=await db.$queryRaw`SELECT "id","quantity" FROM "StockMovement" ORDER BY "id"`;
      for(const who of ['read','count'])for(const [suffix,method,body] of [['/count/action-line','DELETE',clear],['/count/bulk-zero','POST',bulk],['','DELETE',del]])assert.equal((await invoke(who,suffix,method,body)).status,403);
      assert.equal((await invoke('clear','/count/foreign-line','DELETE',clear)).status,404);
      assert.equal((await invoke('clear','/count/action-line','DELETE',clear,'a2')).status,403);
      const cleared=await invoke('clear','/count/action-line','DELETE',clear);assert.equal(cleared.status,200,JSON.stringify(cleared.data));
      assert.equal((await invoke('clear','/count/action-line','DELETE',clear)).data.replayed,true);
      const peer=await createStaffAccount(db,owner,{...input,username:'action.clear.peer',grants:[{storeId:'a1',profile:'AUDITOR',capabilities:['inventory.read','inventory.clear']}]});
      const peerLogin=await request('/api/backoffice-staff/login',{method:'POST',body:{username:'action.clear.peer',pin:input.pin}});
      assert.equal((await request(path+'/count/action-line',{token:peerLogin.data.token,storeId:'a1',method:'DELETE',body:clear})).status,409);
      assert.equal((await request('/api/inventory-v2/stocktakes/stb/count/line-a',{token:actors.clear.token,storeId:'a1',method:'DELETE',body:clear})).status,404);

      assert.equal((await invoke('clear','/count/action-line','DELETE',{...clear,expectedVersion:1})).status,409);
      assert.equal((await invoke('clear','/count/action-line-2','DELETE',clear)).status,409);
      const invalid={...bulk,lines:[bulk.lines[0],{lineId:'foreign-line',expectedVersion:0}]};assert.equal((await invoke('bulk-zero','/count/bulk-zero','POST',invalid)).status,404);
      const before=await db.$queryRaw`SELECT "id","countVersion","countedQuantity" FROM "StocktakeLine" WHERE "stocktakeId"='action-take' ORDER BY "id"`;
      assert.equal(Number(before[0].countVersion),1);assert.equal(before[0].countedQuantity,null);
      const saved=await invoke('bulk-zero','/count/bulk-zero','POST',bulk);assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal(saved.data.updated,2);
      assert.equal((await invoke('bulk-zero','/count/bulk-zero','POST',{...bulk,lines:[...bulk.lines].reverse()})).data.replayed,true);
      assert.equal((await invoke('bulk-zero','/count/bulk-zero','POST',{...bulk,lines:[bulk.lines[0]]})).status,409);
      const competing=await Promise.all([1,2].map(()=>invoke('clear','/count/action-line','DELETE',{expectedVersion:2,clientEventId:crypto.randomUUID()})));assert.deepEqual(competing.map(r=>r.status).sort(),[200,409]);
      let entered,release;const reached=new Promise(r=>entered=r),wait=new Promise(r=>release=r);
      beforeInventoryAction=async()=>{entered();await wait};
      const pending=invoke('clear','/count/action-line-2','DELETE',{expectedVersion:1,clientEventId:crypto.randomUUID()});await reached;
      await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "active"=false WHERE "userId"=${actors.clear.id}`;release();assert.equal((await pending).status,403);
      assert.equal((await invoke('delete','','DELETE',{...del,confirmed:false})).status>=400,true);
      await db.$executeRaw`UPDATE "Stocktake" SET "status"='FINALIZED' WHERE "id"='action-take'`;
      assert.equal((await invoke('delete','','DELETE',del)).status,409);assert.equal((await invoke('bulk-zero','/count/bulk-zero','POST',bulk)).data.replayed,true);
      await db.$executeRaw`UPDATE "Stocktake" SET "status"='DRAFT' WHERE "id"='action-take'`;
      const removed=await invoke('delete','','DELETE',del);assert.equal(removed.status,200,JSON.stringify(removed.data));assert.equal(removed.data.deleted,true);
      assert.equal((await invoke('delete','','DELETE',del)).data.replayed,true);
      assert.equal((await invoke('delete','','DELETE',{...del,clientEventId:crypto.randomUUID()})).status,404);
      await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "active"=false WHERE "userId"=${actors.delete.id}`;assert.equal((await invoke('delete','','DELETE',del)).status,403);
      assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) AS n FROM "WorkforceAuditLog" WHERE "entityType"='BACKOFFICE_INVENTORY_OPERATION'`)[0].n),4);
      assert.equal(Number((await db.$queryRaw`SELECT COUNT(*) AS n FROM "StocktakeLine" WHERE "stocktakeId"='action-take'`)[0].n),0);
      const foreign=(await db.$queryRaw`SELECT "countVersion","countedQuantity" FROM "StocktakeLine" WHERE "id"='foreign-line'`)[0];assert.equal(foreign.countVersion,0);assert.equal(Number(foreign.countedQuantity),8);
      assert.deepEqual(await db.$queryRaw`SELECT "id","quantity" FROM "StockMovement" ORDER BY "id"`,controls);
      assert.equal(Number((await db.$queryRaw`SELECT "amount" FROM "Sale" WHERE "id"='control'`)[0].amount),77.33);
    });
    await t.test('personal history and theory are independent scoped reads, revalidate grants/epochs and never expose report money or writers',async()=>{
      await db.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "StoreLifecycleFence" ("storeId" text PRIMARY KEY,"companyId" text NOT NULL,"generation" bigint NOT NULL DEFAULT 0,"maintenance" boolean NOT NULL DEFAULT false,"retired" boolean NOT NULL DEFAULT false)');
      await db.$executeRaw`INSERT INTO "StoreLifecycleFence" ("storeId","companyId") VALUES ('a1','a') ON CONFLICT ("storeId") DO NOTHING`;
      await db.$executeRaw`INSERT INTO "Stocktake" ("id","companyId","storeId","name","status","snapshotJson") VALUES ('history-d','a','a1','Draft history','DRAFT','{"privateCost":999}'::jsonb),('history-f','a','a1','Final history','FINALIZED','{"privateCost":999}'::jsonb),('history-other','a','a2','Other store history','FINALIZED','{}'::jsonb),('history-foreign','b','b1','Other company history','FINALIZED','{}'::jsonb)`;
      await db.$executeRaw`INSERT INTO "StocktakeLine" ("id","stocktakeId","productId","expectedQuantity","countedQuantity","unitCost") VALUES ('history-line-d','history-d','pa',5,4,879),('history-line-f','history-f','pa',7,6,879)`;
      await db.$executeRaw`INSERT INTO "Stocktake" ("id","companyId","storeId","name","status","scopeType") VALUES ('history-free','a','a1','Free history','FINALIZED','FREE')`;
      await db.$executeRaw`INSERT INTO "StocktakeLine" ("id","stocktakeId","productId","expectedQuantity","countedQuantity") VALUES ('free-uncounted','history-free','pa',999,NULL),('free-counted','history-free','action-product-2',3,2)`;
      const users={},caps={read:['inventory.read'],history:['inventory.read','inventory.history.read'],expected:['inventory.read','inventory.expected.read'],both:['inventory.read','inventory.history.read','inventory.expected.read'],finalizer:['inventory.read','inventory.finalize']};
      for(const [kind,capabilities] of Object.entries(caps)){
        const username='history.'+kind,created=await createStaffAccount(db,owner,{...input,username,grants:[{storeId:'a1',profile:'AUDITOR',capabilities}]});
        const login=await request('/api/backoffice-staff/login',{method:'POST',body:{username,pin:input.pin}});assert.equal(login.status,200,JSON.stringify(login.data));users[kind]={id:created.id,token:login.data.token};
      }
      const base='/api/backoffice-staff/inventory/stores/a1/stocktakes',get=(kind,suffix='')=>request(base+suffix,{token:users[kind].token,storeId:'a1'});
      const controls=await db.$queryRaw`SELECT "id","quantity" FROM "StockMovement" ORDER BY "id"`;
      const linesBefore=await db.$queryRaw`SELECT "id","expectedQuantity","countedQuantity","countVersion","unitCost" FROM "StocktakeLine" WHERE "stocktakeId" IN ('history-d','history-f') ORDER BY "id"`;
      const forbidden=['unitCost','salePrice','differenceValue','totalCostValue','snapshotJson','snapshot','scopeJson','createdBy','finalizedBy','actorName','deviceId','events'];
      const check=(value)=>{if(!value||typeof value!=='object')return;for(const [key,item] of Object.entries(value)){assert.ok(!forbidden.includes(key),key);check(item)}};
      for(const kind of Object.keys(caps)){
        const list=await get(kind);assert.equal(list.status,200,JSON.stringify(list.data));assert.equal(list.data.stocktakes.some(x=>x.id==='history-f'),['history','both'].includes(kind));assert.ok(list.data.stocktakes.some(x=>x.id==='history-d'));assert.ok(list.data.stocktakes.every(x=>!['history-other','history-foreign'].includes(x.id)));check(list.data);
        const draft=await get(kind,'/history-d');assert.equal(draft.status,200,JSON.stringify(draft.data));check(draft.data);assert.equal(Object.hasOwn(draft.data.lines[0],'expectedQuantity'),['expected','both','finalizer'].includes(kind));assert.equal(draft.data.lines[0].countedQuantity,'4');
        const final=await get(kind,'/history-f');assert.equal(final.status,['history','both','finalizer'].includes(kind)?200:404,JSON.stringify(final.data));if(final.status===200){check(final.data);assert.equal(Object.hasOwn(final.data.lines[0],'expectedQuantity'),['both','finalizer'].includes(kind))}
        for(const id of ['history-other','history-foreign'])assert.equal((await get(kind,'/'+id)).status,404);
        assert.equal((await request(base,{token:users[kind].token,storeId:'a2'})).status,403);
      }
      const free=await get('both','/history-free');assert.equal(free.status,200,JSON.stringify(free.data));assert.deepEqual(free.data.lines.map(x=>x.id),['free-counted']);assert.equal(free.data.scopeType,'FREE');
      for(const suffix of ['audit','audit.csv','investigation','reconciliation'])assert.equal((await request('/api/inventory-v2/stocktakes/history-f/'+suffix,{token:users.both.token,storeId:'a1'})).status,403);
      for(const [suffix,method,body] of [['/count','POST',{lineId:'history-line-d',quantity:9,expectedVersion:0,clientEventId:crypto.randomUUID()}],['/finalize','POST',{reason:'must be denied'}],['','DELETE',{clientEventId:crypto.randomUUID(),confirmed:true}]])assert.equal((await request('/api/inventory-v2/stocktakes/history-d'+suffix,{token:users.both.token,storeId:'a1',method,body})).status,403);
      beforeInventoryRead=()=>db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"='["inventory.read","inventory.history.read"]'::jsonb WHERE "userId"=${users.both.id}`;
      const revoked=await get('both','/history-f');assert.equal(revoked.status,409);assert.equal(revoked.data.lines,undefined);
      await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"=${JSON.stringify(caps.both)}::jsonb WHERE "userId"=${users.both.id}`;
      beforeInventoryRead=()=>db.$executeRaw`UPDATE "StoreLifecycleFence" SET "generation"="generation"+1 WHERE "storeId"='a1'`;
      assert.equal((await get('both','/history-f')).status,409);
      await db.$executeRaw`UPDATE "StoreLifecycleFence" SET "generation"=0,"maintenance"=true WHERE "storeId"='a1'`;
      assert.equal((await get('history')).status,409);
      await db.$executeRaw`UPDATE "StoreLifecycleFence" SET "maintenance"=false WHERE "storeId"='a1'`;
      assert.equal((await get('both','/history-f')).status,200);
      assert.deepEqual(await db.$queryRaw`SELECT "id","expectedQuantity","countedQuantity","countVersion","unitCost" FROM "StocktakeLine" WHERE "stocktakeId" IN ('history-d','history-f') ORDER BY "id"`,linesBefore);
      assert.deepEqual(await db.$queryRaw`SELECT "id","quantity" FROM "StockMovement" ORDER BY "id"`,controls);
      assert.equal(Number((await db.$queryRaw`SELECT "amount" FROM "Sale" WHERE "id"='control'`)[0].amount),77.33);

      // Real PostgreSQL ordering, including identical microsecond timestamps, across >2 pages.
      await db.$executeRaw`INSERT INTO "Stocktake" ("id","companyId","storeId","name","status","startedAt") SELECT 'page-'||lpad(i::text,4,'0'),'a','a1','Page fixture '||i,CASE WHEN i%2=0 THEN 'DRAFT' ELSE 'FINALIZED' END,'2030-01-01T00:00:00.123456Z'::timestamptz FROM generate_series(0,424) i`;
      const expected=await db.$queryRaw`SELECT "id" FROM "Stocktake" WHERE "companyId"='a' AND "storeId"='a1' AND "inventoryVersion"=2 AND "status" IN ('DRAFT','FINALIZED') ORDER BY "startedAt" DESC,"id"`;
      let cursor=null,seen=[],pages=0;
      do {
        const r=await get('both',cursor?'?after='+encodeURIComponent(cursor):'');assert.equal(r.status,200,JSON.stringify(r.data));check(r.data);
        assert.ok(r.data.stocktakes.length<=200);seen.push(...r.data.stocktakes.map(x=>x.id));cursor=r.data.nextCursor;pages++;assert.ok(pages<10);
      } while(cursor);
      assert.ok(pages>=3);assert.deepEqual(seen,expected.map(x=>x.id));assert.equal(new Set(seen).size,seen.length);
      const first=await get('read');assert.equal(first.status,200);assert.equal(first.data.stocktakes.length,200);assert.ok(first.data.stocktakes.every(x=>x.status==='DRAFT'));
      const second=await get('read','?after='+encodeURIComponent(first.data.nextCursor));assert.equal(second.status,200);assert.ok(second.data.stocktakes.every(x=>x.status==='DRAFT'));
      for(const hidden of ['history-f','history-other','history-foreign','missing']){const r=await get('read','?after='+hidden);assert.equal(r.status,409);assert.equal(r.data.stocktakes,undefined)}
      for(const suffix of ['?after=','?after[]=page-0001','?after=page-0001&after=page-0002','?after='+ 'x'.repeat(121),'?after=%27%20OR%201=1'])assert.equal((await get('both',suffix)).status,400,suffix);
      const injected=await get('both','?storeId=b1');assert.equal(injected.status,403);assert.equal(injected.data.stocktakes,undefined);
      const pageOne=await get('both');
      beforeInventoryList=()=>db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"='["inventory.read"]'::jsonb WHERE "userId"=${users.both.id}`;
      const stale=await get('both','?after='+pageOne.data.nextCursor);assert.equal(stale.status,409);assert.equal(stale.data.stocktakes,undefined);
      await db.$executeRaw`UPDATE "BackofficeStaffGrant" SET "capabilities"=${JSON.stringify(caps.both)}::jsonb WHERE "userId"=${users.both.id}`;
      beforeInventoryList=()=>db.$executeRaw`UPDATE "StoreLifecycleFence" SET "generation"="generation"+1 WHERE "storeId"='a1'`;
      assert.equal((await get('both')).status,409);
      assert.deepEqual(await db.$queryRaw`SELECT "id","quantity" FROM "StockMovement" ORDER BY "id"`,controls);
    });
  }finally{
    if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()});await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect();if(oldSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=oldSecret;
  }
});
