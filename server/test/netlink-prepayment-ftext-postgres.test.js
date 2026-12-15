import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('isolated ftext native preparation: Netlink proof before new request, existing replay retained',{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema='netlink_ftext_'+randomUUID().replaceAll('-','');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()});
 const previous=process.env.INTEGRATION_CREDENTIALS_KEY;process.env.INTEGRATION_CREDENTIALS_KEY='synthetic-ftext-netlink-lab-key';
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  await db.$executeRawUnsafe('CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"operatorId" text,"actorId" text,"eventType" text,"details" jsonb)');
  await db.$executeRawUnsafe('CREATE TABLE "FtextCashRequest" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"terminalPos" text,"fiscalDeviceCode" text,"serialNumber" text,"clientTransactionId" text,"requestHash" text,"settingsHash" text,"lifecycleGeneration" text,"sessionId" text,"plan" jsonb,"checkoutJson" jsonb,"total" numeric,"status" text DEFAULT \'PREPARED\')');
  const {prepareFtextCashRequest}=await import('../src/services/ftext-cash-requests.js');
  const {recordNetlinkPrepaymentProof,assertNetlinkPrepaymentProof}=await import('../src/integrations/netlink/prepayment-proof.js');
  const scope={companyId:'company',storeId:'synthetic-store',terminalPos:'LAB-POS-01',fiscalDeviceCode:'LAB-FTEXT'};
  const settings={...scope,serialNumber:'SYNTHETIC-SERIAL',workFolder:'C:\\LAB',protocol:'SOLIDUS(II)T',configurationId:randomUUID(),lifecycleGeneration:'0',cashEnabled:true,cashDepartments:[{department:1,vatRate:24,vatCode:'3'}],cardEnabled:true,cardPayment:{code:2,posTerminalId:1,transactionType:1,resultFormat:'OPERATOR_CONFIRMATION',confirmed:true}};
  const checkoutId=randomUUID(),requestIds=[randomUUID()],actorId='synthetic-operator';
  const proof={checkoutId,requestIds,actorId};
  const items=[{productId:'value-card',name:'Synthetic card',quantity:1,unitPrice:10,effectiveUnitPrice:10,discount:0,lineTotal:10,fiscalDepartment:'1',vatRate:24},{productId:'value-fee',name:'Synthetic fee',quantity:1,unitPrice:.5,effectiveUnitPrice:.5,discount:0,lineTotal:.5,fiscalDepartment:'1',vatRate:24}];
  const args={settings,scope,sessionId:'synthetic-shift',clientTransactionId:checkoutId,requestHash:'synthetic-checkout-hash',checkout:{paymentMethod:'CARD',audience:'NORMAL',operationChannel:'COUNTER'},items,summary:{total:10.5}};
  let guardCalls=0;
  const prepare=(overrides={})=>db.$transaction(tx=>prepareFtextCashRequest(tx,{...args,...overrides,beforeCreate:async()=>{guardCalls++;await assertNetlinkPrepaymentProof(tx,scope,proof,{required:true})}}));
  const snapshot=async()=>(await db.$queryRaw`SELECT COUNT(*)::int AS requests,COUNT(*) FILTER(WHERE "status"<>'PREPARED')::int AS dispatched FROM "FtextCashRequest"`)[0];
  const before=await snapshot();assert.deepEqual(before,{requests:0,dispatched:0});
  await assert.rejects(prepare(),{code:'NETLINK_PREPAYMENT_PROOF_REQUIRED'});assert.deepEqual(await snapshot(),before);
  await recordNetlinkPrepaymentProof(db,scope,proof,Date.now()-1,false);
  await assert.rejects(prepare(),{code:'NETLINK_PREPAYMENT_PROOF_REQUIRED'});assert.deepEqual(await snapshot(),before);
  await recordNetlinkPrepaymentProof(db,scope,proof,Date.now());
  const created=await prepare();assert.equal(created.status,'PREPARED');assert.equal(created.plan.fiscalExecution,false);assert.equal(Number(created.total),10.5);
  assert.deepEqual(await snapshot(),{requests:1,dispatched:0});
  await recordNetlinkPrepaymentProof(db,scope,proof,Date.now(),false);
  const old=await prepare();assert.equal(old.id,created.id);assert.equal(guardCalls,3);assert.deepEqual(await snapshot(),{requests:1,dispatched:0});
  await assert.rejects(prepare({requestHash:'changed'}),{code:'FTEXT_CASH_KEY_CHANGED'});assert.equal(guardCalls,3);
  console.log('SYNTHETIC FTEXT: missing/denied proof blocked; exactly one prepared request, no dispatch, existing replay retained',JSON.stringify({before,after:await snapshot()}));
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect();if(previous===undefined)delete process.env.INTEGRATION_CREDENTIALS_KEY;else process.env.INTEGRATION_CREDENTIALS_KEY=previous}
});
