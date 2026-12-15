import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('native paid issuance SQL/HTTP: mixed basket, encryption, receipt gate, once-only dispatch and scoped recovery',{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema='netlink_paid_'+randomUUID().replaceAll('-','');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()});
 const oldKey=process.env.INTEGRATION_CREDENTIALS_KEY,oldEnabled=process.env.NETLINK_ENABLE_EXECUTE,oldProof=process.env.NETLINK_REQUIRE_PREPAYMENT_PROOF;
 process.env.INTEGRATION_CREDENTIALS_KEY='synthetic-paid-issuance-test-key';process.env.NETLINK_ENABLE_EXECUTE='true';process.env.NETLINK_REQUIRE_PREPAYMENT_PROOF='true';
 let server;let calls=0;let providerFailure=false;let limits={dayLimitBalance:100,weekLimitBalance:100};
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  for(const sql of [
   'CREATE TABLE "Product"("id" text PRIMARY KEY,"companyId" text,"name" text,"sku" text,"vatRate" numeric,"trackStock" boolean,"salePrice" numeric,"active" boolean)',
   'CREATE TABLE "StoreProduct"("productId" text,"storeId" text,"salePrice" numeric,"active" boolean)',
   'CREATE TABLE "Sale"("id" text PRIMARY KEY,"companyId" text,"storeId" text,"clientTransactionId" text,"status" text,"fiscalStatus" text,"total" numeric,"discount" numeric DEFAULT 0,"occurredAt" timestamp DEFAULT now())',
   'CREATE TABLE "SaleLine"("id" text PRIMARY KEY,"saleId" text,"productId" text,"quantity" numeric,"unitPrice" numeric,"discount" numeric DEFAULT 0,"lineTotal" numeric)',
   'CREATE TABLE "Payment"("saleId" text,"method" text,"amount" numeric)',
   'CREATE TABLE "RbsCapDriverV1Request"("companyId" text,"storeId" text,"saleId" text,"clientTransactionId" text,"status" text,"paymentMethod" text,"operatorOutcome" text,"checkoutJson" jsonb)',
   'CREATE TABLE "FiscalDocument"("id" text,"saleId" text,"status" text,"fiscalNumber" text,"issuedAt" timestamp)',
   'CREATE TABLE "StoreIntegrationCredential"("companyId" text,"storeId" text,"kind" text,"accountHint" text,"enabled" boolean,"updatedAt" timestamptz DEFAULT now())',
   'CREATE TABLE "StoreOperatorAudit"("id" text,"companyId" text,"storeId" text,"operatorId" text,"actorId" text,"eventType" text,"details" jsonb)'
  ])await db.$executeRawUnsafe(sql);
  for(const name of ['20260825130500_netlink_prepaid_storage','20260826210000_netlink_fiscal_receipt_gate','20261125130000_netlink_paid_issuance','20261125154500_netlink_numeric_request_id']){const sql=await readFile(new URL(`../prisma/migrations/${name}/migration.sql`,import.meta.url),'utf8');for(const statement of sql.replace(/--[^\n]*/g,'').split(';').map(s=>s.trim()).filter(Boolean))await db.$executeRawUnsafe(statement)}
  const {ensureNetlinkPaidIssuanceSchema}=await import('../src/integrations/netlink/paid-issuance-schema.js');
  await ensureNetlinkPaidIssuanceSchema(db);await ensureNetlinkPaidIssuanceSchema(db);
  await db.$executeRaw`INSERT INTO "Product" VALUES('value','company','Card accounting','VALUE',0,false,0,true),('fee','company','Service accounting','FEE',24,false,.5,true)`;
  await db.$executeRaw`INSERT INTO "StoreProduct" VALUES('value','store',0,true),('fee','store',.5,true)`;
  await db.$executeRaw`INSERT INTO "NetlinkStoreConfig"("storeId","companyId","saleProductId","serviceFeeProductId") VALUES('store','company','value','fee')`;
  const provider=()=>({limits:async()=>({data:limits}),menu:async()=>({groups:[{products:[{productId:'card10',title:'Synthetic card 10€',flow:'execute'}]}]}),execute:async(productId,body)=>{calls++;if(providerFailure)throw Error('SYNTHETIC TRANSPORT FAILURE');await new Promise(resolve=>setTimeout(resolve,25));return {data:{requestId:body.requestId,transactionId:'synthetic-tx-'+body.requestId,amount:10,lines:['PRIVATE-SYNTHETIC-PIN']}}}});
  const express=(await import('express')).default,{createPaidNetlinkRouter}=await import('../src/routes/netlink-paid-issuance.js');
  const app=express();app.use(express.json());app.use((req,res,next)=>{req.user={id:req.headers['x-test-user']||'operator',role:req.headers['x-test-user']==='manager'?'MANAGER':'EMPLOYEE',companyId:req.headers['x-test-user']==='cashier-company'?'other-company':'company',...((req.headers['x-test-user']||'').startsWith('cashier-')?{tokenType:'STORE_OPERATOR',storeId:req.headers['x-test-user']==='cashier-foreign'?'foreign':'store'}:{})};next()});
  app.use(createPaidNetlinkRouter({db,provider,storeFor:async(req,id)=>{if(id!=='store'||req.user.companyId!=='company'||req.user.tokenType==='STORE_OPERATOR'&&req.user.storeId!==id)throw Object.assign(Error('scope'),{status:403})}}));
  app.use((error,req,res,next)=>res.status(error.status||(error.name==='ZodError'?400:500)).json({error:error.message,code:error.code}));
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  const request=async(path,body,user='operator',method='POST')=>{const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json','x-test-user':user},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,cache:r.headers.get('cache-control'),body:await r.json()}};
  // A balance read exposes only the selected store's validated values, without executing a product.
  const balance=await request('/issuance-limits?storeId=store',null,'cashier-store','GET');
  assert.equal(balance.status,200);assert.equal(balance.cache,'no-store');
  assert.equal(balance.body.dayLimitBalanceCents,10000);assert.equal(balance.body.weekLimitBalanceCents,10000);
  assert.match(balance.body.asOf,/^\d{4}-\d{2}-\d{2}T/);assert.equal(calls,0);
  assert.equal((await request('/issuance-limits?storeId=store',null,'cashier-foreign','GET')).status,403);
  assert.equal((await request('/issuance-limits?storeId=store',null,'cashier-company','GET')).status,403);
  limits={dayLimitBalance:null,weekLimitBalance:100};assert.equal((await request('/issuance-limits?storeId=store',null,'cashier-store','GET')).status,502);
  limits={dayLimitBalance:100,weekLimitBalance:100};
  const checkoutId=randomUUID(),ids=[randomUUID(),randomUUID()];
  const cards=[];for(const requestId of ids){const r=await request('/issuance-intents',{storeId:'store',requestId,checkoutId,productId:'card10'});assert.equal(r.status,201);assert.equal(r.body.items.length,2);cards.push(r.body)}
  const limitPath=`/issuance-checkouts/${checkoutId}/check-limits`;
  const limitBody={storeId:'store',requestIds:ids};
  const financialSnapshot=async()=>(await db.$queryRaw`SELECT
   (SELECT COUNT(*)::int FROM "Sale") AS sales,
   (SELECT COUNT(*)::int FROM "Payment") AS payments,
   (SELECT COUNT(*)::int FROM "RbsCapDriverV1Request") AS terminalRequests,
   (SELECT COUNT(*)::int FROM "NetlinkTransaction" WHERE "cashReceivedAt" IS NOT NULL) AS cashConfirmations
  `)[0];
  const cashPath=`/issuance-checkouts/${checkoutId}/cash-received`;
  const cashBody={storeId:'store',received:true,amount:27,requestIds:ids};
  const pristine=await financialSnapshot();
  assert.equal((await request(cashPath,cashBody)).body.code,'NETLINK_PREPAYMENT_PROOF_REQUIRED');
  assert.deepEqual(await financialSnapshot(),pristine);
  for(const [dayLimitBalance,weekLimitBalance,message] of [[0,0,/ημερήσιο.*εβδομαδιαίο/],[0,100,/ημερήσιο/],[100,0,/εβδομαδιαίο/],[19.99,100,/ημερήσιο/],[100,19.99,/εβδομαδιαίο/]]){
   limits={dayLimitBalance,weekLimitBalance};
   const before=await financialSnapshot(),blocked=await request(limitPath,limitBody);
   assert.equal(blocked.status,409);
   assert.equal(blocked.body.code,'NETLINK_LIMIT_INSUFFICIENT');
   assert.match(blocked.body.error,message);
   const after=await financialSnapshot();assert.deepEqual(after,before);
   if(dayLimitBalance===0||weekLimitBalance===0){
    assert.equal((await request(cashPath,cashBody)).body.code,'NETLINK_PREPAYMENT_PROOF_REQUIRED');
    assert.deepEqual(await financialSnapshot(),before);
    console.log('SYNTHETIC NETLINK ZERO BALANCE: blocked before cash or issuance',JSON.stringify({dayLimitBalance,weekLimitBalance,before,after,providerExecutions:calls}));
   }
   assert.equal(calls,0);
  }
  limits={dayLimitBalance:20,weekLimitBalance:20};
  assert.deepEqual((await request(limitPath,limitBody)).body,{allowed:true});
  const {assertNetlinkPrepaymentProof}=await import('../src/integrations/netlink/prepayment-proof.js');
  const proofScope={companyId:'company',storeId:'store'};
  const proofContext={checkoutId,requestIds:ids,actorId:'operator'};
  await assertNetlinkPrepaymentProof(db,proofScope,proofContext);
  await assert.rejects(assertNetlinkPrepaymentProof(db,proofScope,{...proofContext,requestIds:[ids[0]]}),{code:'NETLINK_PREPAYMENT_PROOF_REQUIRED'});
  limits={dayLimitBalance:19,weekLimitBalance:100};
  assert.equal((await request(limitPath,limitBody)).body.code,'NETLINK_LIMIT_INSUFFICIENT');
  await assert.rejects(assertNetlinkPrepaymentProof(db,proofScope,proofContext),{code:'NETLINK_PREPAYMENT_PROOF_REQUIRED'});
  assert.equal((await request(cashPath,cashBody)).body.code,'NETLINK_PREPAYMENT_PROOF_REQUIRED');
  assert.deepEqual(await financialSnapshot(),pristine);
  limits={dayLimitBalance:20,weekLimitBalance:20};
  assert.equal((await request(limitPath,limitBody)).body.allowed,true);
  const snapshot=cards.flatMap(c=>c.items.map(i=>({productId:i.id,overrideReason:i.overrideReason}))).concat([{productId:'goods',quantity:2}]);
  assert.equal((await request(`/issuance-intents/${ids[0]}/issue`,{storeId:'store'})).status,409);assert.equal(calls,0);
  assert.equal((await request(`/issuance-checkouts/${checkoutId}/cash-received`,{storeId:'store',received:true,amount:27,requestIds:ids})).status,200);
  await db.$executeRaw`DELETE FROM "StoreOperatorAudit" WHERE "eventType"='NETLINK_PREPAYMENT_LIMIT_CHECK'`;
  assert.equal((await request(cashPath,cashBody)).status,200); // already recorded cash is never collected or checked again
  await db.$executeRaw`INSERT INTO "Sale"("id","companyId","storeId","clientTransactionId","status","fiscalStatus","total") VALUES('paid-sale','company','store',${checkoutId},'COMPLETED','ISSUED',27)`;
  await db.$executeRaw`INSERT INTO "SaleLine" VALUES('v','paid-sale','value',2,10,0,20),('f','paid-sale','fee',2,.5,0,1),('g','paid-sale','goods',2,3,0,6)`;
  await db.$executeRaw`INSERT INTO "Payment" VALUES('paid-sale','CASH',27)`;
  await db.$executeRaw`INSERT INTO "RbsCapDriverV1Request" VALUES('company','store','paid-sale',${checkoutId},'SALE_COMMITTED','CASH',NULL,${JSON.stringify({items:snapshot})}::jsonb)`;
  // A native command being committed is insufficient without actual fiscal proof.
  assert.equal((await request(`/issuance-intents/${ids[0]}/issue`,{storeId:'store'})).body.code,'NETLINK_FISCAL_RECEIPT_REQUIRED');assert.equal(calls,0);
  await db.$executeRaw`INSERT INTO "FiscalDocument" VALUES('fiscal','paid-sale','ISSUED','SYNTHETIC/1/42',NOW())`;
  assert.equal((await request(`/issuance-intents/${ids[0]}/issue`,{storeId:'store'},'other-operator')).status,403);
  const concurrent=await Promise.all([request(`/issuance-intents/${ids[0]}/issue`,{storeId:'store'}),request(`/issuance-intents/${ids[0]}/issue`,{storeId:'store'})]);
  assert.ok(concurrent.some(r=>r.body.status==='COMPLETED'));assert.equal(calls,1);assert.doesNotMatch(JSON.stringify(concurrent),/PRIVATE-SYNTHETIC-PIN/);
  assert.equal((await request(`/issuance-intents/${ids[1]}/issue`,{storeId:'store'})).body.status,'COMPLETED');assert.equal(calls,2);
  const replay=await request(`/issuance-intents/${ids[0]}/issue`,{storeId:'store'});assert.equal(replay.body.idempotentReplay,true);assert.equal(calls,2);
  const deliveries=await Promise.all([request(`/issuance-intents/${ids[0]}/receipt`,{storeId:'store'}),request(`/issuance-intents/${ids[0]}/receipt`,{storeId:'store'})]);assert.deepEqual(deliveries.map(r=>r.status).sort(),[200,403]);const printed=deliveries.find(r=>r.status===200);assert.equal(printed.body.deliveryMode,'INITIAL');assert.equal((await request(`/issuance-intents/${ids[0]}/receipt`,{storeId:'store'})).body.code,'NETLINK_VOUCHER_ALREADY_DELIVERED');assert.equal(printed.cache,'no-store');assert.deepEqual(printed.body.lines,['PRIVATE-SYNTHETIC-PIN']);assert.equal(calls,2);
  assert.equal((await request(`/issuance-intents/${ids[0]}/receipt`,{storeId:'store'},'other-operator')).status,403);
  assert.equal((await request(`/issuance-intents/${ids[0]}/receipt`,{storeId:'other'})).status,403);
  const listed=await request('/issuance-intents?storeId=store',null,'operator','GET');assert.equal(listed.body.items.length,2);assert.equal(new Set(listed.body.items.map(row=>row.providerRequestId)).size,2);assert.ok(listed.body.items.every(row=>/^[1-9][0-9]{0,9}$/.test(row.providerRequestId)&&Number(row.providerRequestId)<=2147483647));assert.doesNotMatch(JSON.stringify(listed),/PRIVATE-SYNTHETIC-PIN|issuanceIntentEnc|issuanceResultEnc/);
  const rows=await db.$queryRaw`SELECT "issuanceIntentEnc","issuanceResultEnc" FROM "NetlinkTransaction"`;assert.equal(rows.length,2);assert.doesNotMatch(JSON.stringify(rows),/PRIVATE-SYNTHETIC-PIN/);
  const audit=await db.$queryRaw`SELECT * FROM "StoreOperatorAudit"`;assert.equal(audit.length,1);assert.doesNotMatch(JSON.stringify(audit),/PRIVATE-SYNTHETIC-PIN/);
  assert.equal(listed.body.canReprintIssued,false);assert.equal(audit[0].details.deliveryMode,'INITIAL');
  const responsible=await request(`/issuance-intents/${ids[0]}/receipt`,{storeId:'store'},'manager');assert.equal(responsible.status,200);assert.equal(responsible.body.deliveryMode,'RESPONSIBLE_REPRINT');assert.equal(calls,2);
  const responsibleAudit=(await db.$queryRaw`SELECT "actorId","details" FROM "StoreOperatorAudit" WHERE "id"=${responsible.body.deliveryId}`)[0];assert.equal(responsibleAudit.actorId,'manager');assert.equal(responsibleAudit.details.role,'MANAGER');
  await db.$executeRawUnsafe(`CREATE FUNCTION reject_receipt_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."eventType"='NETLINK_RECEIPT_VIEWED' THEN RAISE EXCEPTION 'synthetic delivery audit failure'; END IF; RETURN NEW; END $$`);
  await db.$executeRawUnsafe(`CREATE TRIGGER reject_receipt_audit BEFORE INSERT ON "StoreOperatorAudit" FOR EACH ROW EXECUTE FUNCTION reject_receipt_audit()`);
  const failedDelivery=await request(`/issuance-intents/${ids[1]}/receipt`,{storeId:'store'});assert.equal(failedDelivery.status,500);assert.doesNotMatch(JSON.stringify(failedDelivery),/PRIVATE-SYNTHETIC-PIN/);
  await db.$executeRawUnsafe('DROP TRIGGER reject_receipt_audit ON "StoreOperatorAudit"');
  assert.equal((await request(`/issuance-intents/${ids[1]}/receipt`,{storeId:'store'})).body.deliveryMode,'INITIAL');assert.equal(calls,2);

  assert.equal((await request('/issuance-intents',{storeId:'store',requestId:randomUUID(),checkoutId,productId:'card10'})).body.code,'NETLINK_SALE_ALREADY_EXISTS');

  // Existing paid UNKNOWN: provider-confirmed recovery uses the same sale and receipt.
  const recoveredId=randomUUID(),recoveredCheckout=randomUUID();
  const selected=await request('/issuance-intents',{storeId:'store',requestId:recoveredId,checkoutId:recoveredCheckout,productId:'card10'});assert.equal(selected.status,201);
  assert.equal((await request(`/issuance-checkouts/${recoveredCheckout}/check-limits`,{storeId:'store',requestIds:[recoveredId]})).body.allowed,true);
   await request(`/issuance-checkouts/${recoveredCheckout}/cash-received`,{storeId:'store',received:true,amount:10.5,requestIds:[recoveredId]});
  await db.$executeRaw`INSERT INTO "Sale"("id","companyId","storeId","clientTransactionId","status","fiscalStatus","total") VALUES('recover-sale','company','store',${recoveredCheckout},'COMPLETED','ISSUED',10.5)`;
  await db.$executeRaw`INSERT INTO "SaleLine" VALUES('rv','recover-sale','value',1,10,0,10),('rf','recover-sale','fee',1,.5,0,.5)`;
  await db.$executeRaw`INSERT INTO "Payment" VALUES('recover-sale','CASH',10.5)`;
  const recoveredManifest=selected.body.items.map(i=>({productId:i.id,overrideReason:i.overrideReason}));
  await db.$executeRaw`INSERT INTO "RbsCapDriverV1Request" VALUES('company','store','recover-sale',${recoveredCheckout},'SALE_COMMITTED','CASH',NULL,${JSON.stringify({items:recoveredManifest})}::jsonb)`;
  await db.$executeRaw`INSERT INTO "FiscalDocument" VALUES('recover-fiscal','recover-sale','ISSUED','SYNTHETIC/1/43',NOW())`;
  providerFailure=true;assert.equal((await request(`/issuance-intents/${recoveredId}/issue`,{storeId:'store'})).body.status,'UNKNOWN');assert.equal(calls,3);
  const original=(await db.$queryRaw`SELECT * FROM "NetlinkTransaction" WHERE "requestId"=${recoveredId}`)[0];
  await db.$executeRaw`INSERT INTO "StoreIntegrationCredential"("companyId","storeId","kind","accountHint","enabled") VALUES('company','store','NETLINK','12345',true)`;
  const confirmation={expectedStationId:'12345',storeId:'store',confirmedNotExecuted:true,providerReference:'Synthetic provider ticket: not received or executed',confirmedAt:new Date().toISOString(),expectedUpdatedAt:original.updatedAt.toISOString()};
  const reviewPath=`/issuance-intents/${recoveredId}/nonexecution-review`,fulfillPath=`/issuance-intents/${recoveredId}/recover-paid`,fulfillBody={storeId:'store',fulfillExistingPaidPurchase:true};
  assert.equal((await request(reviewPath,confirmation)).status,403);assert.equal(calls,3);
  assert.equal((await request(reviewPath,{...confirmation,storeId:'other'},'manager')).status,403);
  assert.equal((await request(reviewPath,{...confirmation,expectedStationId:'99999'},'manager')).body.code,'NETLINK_RECOVERY_CONNECTION');
  assert.equal((await request(reviewPath,{...confirmation,confirmedNotExecuted:false},'manager')).status,400);
  assert.equal((await request(reviewPath,{...confirmation,confirmedAt:'2000-01-01T00:00:00Z'},'manager')).body.code,'NETLINK_RECOVERY_STATE');
  assert.equal((await request(reviewPath,{...confirmation,expectedUpdatedAt:'2000-01-01T00:00:00Z'},'manager')).body.code,'NETLINK_RECOVERY_STATE');
  process.env.NETLINK_ENABLE_EXECUTE='false'; // review and existing fulfillment are separate from new sales.
  const reviews=await Promise.all([request(reviewPath,confirmation,'manager'),request(reviewPath,confirmation,'manager')]);
  assert.equal(reviews.filter(r=>r.status===200).length,1);assert.equal(reviews.filter(r=>r.status===409).length,1);assert.equal(calls,3);
  assert.equal((await request(fulfillPath,fulfillBody,'manager')).body.code,'NETLINK_RECOVERY_LOCKED');
  const initialShared=await request('/issuance-intents?storeId=store',null,'cashier-b','GET');assert.ok(initialShared.body.items.some(i=>i.requestId===recoveredId));assert.equal(initialShared.body.canAuthorizeRecovery,false);assert.equal(initialShared.body.canCompleteReviewedRecovery,true);assert.doesNotMatch(JSON.stringify(initialShared),/PRIVATE-SYNTHETIC-PIN|providerReference|fingerprint/);
  assert.equal((await request(reviewPath,confirmation,'cashier-b')).status,403);
  assert.equal((await request(`/issuance-intents/${ids[0]}/receipt`,{storeId:'store'},'cashier-b')).status,403);
  assert.equal((await request(fulfillPath,{...fulfillBody,storeId:'other'},'cashier-b')).status,403);
  assert.equal((await request(fulfillPath,fulfillBody,'cashier-foreign')).status,403);
  assert.equal((await request(fulfillPath,fulfillBody,'cashier-company')).status,403);
  const oldRecovery=process.env.NETLINK_ENABLE_PAID_RECOVERY;process.env.NETLINK_ENABLE_PAID_RECOVERY='true';
  try{
   assert.equal((await request(fulfillPath,fulfillBody)).status,403);
   assert.equal((await request(fulfillPath,{...fulfillBody,fulfillExistingPaidPurchase:false},'manager')).status,400);
   assert.equal((await request(`/issuance-intents/${recoveredId}/issue`,{storeId:'store'},'manager')).body.code,'NETLINK_EXECUTE_LOCKED');
   await db.$executeRaw`UPDATE "Payment" SET "amount"=10 WHERE "saleId"='recover-sale'`;
   assert.equal((await request(fulfillPath,fulfillBody,'manager')).body.code,'NETLINK_PAYMENT_REQUIRED');assert.equal(calls,3);
   await db.$executeRaw`UPDATE "Payment" SET "amount"=10.5 WHERE "saleId"='recover-sale'`;
   await db.$executeRaw`UPDATE "StoreIntegrationCredential" SET "enabled"=false`;
   assert.equal((await request(fulfillPath,fulfillBody,'manager')).body.code,'NETLINK_RECOVERY_CONNECTION');assert.equal(calls,3);
   await db.$executeRaw`UPDATE "StoreIntegrationCredential" SET "enabled"=true`;
   providerFailure=false;
   const attempts=await Promise.all([request(fulfillPath,fulfillBody,'cashier-a'),request(fulfillPath,fulfillBody,'cashier-b')]);assert.ok(attempts.some(r=>r.body.status==='COMPLETED'));assert.equal(calls,4);
   const dispatch=(await db.$queryRaw`SELECT "actorId","operatorId" FROM "StoreOperatorAudit" WHERE "eventType"='NETLINK_PAID_RECOVERY_DISPATCH' AND "details"->>'requestId'=${recoveredId}`)[0];
   assert.ok(['cashier-a','cashier-b'].includes(dispatch.actorId));assert.equal(dispatch.operatorId,dispatch.actorId);const winner=dispatch.actorId,loser=winner==='cashier-a'?'cashier-b':'cashier-a';
   const completion=(await db.$queryRaw`SELECT "actorId" FROM "StoreOperatorAudit" WHERE "eventType"='NETLINK_PAID_RECOVERY_COMPLETED' AND "details"->>'requestId'=${recoveredId}`)[0];assert.equal(completion.actorId,winner);
   assert.equal((await request(`/issuance-intents/${recoveredId}/receipt`,{storeId:'store'},winner)).status,200);assert.equal((await request(`/issuance-intents/${recoveredId}/receipt`,{storeId:'store'},winner)).body.code,'NETLINK_VOUCHER_ALREADY_DELIVERED');assert.equal((await request(`/issuance-intents/${recoveredId}/receipt`,{storeId:'store'},loser)).status,403);
   const winningList=await request('/issuance-intents?storeId=store',null,winner,'GET'),losingList=await request('/issuance-intents?storeId=store',null,loser,'GET');assert.ok(winningList.body.items.some(i=>i.requestId===recoveredId));assert.ok(!losingList.body.items.some(i=>i.requestId===recoveredId));
   assert.equal((await request(fulfillPath,fulfillBody,loser)).status,403);assert.equal(calls,4);
   assert.equal((await request(fulfillPath,fulfillBody,winner)).body.idempotentReplay,true);assert.equal(calls,4);
   const done=(await db.$queryRaw`SELECT * FROM "NetlinkTransaction" WHERE "requestId"=${recoveredId}`)[0];
   for(const k of ['id','requestId','checkoutId','saleId','issuanceIntentEnc','fiscalNumber','cashReceivedBy','cashReceivedTotal'])assert.deepEqual(done[k],original[k]);assert.deepEqual(done.providerDispatchedAt,original.providerDispatchedAt);
   assert.equal(done.status,'COMPLETED');assert.notEqual(done.providerTransactionId,'synthetic-tx-'+selected.body.providerRequestId);
   assert.equal((await request(fulfillPath,fulfillBody,'manager')).body.idempotentReplay,true);assert.equal(calls,4);
   assert.equal((await request(reviewPath,{...confirmation,expectedUpdatedAt:done.updatedAt.toISOString()},'manager')).status,409);
   assert.equal((await request(`/issuance-intents/${recoveredId}/receipt`,{storeId:'store'},'manager')).status,200);assert.equal(calls,4);
   const reviewAudit=await db.$queryRaw`SELECT "details" FROM "StoreOperatorAudit" WHERE "eventType"='NETLINK_NONEXECUTION_REVIEW'`;assert.equal(reviewAudit.length,1);assert.doesNotMatch(JSON.stringify(reviewAudit),/PRIVATE-SYNTHETIC-PIN/);
   // A new, separately paid synthetic record exercises uncertain recovery and audit rollback.
   process.env.NETLINK_ENABLE_EXECUTE='true';
   const uncertainId=randomUUID(),uncertainCheckout=randomUUID();
   const picked=await request('/issuance-intents',{storeId:'store',requestId:uncertainId,checkoutId:uncertainCheckout,productId:'card10'});
   assert.equal((await request(`/issuance-checkouts/${uncertainCheckout}/check-limits`,{storeId:'store',requestIds:[uncertainId]})).body.allowed,true);
   await request(`/issuance-checkouts/${uncertainCheckout}/cash-received`,{storeId:'store',received:true,amount:10.5,requestIds:[uncertainId]});
   await db.$executeRaw`INSERT INTO "Sale"("id","companyId","storeId","clientTransactionId","status","fiscalStatus","total") VALUES('uncertain-sale','company','store',${uncertainCheckout},'COMPLETED','ISSUED',10.5)`;
   await db.$executeRaw`INSERT INTO "SaleLine" VALUES('uv','uncertain-sale','value',1,10,0,10),('uf','uncertain-sale','fee',1,.5,0,.5)`;
   await db.$executeRaw`INSERT INTO "Payment" VALUES('uncertain-sale','CASH',10.5)`;
   await db.$executeRaw`INSERT INTO "RbsCapDriverV1Request" VALUES('company','store','uncertain-sale',${uncertainCheckout},'SALE_COMMITTED','CASH',NULL,${JSON.stringify({items:picked.body.items.map(i=>({productId:i.id,overrideReason:i.overrideReason}))})}::jsonb)`;
   await db.$executeRaw`INSERT INTO "FiscalDocument" VALUES('uncertain-fiscal','uncertain-sale','ISSUED','SYNTHETIC/1/44',NOW())`;
   providerFailure=true;await request(`/issuance-intents/${uncertainId}/issue`,{storeId:'store'});assert.equal(calls,5);
   assert.equal((await request(`/issuance-intents/${uncertainId}/recover-paid`,fulfillBody,'cashier-b')).status,403);assert.equal(calls,5);
   const uncertain=(await db.$queryRaw`SELECT * FROM "NetlinkTransaction" WHERE "requestId"=${uncertainId}`)[0],uncertainReview=`/issuance-intents/${uncertainId}/nonexecution-review`,uncertainBody={...confirmation,confirmedAt:new Date().toISOString(),expectedUpdatedAt:uncertain.updatedAt.toISOString()};
   await db.$executeRawUnsafe(`CREATE FUNCTION reject_recovery_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."eventType"='NETLINK_NONEXECUTION_REVIEW' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END $$`);
   await db.$executeRawUnsafe(`CREATE TRIGGER reject_recovery_audit BEFORE INSERT ON "StoreOperatorAudit" FOR EACH ROW EXECUTE FUNCTION reject_recovery_audit()`);
   assert.equal((await request(uncertainReview,uncertainBody,'manager')).status,500);
   const rollback=(await db.$queryRaw`SELECT "status","issuanceIntentEnc","updatedAt" FROM "NetlinkTransaction" WHERE "requestId"=${uncertainId}`)[0];assert.equal(rollback.status,'UNKNOWN');assert.equal(rollback.issuanceIntentEnc,uncertain.issuanceIntentEnc);assert.deepEqual(rollback.updatedAt,uncertain.updatedAt);
   await db.$executeRawUnsafe('DROP TRIGGER reject_recovery_audit ON "StoreOperatorAudit"');
   assert.equal((await request(uncertainReview,uncertainBody,'manager')).status,200);
   const archivePath=`/issuance-intents/${uncertainId}/archive-unissued`;
   assert.equal((await request(archivePath,{storeId:'store'},'cashier-b')).status,403);
   assert.equal((await request(archivePath,{storeId:'store'},'manager')).status,409);
   assert.equal(calls,5);
   process.env.NETLINK_ENABLE_EXECUTE='false';
   const retryPath=`/issuance-intents/${uncertainId}/recover-paid`;
   assert.equal((await request(retryPath,fulfillBody,'manager')).body.status,'UNKNOWN');assert.equal(calls,6);
   assert.equal((await request(retryPath,fulfillBody,'manager')).body.status,'UNKNOWN');assert.equal(calls,6);
   const uncertainAfter=(await db.$queryRaw`SELECT "updatedAt" FROM "NetlinkTransaction" WHERE "requestId"=${uncertainId}`)[0];
   assert.equal((await request(uncertainReview,{...uncertainBody,expectedUpdatedAt:uncertainAfter.updatedAt.toISOString()},'manager')).body.code,'NETLINK_RECOVERY_ALREADY_REVIEWED');assert.equal(calls,6);
   const sales=await db.$queryRaw`SELECT COUNT(*)::int AS n FROM "Sale"`;assert.equal(sales[0].n,3);
   const payments=await db.$queryRaw`SELECT COUNT(*)::int AS n FROM "Payment"`;assert.equal(payments[0].n,3);
   // Separate confirmed nonexecution whose full POS reversal is already recorded.
   process.env.NETLINK_ENABLE_EXECUTE='true';
   const archiveId=randomUUID(),archiveCheckout=randomUUID();
   const archiveIntent=await request('/issuance-intents',{storeId:'store',requestId:archiveId,checkoutId:archiveCheckout,productId:'card10'});
   assert.equal((await request(`/issuance-checkouts/${archiveCheckout}/check-limits`,{storeId:'store',requestIds:[archiveId]})).body.allowed,true);
   await request(`/issuance-checkouts/${archiveCheckout}/cash-received`,{storeId:'store',received:true,amount:10.5,requestIds:[archiveId]});
   await db.$executeRaw`INSERT INTO "Sale"("id","companyId","storeId","clientTransactionId","status","fiscalStatus","total") VALUES('archive-sale','company','store',${archiveCheckout},'COMPLETED','ISSUED',10.5)`;
   await db.$executeRaw`INSERT INTO "SaleLine" VALUES('av','archive-sale','value',1,10,0,10),('af','archive-sale','fee',1,.5,0,.5)`;
   await db.$executeRaw`INSERT INTO "Payment" VALUES('archive-sale','CASH',10.5)`;
   await db.$executeRaw`INSERT INTO "RbsCapDriverV1Request" VALUES('company','store','archive-sale',${archiveCheckout},'SALE_COMMITTED','CASH',NULL,${JSON.stringify({items:archiveIntent.body.items.map(i=>({productId:i.id,overrideReason:i.overrideReason}))})}::jsonb)`;
   await db.$executeRaw`INSERT INTO "FiscalDocument" VALUES('archive-fiscal','archive-sale','ISSUED','SYNTHETIC/1/45',NOW())`;
   await request(`/issuance-intents/${archiveId}/issue`,{storeId:'store'});assert.equal(calls,7);
   const archiveRow=(await db.$queryRaw`SELECT "updatedAt" FROM "NetlinkTransaction" WHERE "requestId"=${archiveId}`)[0];
   assert.equal((await request(`/issuance-intents/${archiveId}/nonexecution-review`,{...confirmation,confirmedAt:new Date().toISOString(),expectedUpdatedAt:archiveRow.updatedAt.toISOString()},'manager')).status,200);
   await db.$executeRawUnsafe('ALTER TABLE "Sale" ADD COLUMN "source" text, ADD COLUMN "originalSaleId" text, ADD COLUMN "reversalState" text');
   await db.$executeRaw`INSERT INTO "Sale"("id","companyId","storeId","status","total","source","originalSaleId") VALUES('archive-refund','company','store','COMPLETED',-5,'POS_REVERSAL','archive-sale')`;
   const deletePath=`/issuance-intents/${archiveId}/archive-unissued`;
   const partialRefund=(await request('/issuance-intents?storeId=store',null,'manager','GET')).body.items.find(item=>item.requestId===archiveId);
   assert.equal(partialRefund.canArchive,false);
   await db.$executeRaw`UPDATE "Sale" SET "total"=-10.5 WHERE "id"='archive-refund'`;
   const pendingBefore=(await request('/issuance-intents?storeId=store',null,'manager','GET')).body.items.find(item=>item.requestId===archiveId);
   assert.equal(pendingBefore.canArchive,true);
   assert.ok(pendingBefore.providerDispatchedAt);

   assert.equal((await request(`/issuance-intents/${archiveId}/recover-paid`,fulfillBody,'manager')).body.code,'NETLINK_RECOVERY_REVERSED');
   assert.equal((await request(deletePath,{storeId:'store'},'manager')).body.status,'CANCELLED_UNISSUED');
   assert.equal((await request(deletePath,{storeId:'store'},'manager')).body.status,'CANCELLED_UNISSUED');
   assert.equal((await db.$queryRaw`SELECT COUNT(*)::int AS n FROM "StoreOperatorAudit" WHERE "eventType"='NETLINK_UNISSUED_ARCHIVED'`)[0].n,1);
   assert.equal(calls,7);

  }finally{oldRecovery===undefined?delete process.env.NETLINK_ENABLE_PAID_RECOVERY:process.env.NETLINK_ENABLE_PAID_RECOVERY=oldRecovery}
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect();
  oldKey===undefined?delete process.env.INTEGRATION_CREDENTIALS_KEY:process.env.INTEGRATION_CREDENTIALS_KEY=oldKey;oldEnabled===undefined?delete process.env.NETLINK_ENABLE_EXECUTE:process.env.NETLINK_ENABLE_EXECUTE=oldEnabled;oldProof===undefined?delete process.env.NETLINK_REQUIRE_PREPAYMENT_PROOF:process.env.NETLINK_REQUIRE_PREPAYMENT_PROOF=oldProof;
 }
});
