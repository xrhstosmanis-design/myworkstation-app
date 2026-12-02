import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {registerWorkforceOperatorPermissionRoutes} from "../src/routes/operator-workforce-permissions.js";
import {createStaffAccount,linkWorkforceStaffAccount} from "../src/services/backoffice-staff-accounts.js";
import {revokeUnassignedPosSessions,workforcePosPin} from "../src/services/workforce-pos-account.js";

test("Backoffice links an existing account to only one employee and creates no duplicate person",async()=>{
  const owner={id:"owner",tokenType:"BACKOFFICE_USER",role:"OWNER",companyId:"company",sessionId:"session",sessionVersion:1};
  const employees=new Map([["employee",{id:"employee",fullName:"Canonical name",userId:null}],["second",{id:"second",fullName:"Another worker",userId:null}]]);
  const users=[],audit=[];
  const db={
    company:{findFirst:async()=>({id:"company"})},
    user:{create:async({data})=>{users.push(data);return {id:data.id};}},
    workforceEmployee:{
      findUnique:async({where})=>[...employees.values()].find(e=>e.userId===where.userId),
      update:async({where,data})=>Object.assign(employees.get(where.id),data),
    },
    $queryRaw:async(parts,...values)=>{
      const sql=parts.join("?");
      if(sql.includes('JOIN "UserSession"'))return values[0]==="owner"?[owner]:[];
      if(sql.includes('FROM "WorkforceEmployee"'))return values[1]==="company"&&employees.has(values[0])?[employees.get(values[0])]:[];
      if(sql.includes('FROM "BackofficeStaffAccount"'))return values[0]==="existing"&&values[1]==="company"?[{revision:4}]:[];
      if(sql.includes('FROM "BackofficeStaffGrant"'))return [];
      assert.fail(sql);
    },
    $executeRaw:async(parts,...values)=>{
      const sql=parts.join("?");
      if(sql.includes('INSERT INTO "BackofficeStaffAudit"'))audit.push(values[4]);
      return 1;
    },
  };
  db.$transaction=fn=>fn(db);
  const selected={accountId:"existing",expectedRevision:4};
  await assert.rejects(linkWorkforceStaffAccount(db,{...owner,id:"foreign"},"employee",selected),{status:403});
  await assert.rejects(linkWorkforceStaffAccount(db,owner,"employee",{...selected,expectedRevision:3}),{status:409});
  assert.deepEqual(await linkWorkforceStaffAccount(db,owner,"employee",selected),{id:"existing",revision:4});
  await linkWorkforceStaffAccount(db,owner,"employee",selected);
  await assert.rejects(linkWorkforceStaffAccount(db,owner,"second",selected),{status:409});
  await assert.rejects(createStaffAccount(db,owner,{username:"staff.demo",pin:"3846",grants:[]},{workforceEmployeeId:"employee"}),{status:409});
  const created=await createStaffAccount(db,owner,{username:"staff.new",pin:"5637",grants:[]},{workforceEmployeeId:"second"});
  assert.equal(employees.size,2);
  assert.equal(employees.get("second").userId,created.id);
  assert.deepEqual(users.map(u=>[u.id,u.fullName,u.role]),[[created.id,"Another worker","EMPLOYEE"]]);
  assert.deepEqual(audit,["WORKFORCE_ACCOUNT_LINKED","CREATED"]);
});

test("POS central editor bounds patches, ignores unlinked stores and preserves other settings",async t=>{
  async function exercise(prisma,execute){
    for(const sql of `
      CREATE TEMP TABLE "WorkforceEmployee" ("id" text,"companyId" text,"baseStoreId" text,"legacyEmployeeId" text UNIQUE,"active" bool,"fullName" text,"pinHash" text);
      CREATE TEMP TABLE "WorkforceEmployeeStoreAccess" ("id" text,"employeeId" text,"storeId" text,"active" bool);
      CREATE TEMP TABLE "Employee" ("id" text,"storeId" text,"active" bool,"fullName" text);
      CREATE TEMP TABLE "StoreOperatorCredential" ("id" text,"employeeId" text,"storeId" text,"companyId" text,"role" text,"displayName" text,
        "active" bool DEFAULT true,"pinHash" text,"createdBy" text);
      CREATE TEMP TABLE "StoreOperatorSession" ("id" text,"operatorId" text,"companyId" text,"storeId" text,"revokedAt" timestamptz);
      CREATE TEMP TABLE "StoreOperatorProfile" ("id" text,"companyId" text,"storeId" text,"employeeId" text,"posAccess" bool,
        "permissions" jsonb DEFAULT '{}',"backofficeMenu" jsonb DEFAULT '{}',"createdBy" text,"username" text,"updatedAt" timestamptz DEFAULT clock_timestamp(),UNIQUE ("storeId","employeeId"));
      INSERT INTO "WorkforceEmployee" VALUES ('workforce','company','store','legacy',true,'Same employee',null),('unlinked','company','store',null,true,'Other worker',null);
      INSERT INTO "WorkforceEmployeeStoreAccess" VALUES ('second','workforce','second',true),('third','workforce','third',true);
      INSERT INTO "Employee" VALUES ('legacy','store',true,'Same employee'),('other','store',true,'Other worker'),('second-employee','second',true,'Same employee');
      INSERT INTO "StoreOperatorCredential" ("id","employeeId","storeId","companyId","role","displayName","pinHash") VALUES
        ('operator','legacy','store','company','MANAGER','Existing','base-v1'),('candidate','other','store','company','EMPLOYEE','Candidate',null),
        ('second-operator','second-employee','second','company','MANAGER','Existing at second','local-pin');
      INSERT INTO "StoreOperatorProfile" ("id","companyId","storeId","employeeId","posAccess","permissions","backofficeMenu","username")
        VALUES ('profile','company','store','legacy',true,'{"cash":true,"retainedFlag":true}','{"orders":true,"otherMenu":false}','original');
    `.split(";").map(s=>s.trim()).filter(Boolean))await execute(sql);
    const workforceEmployee=tx=>({
      findUnique:async({where})=>(await tx.$queryRaw`
        SELECT "id" FROM "WorkforceEmployee" WHERE "legacyEmployeeId"=${where.legacyEmployeeId}`)[0],
      update:async({where,data})=>tx.$executeRaw`
        UPDATE "WorkforceEmployee" SET "legacyEmployeeId"=${data.legacyEmployeeId} WHERE "id"=${where.id}`,
    });
    const runtime={...prisma,$transaction:fn=>prisma.$transaction(tx=>fn({
      $queryRaw:tx.$queryRaw.bind(tx),$executeRaw:tx.$executeRaw.bind(tx),workforceEmployee:workforceEmployee(tx),
      employee:{create:async({data})=>{
        const id="activated-employee";
        await tx.$executeRaw`INSERT INTO "Employee" VALUES (${id},${data.storeId},true,${data.fullName})`;
        return {id};
      }},
    }))};
    const handlers={},audits=[];
    const capture=method=>(path,handler)=>{handlers[method]=handler;};
    registerWorkforceOperatorPermissionRoutes({get:capture("GET"),put:capture("PUT"),patch:capture("PATCH"),post:capture("POST")},{
      prisma:runtime,route:handler=>async(req,res)=>{
        try{await handler(req,res);}catch(e){if(!e.status&&e.name!=="ZodError")throw e;res.status(e.status??400).json({error:e.message});}
      },scopedStore:async(req,id)=>({id,companyId:req.user.companyId}),audit:async event=>audits.push(event),
    });
    const base={params:{storeId:"store",workforceId:"workforce"},user:{id:"owner",companyId:"company"}};
    async function send(method,extra={}){
      const res={code:200,body:null,set(){return this;},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
      await handlers[method]({...base,...extra},res);
      return res;
    }
    const initial=(await send("GET")).body;
    assert.equal(initial.linked,true);
    assert.deepEqual(initial.permissions,{cash:true});
    assert.deepEqual(initial.backofficeMenu,{orders:true});
    const patch={revision:initial.revision,posAccess:true,permissions:{supplierComparisonPos:true},backofficeMenu:{orders:false}};
    assert.equal((await send("PATCH",{body:{...patch,permissions:{forged:true}}})).code,400);
    assert.equal((await send("PATCH",{body:patch,params:{...base.params,storeId:"foreign"}})).code,404);
    assert.equal((await send("PATCH",{body:patch,user:{...base.user,companyId:"foreign"}})).code,404);
    assert.equal((await send("PATCH",{body:patch})).code,200);
    assert.equal((await send("PATCH",{body:patch})).code,409);
    const unlinked={...base.params,workforceId:"unlinked"};
    assert.deepEqual((await send("GET",{params:unlinked})).body.linkableOperators.map(x=>x.id),["candidate"]);
    assert.equal((await send("PUT",{params:{...unlinked,storeId:"foreign"},body:{operatorId:"candidate"}})).code,404);
    assert.equal((await send("PUT",{params:unlinked,body:{operatorId:"operator"}})).code,409);
    assert.equal((await send("PUT",{params:unlinked,body:{operatorId:"candidate"}})).body.linked,true);
    assert.deepEqual((await send("GET",{params:unlinked})).body.permissions,{});
    const profile=await prisma.$queryRaw`SELECT "employeeId","username","permissions","backofficeMenu" FROM "StoreOperatorProfile"`;
    assert.deepEqual(profile,[{employeeId:"legacy",username:"original",permissions:{cash:true,retainedFlag:true,supplierComparisonPos:true},backofficeMenu:{orders:false,otherMenu:false}}]);
    assert.deepEqual(audits.map(event=>[event.operatorId,event.eventType]),
      [["operator","WORKFORCE_POS_RIGHTS_UPDATED"],["candidate","WORKFORCE_POS_OPERATOR_LINKED"]]);

    const second={...base.params,storeId:"second"},third={...base.params,storeId:"third"};
    assert.equal((await send("GET",{params:second})).body.canActivate,true);
    assert.equal((await send("POST",{params:second})).code,409,"same-name record requires explicit selection");
    assert.equal((await send("PUT",{params:second,body:{operatorId:"second-operator"}})).body.role,"MANAGER");
    assert.deepEqual(await workforcePosPin(prisma,{employeeId:"second-employee",companyId:"company",storeId:"second",pinHash:"local-pin"}),
      {allowed:true,pinHash:"local-pin"});
    const activated=(await send("POST",{params:third})).body;
    assert.equal(activated.linked,true);
    assert.equal(activated.role,"EMPLOYEE");
    assert.equal(activated.posAccess,false);
    assert.deepEqual(activated.permissions,{});
    assert.deepEqual((await send("POST",{params:third})).body,activated);
    const thirdPatch={revision:activated.revision,posAccess:true,permissions:{inventoryPos:true},backofficeMenu:{}};
    assert.deepEqual((await send("PATCH",{params:third,body:thirdPatch})).body.permissions,{inventoryPos:true});
    assert.deepEqual((await send("GET")).body.permissions,{cash:true,supplierComparisonPos:true});
    const thirdLogin={employeeId:"activated-employee",companyId:"company",storeId:"third",pinHash:null};
    assert.deepEqual(await workforcePosPin(prisma,thirdLogin),{allowed:true,pinHash:"base-v1"});
    const auth=await readFile(new URL("../src/middleware/auth.js",import.meta.url),"utf8");
    const start=auth.indexOf('(NOT COALESCE(p."permissions"?\'workforcePosLink\',false) OR EXISTS');
    const end=auth.indexOf('AS "workforceStoreAllowed"',start)+'AS "workforceStoreAllowed"'.length;
    assert.ok(start>=0&&end>start,"live operator authentication must include store membership");
    const liveGate=()=>execute(`INSERT INTO "GateAssertion"
      SELECT ${auth.slice(start,end)} FROM "StoreOperatorCredential" c
      LEFT JOIN "StoreOperatorProfile" p ON p."employeeId"=c."employeeId" AND p."companyId"=c."companyId" AND p."storeId"=c."storeId"
      WHERE c."employeeId"='activated-employee'`);
    // Both database adapters use the same SELECT expression as the session middleware.
    await execute(`CREATE TEMP TABLE "GateAssertion" ("workforceStoreAllowed" bool)`);
    await liveGate();
    await execute(`UPDATE "StoreOperatorCredential" SET "pinHash"='base-v2' WHERE "id"='operator'`);
    assert.deepEqual(await workforcePosPin(prisma,thirdLogin),{allowed:true,pinHash:"base-v2"});
    await execute(`INSERT INTO "StoreOperatorSession" SELECT "id","id","companyId","storeId",NULL FROM "StoreOperatorCredential"`);
    await execute(`UPDATE "WorkforceEmployeeStoreAccess" SET "active"=false WHERE "id"='third'`);
    await revokeUnassignedPosSessions(prisma,"company","workforce");
    await liveGate();
    assert.deepEqual(await prisma.$queryRaw`SELECT "workforceStoreAllowed" FROM "GateAssertion" ORDER BY "workforceStoreAllowed"`,
      [{workforceStoreAllowed:false},{workforceStoreAllowed:true}]);
    assert.equal((await workforcePosPin(prisma,thirdLogin)).allowed,false);
    assert.equal((await send("GET",{params:third})).body.linked,false);
    assert.equal((await send("POST",{params:third})).code,404);
    const revoked=await prisma.$queryRaw`SELECT "storeId" FROM "StoreOperatorSession" WHERE "revokedAt" IS NOT NULL`;
    assert.deepEqual(revoked,[{storeId:"third"}]);
  }
  if(process.env.DATABASE_URL){
    const url=new URL(process.env.DATABASE_URL);
    assert.ok(["localhost","127.0.0.1","[::1]"].includes(url.hostname));
    assert.match(url.pathname,/\/[^/]+_test$/);
    assert.equal(process.env.NODE_ENV,"test");
    const {PrismaClient}=await import("@prisma/client");
    const db=new PrismaClient();
    try{
      await db.$transaction(async tx=>exercise({$queryRaw:tx.$queryRaw.bind(tx),$executeRaw:tx.$executeRaw.bind(tx),$transaction:fn=>fn(tx)},
        sql=>tx.$executeRawUnsafe(sql)),{timeout:25000});
    }finally{await db.$disconnect();}
    return;
  }
  const engine=await import("@electric-sql/pglite").catch(error=>{
    if(error.code!=="ERR_MODULE_NOT_FOUND"||!error.message.includes("Cannot find package '@electric-sql/pglite'"))throw error;
    return null;
  });
  if(!engine){t.skip("Requires isolated PostgreSQL or locally installed PGlite.");return;}
  const pg=new engine.PGlite();
  const db=client=>{
    const query=(parts,...values)=>client.query(parts.map((part,index)=>index?"$"+index+part:part).join(""),values);
    return {$queryRaw:async(...args)=>(await query(...args)).rows,$executeRaw:async(...args)=>(await query(...args)).affectedRows};
  };
  try{
    await exercise({...db(pg),$transaction:fn=>pg.transaction(tx=>fn(db(tx)))},sql=>pg.exec(sql));
  }finally{await pg.close();}
});
