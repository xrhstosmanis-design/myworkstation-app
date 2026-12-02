import assert from "node:assert/strict";
import test from "node:test";
import {registerWorkforceOperatorPermissionRoutes} from "../src/routes/operator-workforce-permissions.js";
import {createStaffAccount,linkWorkforceStaffAccount} from "../src/services/backoffice-staff-accounts.js";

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
      CREATE TEMP TABLE "WorkforceEmployee" ("id" text,"companyId" text,"baseStoreId" text,"legacyEmployeeId" text UNIQUE,"active" bool);
      CREATE TEMP TABLE "Employee" ("id" text,"storeId" text,"active" bool);
      CREATE TEMP TABLE "StoreOperatorCredential" ("id" text,"employeeId" text,"storeId" text,"companyId" text,"role" text,"displayName" text,"active" bool);
      CREATE TEMP TABLE "StoreOperatorProfile" ("id" text,"companyId" text,"storeId" text,"employeeId" text,"posAccess" bool,
        "permissions" jsonb,"backofficeMenu" jsonb,"createdBy" text,"username" text,"updatedAt" timestamptz DEFAULT clock_timestamp(),UNIQUE ("storeId","employeeId"));
      INSERT INTO "WorkforceEmployee" VALUES ('workforce','company','store','legacy',true),('unlinked','company','store',null,true);
      INSERT INTO "Employee" VALUES ('legacy','store',true),('other','store',true);
      INSERT INTO "StoreOperatorCredential" VALUES ('operator','legacy','store','company','MANAGER','Existing',true),('candidate','other','store','company','EMPLOYEE','Candidate',true);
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
    }))};
    const handlers={},audits=[];
    const capture=method=>(path,handler)=>{handlers[method]=handler;};
    registerWorkforceOperatorPermissionRoutes({get:capture("GET"),put:capture("PUT"),patch:capture("PATCH")},{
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
  }
  if(process.env.DATABASE_URL){
    const url=new URL(process.env.DATABASE_URL);
    assert.ok(["localhost","127.0.0.1","[::1]"].includes(url.hostname));
    assert.match(url.pathname,/\/[^/]+_test$/);
    assert.equal(process.env.NODE_ENV,"test");
    const {PrismaClient}=await import("@prisma/client");
    const db=new PrismaClient();
    try{
      await db.$transaction(async tx=>exercise({$queryRaw:tx.$queryRaw.bind(tx),$transaction:fn=>fn(tx)},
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
