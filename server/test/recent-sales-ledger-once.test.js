import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {salesProductSearch} from '../src/lib/sales-product-search.js';

const source=fs.readFileSync(new URL('../src/routes/store-pos-sale-display.js',import.meta.url),'utf8');
export function mount(db,text=source){
  const routes=new Map(),Router=()=>({get:(path,...handlers)=>routes.set(path,handlers.at(-1)),post(){},use(){}});
  new Function('Router','prisma','crypto','executeHotTableBootstrap','salesProductSearch',text.replace(/^import .*;\n/gm,'').replace(/^export default .*;\n/gm,''))(Router,db,crypto,async()=>{},salesProductSearch);
  return (path,user,query={})=>new Promise((resolve,reject)=>routes.get(path)({user,query,params:{storeId:'store'}},{status(){return this},json:resolve},reject));
}
export const TABLES=[
  'CREATE TABLE "Store"(id text primary key,"companyId" text,name text,active boolean)',
  'CREATE TABLE "CashShiftSession"(id text primary key,"companyId" text,"storeId" text,"terminalPos" text,status text)',
  'CREATE TABLE "Sale"(id text primary key,"companyId" text,"storeId" text,"operatorEmployeeId" text,"receiptNumber" text,total numeric,subtotal numeric,discount numeric,audience text,"occurredAt" timestamptz,"createdAt" timestamptz,"transactionMode" text,"delayedReason" text,"reversalState" text,"reversalKind" text,"originalSaleId" text,"fiscalStatus" text,source text,"operationChannel" text,"customerId" text,status text)',
  'CREATE TABLE "StoreTransaction"(id text primary key,"companyId" text,"storeId" text,"sessionId" text,description text,"actorName" text,"occurredAt" timestamptz,type text)',
  'CREATE TABLE "StoreOperatorAudit"(id text primary key,"companyId" text,"storeId" text,"eventType" text,details jsonb,"createdAt" timestamptz)',
  'CREATE TABLE "Customer"(id text primary key,"companyId" text,name text)',
  'CREATE TABLE "Payment"(id text primary key,"saleId" text,method text,amount numeric,"createdAt" timestamptz)',
  'CREATE TABLE "SaleLine"(id text primary key,"saleId" text,"productId" text,description text,quantity numeric,"unitPrice" numeric,"lineTotal" numeric,"createdAt" timestamptz)',
  'CREATE TABLE "Product"(id text primary key,"companyId" text,"categoryId" text,name text,sku text)',
  'CREATE TABLE "ProductCategory"(id text primary key,name text)',
  'CREATE TABLE "ProductBarcode"("productId" text,barcode text)'
];
const uuid=n=>`${n.toString(16).padStart(8,'0')}-aaaa-4bbb-8ccc-0123456789ab`;
export async function fill(run,count){
  await run(`INSERT INTO "Store" VALUES ('store','company','Virtual',true),('other','company','Other',true)`);
  await run(`INSERT INTO "CashShiftSession" VALUES ('open','company','store','MAIN','OPEN'),('old','company','store','MAIN','CLOSED')`);
  await run(`INSERT INTO "Sale"(id,"companyId","storeId","operatorEmployeeId","receiptNumber",total,subtotal,discount,"occurredAt","createdAt",source,status,"fiscalStatus")
    SELECT lpad(to_hex(g),8,'0')||'-aaaa-4bbb-8ccc-0123456789ab','company','store','employee','R'||g,1+g%9,1+g%9,0,at,at,CASE WHEN g%17=0 THEN 'WASTE' ELSE 'POS' END,'COMPLETED','NON_FISCAL'
    FROM generate_series(1,${count})g,LATERAL (SELECT '2026-12-01'::timestamptz+g*interval '1 minute' AS at)t`);
  // WASTE keeps no ledger row; every 11th sale has a later second row; one row belongs to another store.
  await run(`INSERT INTO "StoreTransaction" SELECT 'tx'||s.id,'company','store',CASE WHEN right("receiptNumber",1)='1' THEN 'open' ELSE 'old' END,'POS πώληση '||s.id||' · ΜΕΤΡΗΤΑ','Χειριστής '||right("receiptNumber",1),"occurredAt",'SALE_CASH' FROM "Sale" s WHERE source<>'WASTE'`);
  await run(`INSERT INTO "StoreTransaction" SELECT 'later'||id,"companyId","storeId",'open','Ακύρωση '||id,'Δεύτερος',"occurredAt"+interval '1 hour','OTHER' FROM "Sale" WHERE substr("receiptNumber",2)::int%11=0`);
  await run(`INSERT INTO "StoreTransaction" SELECT 'foreign'||id,"companyId",'other','foreign','POS πώληση '||id,'Ξένος',"occurredAt"-interval '1 hour','SALE_CASH' FROM "Sale"`);
  await run(`INSERT INTO "StoreTransaction" VALUES ('null-row','company','store','open',NULL,'Κανείς','2026-12-01','OTHER')`);
  // A legacy id that is not a UUID must still find its movement.
  await run(`INSERT INTO "Sale"(id,"companyId","storeId","operatorEmployeeId",total,subtotal,discount,"occurredAt","createdAt",source,status) VALUES ('legacy-sale','company','store','employee',3,3,0,'2027-02-01','2027-02-01','POS','COMPLETED')`);
  await run(`INSERT INTO "StoreTransaction" VALUES ('legacy-tx','company','store','open','POS legacy-sale','Παλιός','2027-02-01','SALE_CASH')`);
  await run(`INSERT INTO "Payment" SELECT 'p'||id,id,'CASH',total,"createdAt" FROM "Sale"`);
  await run(`INSERT INTO "SaleLine" SELECT 'l'||id,id,NULL,'Είδος',1,total,total,"createdAt" FROM "Sale"`);
}
export const owner={id:'owner',companyId:'company',role:'OWNER'};
const range={storeId:'store',from:'2026-11-30T00:00:00Z',to:'2027-03-01T00:00:00Z'};
export const readAll=async read=>({
  recent:await read('/stores/:storeId/sales/recent',owner),
  shift:await read('/stores/:storeId/sales/recent',owner,{view:'SHIFT'}),
  page2:await read('/stores/:storeId/sales/recent',owner,{view:'SHIFT',history:'1',sessionId:'open',page:'2'}),
  oldest:await read('/stores/:storeId/sales/recent',owner,{view:'SHIFT',history:'1',sort:'oldest'}),
  journal:await read('/sales/journal',owner,range)
});
export function check(result){
  const rows=result.recent.rows;assert.equal(rows.length,50);
  assert.equal(rows[0].id,'legacy-sale');assert.equal(rows[0].sessionId,'open');assert.equal(rows[0].actorName,'Παλιός');
  for(const row of rows.slice(1)){
    const n=Number(row.receiptNumber.slice(1)),digit=String(n).slice(-1);
    if(n%17===0){assert.equal(row.sessionId,n%11===0?'open':null);continue}
    assert.equal(row.id,uuid(n));assert.equal(row.actorName,'Χειριστής '+digit);assert.equal(row.sessionId,digit==='1'?'open':'old');
  }
  assert.ok(result.journal.rows.every(row=>row.actorName!=='Ξένος'));
}
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
test('recent sales keep the first movement of each sale and read the ledger once',{skip:!isolated(),timeout:60000},async()=>{
  const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema='recent_sales_'+crypto.randomBytes(6).toString('hex'),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);const db=new PrismaClient({datasourceUrl:url.toString()});
  try{
    for(const sql of TABLES)await db.$executeRawUnsafe(sql);
    await fill(sql=>db.$executeRawUnsafe(sql),900);
    // The ledger is read only from the oldest displayed sale on: older rows cannot belong to these sales.
    await db.$executeRawUnsafe(`INSERT INTO "StoreTransaction" SELECT 'ancient'||id,"companyId","storeId",'ancient','Παλιά κίνηση '||id,'Αρχαίος',"occurredAt"-interval '400 days','OTHER' FROM "Sale" WHERE id<>'legacy-sale'`);
    check(await readAll(mount({store:{findFirst:async()=>({id:'store',name:'Virtual'})},$executeRawUnsafe:async()=>0,$queryRaw:(...args)=>db.$queryRaw(...args)})));
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
