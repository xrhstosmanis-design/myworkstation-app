import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import test from "node:test";
import express from "express";

const isolated=()=>{try{const url=new URL(process.env.DATABASE_URL);return ["localhost","127.0.0.1","postgres"].includes(url.hostname)&&/test/i.test(url.pathname)}catch{return false}};

test("LAB receiver session on PostgreSQL: many orders, retries, cancellation, and refused calls",{skip:!isolated()},async t=>{
  process.env.INTEGRATION_CREDENTIALS_KEY||="synthetic-test-encryption-key";
  const {PrismaClient}=await import("@prisma/client"),admin=new PrismaClient(),schema="efood_receiver_"+crypto.randomUUID().replaceAll("-","");
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  t.after(async()=>{await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);await admin.$disconnect()});
  // The route uses the shared client, so point this test process at its own schema first.
  const url=new URL(process.env.DATABASE_URL);url.searchParams.set("schema",schema);process.env.DATABASE_URL=url.toString();
  const [{prisma},{default:router},{ensureStoreIntegrationSchema},{ensureEfoodIntegrationSchema},{ensureEfoodLabReceiverSchema,listEfoodLabReceiver}]=await Promise.all([
    import("../src/prisma.js"),import("../src/routes/efood-pelican-webhook.js"),import("../src/store-integration-bootstrap.js"),import("../src/efood-integration-bootstrap.js"),import("../src/integrations/efood/lab-receiver-postgres.js")]);
  const secret="mws_lab_receiver_test",hash=crypto.createHash("sha256").update(secret).digest("hex");
  const company={id:"lab-company"},store={id:"lab-store"};
  for(const sql of ['CREATE TABLE "Company"("id" text PRIMARY KEY,"name" text)','CREATE TABLE "Store"("id" text PRIMARY KEY,"name" text,"companyId" text REFERENCES "Company"("id") ON DELETE CASCADE)','CREATE TABLE "Product"("id" text PRIMARY KEY,"name" text,"companyId" text)','CREATE TABLE "StoreProduct"("productId" text,"storeId" text)',`INSERT INTO "Company" VALUES('lab-company','MYWORKSTATION LAB')`,`INSERT INTO "Store" VALUES('lab-store','ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ','lab-company')`])await prisma.$executeRawUnsafe(sql);
  const app=express();app.use(express.json());app.use("/efood",router);app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:error.message,code:error.code}));
  const server=http.createServer(app);await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await prisma.$disconnect()});
  await ensureStoreIntegrationSchema();await ensureEfoodIntegrationSchema();await ensureEfoodLabReceiverSchema(prisma);
  // The exact production startup inspection must accept the tables this route creates.
  const {projectPosCashPaperPriceCheckerCatalogue}=await import("../src/services/pos-cash-paper-price-checker-compatibility.js"),{selectedStoreLifecycleManifest}=await import("../src/services/store-lifecycle-manifest.js"),{posCashPaperProfile}=await import("./helpers/pos-cash-paper-compatibility-fixture.js");
  const manifest=selectedStoreLifecycleManifest({MWS_STORE_LIFECYCLE_PROFILE:posCashPaperProfile});
  const reviewed=await projectPosCashPaperPriceCheckerCatalogue(prisma,{...manifest,planHash:crypto.createHash("sha256").update(JSON.stringify(manifest)).digest("hex"),nodes:new Map(manifest.tables.map(node=>[node.name,node])),ordered:manifest.tables,preservedOperationalTables:manifest.preservedOperationalTables||[]},schema);
  for(const table of ["EfoodLabOrder","EfoodWebhookAttempt"])assert.ok(reviewed.knownTables.includes(table)&&reviewed.preservedOperationalTables.includes(table));
  const integrationId=crypto.randomUUID(),key=crypto.randomBytes(16).toString("hex"),opened=new Date(),expires=new Date(Date.now()+3600000),meta=JSON.stringify({vendorId:"9344842",receiverMode:"SESSION"});
  await prisma.$executeRaw`INSERT INTO "StoreIntegrationCredential" ("id","companyId","storeId","kind","providerName","environment","credentialsEnc","enabled","externalCallsEnabled","metadataJson","webhookKey","webhookSecretHash","webhookTestOpenedAt","webhookTestExpiresAt") VALUES (${integrationId},${company.id},${store.id},'EFOOD','efood','SANDBOX','synthetic',true,false,${meta}::jsonb,${key},${hash},${opened},${expires})`;
  const send=async(payload,auth=`Bearer ${secret}`)=>{const response=await fetch(`http://127.0.0.1:${server.address().port}/efood/pelican/${key}`,{method:"POST",headers:{"Content-Type":"application/json",...(auth?{Authorization:auth}:{})},body:JSON.stringify(payload)});return {status:response.status,body:await response.json()}};
  const order=(id,status,extra={})=>({order_id:id,order_code:`C-${id}`,status,client:{store_id:"9344842"},items:[{sku:"SKU-A",name:"A",pricing:{quantity:2}},{sku:"SKU-B",name:"B",pricing:{quantity:1}}],payment:{type:"PAID",order_total:9.2},customer:{phone:"PRIVATE_PHONE"},...extra});
  const list=()=>listEfoodLabReceiver(prisma,{companyId:company.id,storeId:store.id,integrationId});

  const first=await send(order("1","READY_FOR_PICKUP"));assert.equal(first.status,202,JSON.stringify(first.body));assert.equal(first.body.oneShot,false);assert.equal(first.body.labOrderRecorded,true);assert.equal(first.body.windowAutoLocked,false);
  assert.equal((await send(order("2","READY_FOR_PICKUP"))).status,202);
  const parallel=await Promise.all(Array.from({length:5},()=>send(order("3","READY_FOR_PICKUP"))));
  assert.deepEqual(parallel.map(row=>row.status).sort(),[200,200,200,200,202]);
  assert.equal((await send(order("1","READY_FOR_PICKUP",{sent_at:"later"}))).status,200);
  const conflict=await send(order("2","READY_FOR_PICKUP",{payment:{type:"PAID",order_total:1}}));assert.equal(conflict.status,409);assert.equal(conflict.body.code,"IDEMPOTENCY_HASH_CONFLICT");
  assert.equal((await send(order("1","CANCELLED"))).status,202);
  const ignored=await send(order("4","PICKING"));assert.equal(ignored.status,202);assert.equal(ignored.body.labOrderRecorded,false);
  assert.equal((await send(order("5","READY_FOR_PICKUP"),null)).status,401);
  assert.equal((await send(order("5","READY_FOR_PICKUP"),"Bearer wrong")).status,401);
  assert.equal((await send(order("5","READY_FOR_PICKUP",{client:{store_id:"other"}}))).status,409);

  const state=await list(),byId=Object.fromEntries(state.orders.map(row=>[row.externalOrderId,row]));
  assert.deepEqual(Object.keys(byId).sort(),["1","2","3"]);
  assert.equal(byId[1].status,"CANCELLED");assert.equal(byId[2].attention,"CONTENT_CHANGED");assert.equal(byId[2].totalCents,920);assert.equal(byId[3].lines.length,2);assert.equal(byId[3].unmatchedLines,2);
  assert.doesNotMatch(JSON.stringify(state),/PRIVATE_/);
  assert.deepEqual(state.attempts.filter(row=>row.outcome==="REJECTED").map(row=>row.code).sort(),["EFOOD_TEST_SECRET_INVALID","EFOOD_TEST_SECRET_REQUIRED","IDEMPOTENCY_HASH_CONFLICT","VENDOR_MISMATCH"]);

  await prisma.$executeRaw`UPDATE "StoreIntegrationCredential" SET "webhookTestExpiresAt"=NOW()-INTERVAL '1 minute' WHERE "id"=${integrationId}`;
  assert.equal((await send(order("6","READY_FOR_PICKUP"))).body.code,"EFOOD_TEST_WINDOW_EXPIRED");
  assert.equal((await list()).attempts[0].code,"EFOOD_TEST_WINDOW_EXPIRED");assert.equal((await list()).orders.length,3);
});
