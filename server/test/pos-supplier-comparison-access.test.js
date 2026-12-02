import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {registerWorkforceSupplierComparisonRoutes} from "../src/routes/operator-workforce-supplier-comparison.js";

function response(){
  return {statusCode:200,status(code){this.statusCode=code;return this;},
    set(key,value){this[key]=value;return this;},json(body){this.body=body;return this;}};
}

test("POS report requires the current operator's store and explicit right before and after the read",async()=>{
  const source=await readFile(new URL("../src/routes/store-pos-catalog.js",import.meta.url),"utf8");
  const start=source.indexOf('router.get("/stores/:storeId/supplier-comparison"');
  const stop=source.indexOf('router.get("/stores/:storeId/margin-warnings"',start);
  const prisma={};
  let handler,currentRight=true,reads=0;
  const router={get(path,moduleGuard,read){handler=read;}};
  const read=async(db,scope)=>{
    assert.equal(db,prisma);
    assert.deepEqual(scope,{companyId:"own-company",storeId:"own-store",comparableOnly:true});
    reads++;
    return [{productId:"synthetic-product"}];
  };
  new Function("router","prisma","readSupplierComparison","operatorAccess",source.slice(start,stop))(
    router,prisma,read,async()=>({supplierComparisonPos:currentRight}));
  const user={tokenType:"STORE_OPERATOR",storeId:"own-store",companyId:"own-company"};
  const request={params:{storeId:"own-store"},user,storeOperatorAccess:{supplierComparisonPos:true},
    storeOperatorStore:{id:"own-store",companyId:"own-company"}};
  async function get(changes={}){
    const res=response();
    await handler({...request,...changes},res,err=>{throw err});
    return res;
  }
  for(const scope of [
    {user:{...user,tokenType:"BACKOFFICE_USER"}},{user:{...user,companyId:"foreign"}},
    {user:{...user,storeId:"other"}},{params:{storeId:"other"}},{storeOperatorStore:null},
    {storeOperatorAccess:{}},{storeOperatorAccess:{supplierComparisonPos:"true"}},
  ])assert.equal((await get(scope)).statusCode,403);
  assert.equal(reads,0);
  const result=await get();
  assert.equal(result["Cache-Control"],"private, no-store");
  assert.deepEqual(result.body,[{productId:"synthetic-product"}]);
  currentRight=false;
  assert.equal((await get()).statusCode,403);
  assert.equal(reads,2);
});

async function exerciseWorkforcePermission(prisma,execute){
    for(const sql of `
      CREATE TABLE "WorkforceEmployee" ("id" text,"companyId" text,"baseStoreId" text,"legacyEmployeeId" text,"active" bool);
      CREATE TABLE "Employee" ("id" text,"storeId" text,"active" bool);
      CREATE TABLE "StoreOperatorCredential" ("id" text,"employeeId" text,"storeId" text,"companyId" text,"active" bool);
      CREATE TABLE "StoreOperatorProfile" ("id" text,"companyId" text,"storeId" text,"employeeId" text,
        "permissions" jsonb,"createdBy" text,"updatedAt" timestamptz,UNIQUE ("storeId","employeeId"));
      INSERT INTO "WorkforceEmployee" VALUES ('workforce','company','store','legacy',true),('unlinked','company','store',null,true);
      INSERT INTO "Employee" VALUES ('legacy','store',true),('other','store',true);
      INSERT INTO "StoreOperatorCredential" VALUES ('operator','legacy','store','company',true),('other','other','store','company',true);
    `.split(";").map(statement=>statement.trim()).filter(Boolean)){
      await execute(sql.replace(/^CREATE TABLE/,"CREATE TEMP TABLE"));
    }
    const implementation={},events=[];
    registerWorkforceSupplierComparisonRoutes({
      get(path,handler){implementation.GET=handler;},patch(path,handler){implementation.PATCH=handler;}
    },{
      prisma,route:handler=>async(req,res)=>{
        try{await handler(req,res);}catch(error){res.status(error.status??400).json({error:error.message});}
      },scopedStore:async(req,id)=>({id,companyId:req.user.companyId}),
      audit:async(event,tx)=>{assert.notEqual(tx,prisma);events.push(event);}
    });
    const request={user:{id:"admin",companyId:"company"},params:{storeId:"store",workforceId:"workforce"},body:{enabled:true}};
    async function send(method,extra={}){
      const res=response();
      await implementation[method]({...request,...extra},res);
      return res;
    }
    assert.deepEqual((await send("GET")).body,{enabled:false});
    assert.equal((await send("PATCH",{body:{enabled:"true"}})).statusCode,400);
    for(const changes of [{user:{id:"admin",companyId:"foreign"}},
      {params:{...request.params,storeId:"other"}},{params:{...request.params,workforceId:"unlinked"}}]){
      assert.equal((await send("PATCH",changes)).statusCode,404);
    }
    assert.deepEqual((await send("PATCH")).body,{enabled:true});
    await execute(`UPDATE "StoreOperatorProfile" SET "permissions"="permissions"||'{"cash":true}'`);
    assert.deepEqual((await send("PATCH",{body:{enabled:false}})).body,{enabled:false});
    const profile=await prisma.$queryRaw`SELECT "employeeId","permissions" FROM "StoreOperatorProfile"`;
    assert.deepEqual(profile,[{employeeId:"legacy",permissions:{supplierComparisonPos:false,cash:true}}]);
    assert.deepEqual(events.map(event=>[event.operatorId,event.details.enabled]),[["operator",true],["operator",false]]);
}

test("Workforce toggles only the exact existing operator profile",{timeout:30000},async t=>{
  if(process.env.DATABASE_URL){
    const database=new URL(process.env.DATABASE_URL);
    assert.ok(["localhost","127.0.0.1","[::1]"].includes(database.hostname));
    assert.match(database.pathname,/\/[^/]+_test$/);
    assert.equal(process.env.NODE_ENV,"test");
    const {PrismaClient}=await import("@prisma/client");
    const db=new PrismaClient();
    try{
      await db.$transaction(async tx=>{
        await exerciseWorkforcePermission({$queryRaw:tx.$queryRaw.bind(tx),$transaction:fn=>fn(tx)},
          sql=>tx.$executeRawUnsafe(sql));
      },{timeout:25000});
    }finally{await db.$disconnect();}
    return;
  }
  const engine=await import("@electric-sql/pglite").catch(error=>{
    if(error.code!=="ERR_MODULE_NOT_FOUND"||!error.message.includes("Cannot find package '@electric-sql/pglite'"))throw error;
    return null;
  });
  if(!engine){t.skip("Requires the isolated PostgreSQL fixture or optional local PGlite.");return;}
  const pg=new engine.PGlite();
  const db=client=>{
    const query=(parts,...values)=>client.query(parts.map((part,index)=>index?"$"+index+part:part).join(""),values);
    return {$queryRaw:async(...args)=>(await query(...args)).rows,$executeRaw:async(...args)=>(await query(...args)).affectedRows};
  };
  try{
    await exerciseWorkforcePermission({...db(pg),$transaction:fn=>pg.transaction(tx=>fn(db(tx)))},sql=>pg.exec(sql));
  }finally{await pg.close();}
});
