import * as payTimeline from '../src/workforce-pay-timeline.js';
import {payrollWorkDate} from '../src/workforce-v2-payroll.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import express from 'express';
import {z} from 'zod';
import bcrypt from 'bcryptjs';
import {ensureWorkforceSchema} from '../src/ensure-workforce-v2-schema.js';
import * as posAccount from '../src/services/workforce-pos-account.js';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
const read=path=>readFile(new URL(path,import.meta.url),'utf8');

test('copying permissions skips closed logins and start closes the known one',async()=>{
  const operators=await read('../src/routes/operator-management-v2.js'),copy=operators.slice(operators.indexOf('operators/copy-permissions"'),operators.indexOf('router.post("/stores/:storeId/operators",'));
  assert.match(copy,/c\."active"=TRUE/);assert.doesNotMatch(copy,/SET[^`]*"active"=TRUE/);
  const start=JSON.parse(await read('../../package.json')).scripts.start;
  assert.ok(start.indexOf('close-tsitsika-till-login.js')>start.indexOf('ensure-workforce-v2-schema.js'));
});

test('the employee card closes the till login and nothing reopens it by accident',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{closeLogin,PERSON}=await import('../scripts/close-tsitsika-till-login.js');
  const schema='login_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);let server;
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await run('CREATE TABLE "Company" ("id" text PRIMARY KEY)');await run('CREATE TABLE "Store" ("id" text PRIMARY KEY,"companyId" text)');
    await run(`CREATE TYPE "EmployeeType" AS ENUM ('PERMANENT','TEMPORARY')`);
    await run(`CREATE TABLE "Employee" ("id" text PRIMARY KEY,"fullName" text NOT NULL,"phone" text,"email" text,"position" text,"type" "EmployeeType" NOT NULL DEFAULT 'PERMANENT',"active" boolean NOT NULL DEFAULT true,"maxDaysPerWeek" int NOT NULL DEFAULT 5,"allowSixthDay" boolean NOT NULL DEFAULT false,"maxHoursPerWeek" int NOT NULL DEFAULT 40,"storeId" text NOT NULL,"userId" text,"createdAt" timestamp(3) NOT NULL DEFAULT now(),"updatedAt" timestamp(3) NOT NULL DEFAULT now())`);
    await run('CREATE TABLE "CashShiftSession" ("id" text,"storeId" text,"openedBy" text,"status" text)');
    const logins=await read('../src/routes/store-operators.js'),profiles=await read('../src/routes/operator-management-v2.js');
    for(const [text,name] of [[logins,'StoreOperatorCredential'],[logins,'StoreOperatorAudit'],[logins,'StoreOperatorSession'],[profiles,'StoreOperatorProfile']]){const at=text.indexOf(`CREATE TABLE IF NOT EXISTS "${name}"`);assert.ok(at>0,name);await run(text.slice(at,text.indexOf('`',at)))}
    await ensureWorkforceSchema(db);
    const company=PERSON.companyId,store=PERSON.baseStoreId;
    await run(`INSERT INTO "Company" VALUES('${company}')`);await run(`INSERT INTO "Store" VALUES('${store}','${company}')`);
    const person=async(id,active=true)=>{
      await run(`INSERT INTO "Employee"("id","fullName","storeId") VALUES('e-${id}','${id}','${store}')`);
      await db.workforceEmployee.create({data:{id,companyId:company,baseStoreId:store,legacyEmployeeId:'e-'+id,fullName:id,active,pinHash:'card-pin'}});
      await run(`INSERT INTO "StoreOperatorCredential" ("id","companyId","storeId","employeeId","displayName","pinHash","createdBy") VALUES('o-${id}','${company}','${store}','e-${id}','${id}','till-pin','x')`);
    };
    await person('ana');await person('bob');await person(PERSON.id,false);
    await db.workforceEmployee.create({data:{id:'new',companyId:company,baseStoreId:store,fullName:'new',pinHash:'card-pin'}});
    await db.workforceEmployee.create({data:{id:'gone',companyId:company,baseStoreId:store,fullName:'gone',pinHash:'card-pin',active:false}});
    const login=async id=>(await db.$queryRawUnsafe(`SELECT "active","pinHash" FROM "StoreOperatorCredential" WHERE "id"='o-${id}'`))[0];

    // to_regclass('public…') is the production lookup; the isolated schema answers it here.
    const source=(await read('../src/routes/platform-workforce-v2-employees.js')).replaceAll(`to_regclass('public."StoreOperatorCredential"')`,`to_regclass('"StoreOperatorCredential"')`).replace(/^import [\s\S]*?;\s*$/gm,'').replace('export default router;','return router;');
    const deps={...payTimeline,payrollWorkDate,crypto,bcrypt,z,Router:express.Router,prisma:db,...posAccount,confirmed:z.literal(true),requireStaffAction:async()=>{},requireStaffGrant:async()=>{},staffError:()=>Error('staff'),
      audit:async()=>{},cleanText:value=>value,contextFor:async()=>({company:{id:company},store:{id:store,name:'Fixture'}}),employeeInclude:undefined,isSuperAdmin:()=>true,storesForContext:async()=>[{id:store}],serializeEmployee:row=>({id:row.id}),serializeEmployeeRead:row=>row,employeeReadSelection:()=>({}),
      employeeResponse:async(_company,id)=>{const row=await db.workforceEmployee.findUnique({where:{id}});return {id,active:row.active}},loadEmployee:async(_req,_context,id)=>db.workforceEmployee.findUnique({where:{id}}),
      employeeSchema:z.any(),ensureEmployeeNameAvailable:async()=>{},validateEmployeeReferences:async()=>({}),createLegacyWorkCardCode:()=>'L',createWorkCardCode:()=>'C',workCardHash:value=>'h'+value,workCardLast4:()=>'0000',
      createChatStaffInvitation:()=>(_req,_res,next)=>next(),chatEnabled:()=>false,companyModuleState:async()=>({}),effectiveModuleEnabled:()=>false,assertRemunerationCanBeDeferred:()=>{},syncLegacyEmployeeName:async()=>{}};
    const app=express();app.use(express.json());app.use((req,_res,next)=>{req.user={id:'owner',role:'OWNER'};next()});app.use(new Function(...Object.keys(deps),source)(...Object.values(deps)));
    app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:error.message}));
    server=await new Promise(resolve=>{const handle=app.listen(0,'127.0.0.1',()=>resolve(handle))});
    const call=async(method,path,body)=>{const response=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json()}};
    const status=(id,active)=>call('PATCH',`/${id}/status`,{active,confirmed:true,reason:'Synthetic'});

    await run(`INSERT INTO "CashShiftSession" VALUES('s','${store}','o-ana','OPEN')`);
    const busy=await status('ana',false);assert.equal(busy.status,409);assert.match(busy.body.error,/ανοιχτή βάρδια/);
    assert.equal((await db.workforceEmployee.findUnique({where:{id:'ana'}})).active,true,'an open shift changes nothing');assert.equal((await login('ana')).active,true);
    await run(`UPDATE "CashShiftSession" SET "status"='CLOSED'`);
    const off=await status('ana',false);assert.equal(off.status,200,JSON.stringify(off.body));assert.equal(off.body.tillLogins,1);assert.equal((await login('ana')).active,false);assert.equal((await login('bob')).active,true);

    const spans=async()=>(await db.$queryRaw`SELECT "spans" FROM "WorkforcePayTimeline" WHERE "employeeId"='ana'`)[0].spans;
    assert.deepEqual(await spans(),[{from:null,to:payrollWorkDate(new Date())}],'the last day is kept for the payroll');
    const list=await call('GET','/?includeInactive=true');assert.equal(list.status,200,JSON.stringify(list.body));
    assert.deepEqual(await login('ana'),{active:false,pinHash:'till-pin'},'opening the list does not reopen a login');
    assert.deepEqual(await login('bob'),{active:true,pinHash:'till-pin'},'or undo a PIN changed for the till');
    const created=await db.$queryRawUnsafe(`SELECT "displayName","active" FROM "StoreOperatorCredential" WHERE "displayName" IN ('new','gone')`);
    assert.deepEqual(created,[{displayName:'new',active:true}],'only an active employee gets a missing login');

    const on=await status('ana',true);assert.equal(on.body.tillLogins,1);assert.equal((await login('ana')).active,true,'reactivation restores what it closed');assert.deepEqual(await spans(),[],'undone the same day');
    await run(`UPDATE "StoreOperatorCredential" SET "active"=false WHERE "id"='o-bob'`);
    assert.equal((await call('POST','/bob/work-card')).status,409,'a card does not reopen a closed login');
    await status('bob',false);assert.equal((await status('bob',true)).body.tillLogins,0);assert.equal((await login('bob')).active,false,'a login closed by the operators screen stays closed');

    assert.equal((await login(PERSON.id)).active,true);
    assert.deepEqual(await db.$transaction(closeLogin),{done:false,closed:1});assert.equal((await login(PERSON.id)).active,false);
    assert.equal((await db.$transaction(closeLogin)).done,true);
  }finally{if(server)await new Promise(resolve=>server.close(resolve));await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
