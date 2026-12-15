import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import {PrismaClient} from '@prisma/client';
const db=new PrismaClient(),base=process.env.E2E_BASE_URL||'http://127.0.0.1:8080';
const isolated=(()=>{try{const d=new URL(process.env.DATABASE_URL),h=new URL(base);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(d.hostname)&&/test/i.test(d.pathname)&&['localhost','127.0.0.1'].includes(h.hostname)}catch{return false}})();
if(!isolated||process.env.NETLINK_REQUIRE_PREPAYMENT_PROOF!=='true')throw Error('Isolated mock-provider test with strict proof required');
async function req(path,{token,method='GET',body,terminal}={}){
 const response=await fetch(base+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(terminal?{'x-mws-terminal-pos':terminal}:{}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {status:response.status,body:await response.json()};
}
const expect=(r,status)=>{assert.equal(r.status,status,JSON.stringify(r.body));return r.body};
async function userToken(companyId,role,superAdmin=false){
 const u=await db.user.create({data:{email:`netlink-lab-${crypto.randomUUID()}@unit.test`,fullName:'Synthetic Netlink LAB',companyId,role,passwordHash:'isolated-fixture-no-login',mustChangePassword:false}});
 const session=await db.userSession.create({data:{userId:u.id,expiresAt:new Date(Date.now()+86400000)}});
 return jwt.sign({id:u.id,email:u.email,companyId,role:superAdmin?'OWNER':role,sessionId:session.id,sessionVersion:u.sessionVersion,...(superAdmin?{platformRole:'SUPER_ADMIN',isSuperAdmin:true}:{})},process.env.JWT_SECRET,{expiresIn:'15m'});
}
try{
 const company=await db.company.create({data:{name:'Synthetic Netlink RBS LAB',active:true,licenseStatus:'ACTIVE',subscriptionEndsAt:new Date(Date.now()+86400000)}});
 const store=await db.store.create({data:{name:'Synthetic Netlink LAB',companyId:company.id}});
 const control=await db.store.create({data:{name:'Synthetic Netlink control',companyId:company.id}});
 for(const moduleKey of ['CONNECTOR_RBS','NETLINK_PREPAID','CASH_CONTROL','STORE_MODE','INVENTORY'])await db.companyModule.create({data:{companyId:company.id,moduleKey,active:true}});
 const admin=await userToken(company.id,'SUPER_ADMIN',true),owner=await userToken(company.id,'OWNER');
 const root=`/api/platform/companies/${company.id}/stores/${store.id}`;
 const terminal='POS-01';
 expect(await req(root+'/installation-terminals',{token:admin,method:'POST',body:{terminalPos:terminal,displayName:'LAB simulated RBS'}}),201);
 expect(await req(root+'/device-routing',{token:admin,method:'PUT',body:{fiscalDevices:[{deviceCode:'LAB-RBS',displayName:'LAB RBS',terminalPos:terminal,active:true}],eftposDevices:[{deviceCode:'LAB-CARD',displayName:'LAB simulated EFTPOS',fiscalDeviceCode:'LAB-RBS',role:'STORE',active:true}]}}),200);
 expect(await req(root+'/rbs-installation',{token:admin,method:'PUT',body:{terminalPos:terminal,cashCode:'4',cardCode:'8',deliveryCode:'',workFolder:'C:\\capture',confirmed:true}}),200);
 const code=expect(await req(`/api/cloud/v1/stores/${store.id}/pairing-code`,{token:admin,method:'POST',body:{}}),201);
 const writer=expect(await req('/api/cloud/v1/pair',{method:'POST',body:{code:code.code,deviceName:'Synthetic LAB Writer',platform:'WINDOWS_RBS_CAPDRIVER_V1',expectedStoreId:store.id,terminalPos:terminal}}),201);
 const status=expect(await req(`/api/netlink/status?storeId=${store.id}`,{token:owner}),200);
 assert.equal(status.provider,'MOCK');assert.equal(status.testMode,true);assert.equal(status.executeEnabled,true);
 const product=async(name,price)=>expect(await req('/api/commerce/products',{token:owner,method:'POST',body:{name,sku:crypto.randomUUID(),unit:'PIECE',vatRate:24,salePrice:price,costPrice:0,trackStock:false,barcodes:[],storeId:store.id,openingStock:0}}),201).id;
 const valueId=await product('Synthetic Netlink value',10),feeId=await product('Synthetic Netlink fee',.5);
 expect(await req('/api/management/vat-departments',{token:owner}),200);
 const vatId=crypto.randomUUID();
 await db.$executeRaw`INSERT INTO "ManagementVatDepartment" ("id","companyId","legacyVatCode","cashRegisterDepartment","description","vatRate","commerce","active") VALUES (${vatId},${company.id},'15',6,'Synthetic confirmed VAT 24',24,true,true)`;
 await db.$executeRaw`UPDATE "Product" SET "vatDepartmentId"=${vatId} WHERE "companyId"=${company.id} AND "id" IN (${valueId},${feeId})`;
 expect(await req(`/api/netlink/stores/${store.id}/config`,{token:owner,method:'PUT',body:{saleProductId:valueId,serviceFeeProductId:feeId,serviceFeeAmount:.5,active:true,notes:'synthetic only'}}),200);
 const operator=expect(await req(`/api/operator-management/stores/${store.id}/operators`,{token:owner,method:'POST',body:{username:'netlink.lab',fullName:'Synthetic operator',email:'',phone:'',role:'EMPLOYEE',active:true,pin:'8462'}}),201);
 expect(await req(`/api/operator-management/stores/${store.id}/operators/${operator.employeeId}`,{token:owner,method:'PATCH',body:{username:'netlink.lab',fullName:'Synthetic operator',stationPhone:null,mobilePhone:null,hourlyRate:null,role:'EMPLOYEE',active:true,posAccess:true,backofficeAccess:false,powerUser:false,permissions:{cash:true,cards:true,initialCash:true,closeShift:true,changeRetail:true,shiftTransactionsPos:true,allShiftTransactionsPos:false,sameShiftPayments:true},backofficeMenu:{},backofficeTabs:{},customerDisplay:{},terminalPos:terminal,cashLimit:null,notes:'Synthetic only',retailSaleSeries:null,retailReturnSeries:null,installationAddress:null,installationPhone:null}}),200);
 const op=expect(await req('/api/operators/login/pin',{method:'POST',body:{storeId:store.id,employeeId:operator.employeeId,pin:'8462'}}),200).token;
 const shift=expect(await req(`/api/cash/stores/${store.id}/sessions/open`,{token:op,terminal,method:'POST',body:{shiftLabel:'Netlink synthetic LAB',drawer:50,custody:0,coins:0,safe:0,note:'synthetic only'}}),201);
 const next=expect(await req('/api/cloud/v1/device/rbs-capdriver-v1/next',{token:writer.token,method:'POST',body:{}}),200);
 assert.equal(next.request,null);
 const checkoutId=crypto.randomUUID(),requestId=crypto.randomUUID();
 const card=expect(await req('/api/netlink/issuance-intents',{token:op,terminal,method:'POST',body:{storeId:store.id,checkoutId,requestId,productId:'MOCK-10'}}),201);
 const items=card.items.map(i=>({productId:i.id,quantity:i.quantity,unitPriceOverride:i.unitPriceOverride,overrideReason:i.overrideReason}));
 const checkout={items,paymentMethod:'CARD',clientTransactionId:checkoutId};
 const snapshot=async()=>(await db.$queryRaw`SELECT
  (SELECT COUNT(*)::int FROM "Sale" WHERE "companyId"=${company.id} AND "storeId"=${store.id}) AS sales,
  (SELECT COUNT(*)::int FROM "Payment" p JOIN "Sale" s ON s.id=p."saleId" WHERE s."companyId"=${company.id} AND s."storeId"=${store.id}) AS payments,
  (SELECT COUNT(*)::int FROM "RbsCapDriverV1Request" WHERE "companyId"=${company.id} AND "storeId"=${store.id}) AS requests,
  (SELECT COUNT(*)::int FROM "RbsCapDriverV1Request" WHERE "companyId"=${company.id} AND "storeId"=${control.id}) AS control_requests,
  (SELECT COUNT(*)::int FROM "NetlinkTransaction" WHERE "storeId"=${store.id} AND "cashReceivedAt" IS NOT NULL) AS cash_confirmations,
  (SELECT COALESCE(SUM("currentStock"),0)::text FROM "StoreProduct" WHERE "storeId"=${store.id} AND "productId" IN (${valueId},${feeId})) AS stock
 `)[0];
 const before=await snapshot();console.log('LAB RBS baseline',JSON.stringify({store:store.id,terminal,shift:shift.id,before}));
 const denied=await req(`/api/store-pos/stores/${store.id}/checkout`,{token:op,terminal,method:'POST',body:checkout});
 assert.equal(denied.status,409,JSON.stringify(denied.body));assert.match(denied.body.error,/Δεν υπάρχει έγκυρος έλεγχος ορίων Netlink/);assert.deepEqual(await snapshot(),before);
 expect(await req(`/api/netlink/issuance-checkouts/${checkoutId}/check-limits`,{token:op,terminal,method:'POST',body:{storeId:store.id,requestIds:[requestId]}}),200);
 const prepared=expect(await req(`/api/store-pos/stores/${store.id}/checkout`,{token:op,terminal,method:'POST',body:checkout}),202);
 assert.equal(prepared.fiscalPending,true);const pendingId=prepared.request.id;
 const after=await snapshot();assert.deepEqual(after,{...before,requests:before.requests+1});
 await db.$executeRaw`DELETE FROM "StoreOperatorAudit" WHERE "companyId"=${company.id} AND "storeId"=${store.id} AND "eventType"='NETLINK_PREPAYMENT_LIMIT_CHECK' AND "details"->>'checkoutId'=${checkoutId}`;
 const replay=expect(await req(`/api/store-pos/stores/${store.id}/checkout`,{token:op,terminal,method:'POST',body:checkout}),202);
 assert.equal(replay.request.id,pendingId);assert.deepEqual(await snapshot(),after);
 const rows=await db.$queryRaw`SELECT "status","saleId" FROM "RbsCapDriverV1Request" WHERE "id"=${pendingId} AND "storeId"=${store.id}`;
 assert.equal(rows[0].status,'PREPARED');assert.equal(rows[0].saleId,null);
 console.log('SYNTHETIC NETLINK RBS POS: blocked before preparation; authorized one PREPARED request; replay retains it; no sale or payment',JSON.stringify({before,after}));
}finally{await db.$disconnect()}
