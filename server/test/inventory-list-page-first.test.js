import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {createInventoryArchiveRouter} from '../src/routes/inventory-archive.js';

export const TABLES=[
  'CREATE TABLE "Product"(id text primary key,"companyId" text,sku text,name text,description text,unit text,"vatRate" numeric,"vatDepartmentId" text,"costPrice" numeric,"salePrice" numeric,active boolean default true,"createdAt" timestamptz default now(),"updatedAt" timestamptz default now(),"eDeliveryEnabled" boolean,"efoodEnabled" boolean,"woltEnabled" boolean,"publishStock" boolean,"publishPrices" boolean,"efoodPrice" numeric,"woltPrice" numeric,"categoryId" text,"subcategoryId" text,"masterProductId" text,"productCompanyId" text)',
  'CREATE TABLE "StoreProduct"(id text primary key,"storeId" text,"productId" text,active boolean default true,"salePrice" numeric,"currentStock" numeric,"minStock" numeric,UNIQUE("storeId","productId"))',
  'CREATE TABLE "ProductCategory"(id text primary key,"companyId" text,name text,active boolean default true)',
  'CREATE TABLE "ProductSubcategory"(id text primary key,"companyId" text,"categoryId" text,name text,active boolean default true)',
  'CREATE TABLE "MasterProduct"(id text primary key,"subcategoryName" text,"brandName" text)',
  'CREATE TABLE "ManagementVatDepartment"(id text primary key,"companyId" text,description text,"vatRate" numeric,"cashRegisterDepartment" text,"legacyVatCode" text,active boolean default true)',
  'CREATE TABLE "ManagementProductCompany"(id text primary key,"companyId" text,name text)',
  'CREATE TABLE "StoreBakedBalance"("companyId" text,"storeId" text,"productId" text,"bakedQuantity" numeric,enabled boolean)',
  'CREATE TABLE "ProductBarcode"(id text primary key,"productId" text,barcode text,"createdAt" timestamptz)',
  'CREATE TABLE "Supplier"(id text primary key,"companyId" text,name text)',
  'CREATE TABLE "SupplierProductLink"(id text primary key,"companyId" text,"supplierId" text,"productId" text,active boolean,"createdAt" timestamptz)',
  'CREATE TABLE "PurchaseDocument"(id text primary key,"companyId" text,"storeId" text,"supplierId" text,status text,"documentType" text,"documentNumber" text,"documentDate" timestamptz,"createdAt" timestamptz,"sourceType" text)',
  'CREATE TABLE "PurchaseDocumentLine"(id text primary key,"purchaseDocumentId" text,"productId" text,quantity numeric,"netAmount" numeric,unit text,"unitsPerPackage" numeric)',
  'CREATE TABLE "PurchaseOrder"(id text primary key,"companyId" text,"storeId" text)',
  'CREATE TABLE "PurchaseOrderLine"(id text primary key,"orderId" text,"productId" text,quantity numeric,"netAmount" numeric,"exciseTotal" numeric,"invoiceUnit" text,"stockUnitsPerInvoiceUnit" numeric)',
  'CREATE TABLE "StockMovement"(id text primary key,"storeId" text,"productId" text,"sourceType" text,"sourceId" text,"movementType" text,"unitCost" numeric,"createdAt" timestamptz)',
  'CREATE TABLE "StoreOperatorAudit"(id text primary key,"companyId" text,"storeId" text,"eventType" text,details jsonb,"createdAt" timestamptz)',
  'CREATE TABLE "Sale"(id text primary key,"companyId" text,"storeId" text,status text,"occurredAt" timestamptz)',
  'CREATE TABLE "SaleLine"(id text primary key,"saleId" text,"productId" text,quantity numeric)',
  'CREATE INDEX ON "PurchaseDocumentLine"("productId")','CREATE INDEX ON "PurchaseOrderLine"("orderId")','CREATE INDEX ON "StockMovement"("storeId","productId")',
  'CREATE INDEX ON "StoreOperatorAudit"("storeId","createdAt" DESC)','CREATE INDEX ON "SaleLine"("productId")','CREATE INDEX ON "ProductBarcode"("productId")','CREATE INDEX ON "Product"(name)'
];
// Every price source appears: correction audit, pack correction, order package, plain line, package without units, credit note.
export async function fill(run,products,audits){
  await run(`INSERT INTO "ProductCategory" VALUES ('c0','company','Ποτά'),('c1','company','Καπνικά')`);
  await run(`INSERT INTO "Supplier" SELECT 's'||g,'company','Προμηθευτής '||g FROM generate_series(0,9)g`);
  await run(`INSERT INTO "Product"(id,"companyId",sku,name,unit,"vatRate","costPrice","salePrice",active,"categoryId") SELECT 'p'||g,'company','K'||g,'Είδος '||lpad((g*7919%${products})::text,6,'0'),'PIECE',24,CASE WHEN g%5=0 THEN 1 END,2+g%4,g%13<>0,CASE WHEN g%3<2 THEN 'c'||g%3 END FROM generate_series(1,${products})g`);
  await run(`INSERT INTO "StoreProduct" SELECT 'sp'||g,'store','p'||g,true,CASE WHEN g%6=0 THEN 3 END,g%20,NULL FROM generate_series(1,${products})g`);
  await run(`INSERT INTO "ProductBarcode" SELECT 'b'||g||'-'||k,'p'||g,(5200000000000+g*10+k)::text,'2026-01-01'::timestamptz+k*interval '1 day' FROM generate_series(1,${products})g,generate_series(1,2)k`);
  await run(`INSERT INTO "SupplierProductLink" SELECT 'l'||g||'-'||k,'company','s'||((g+k)%10),'p'||g,k<>1 OR g%2=0,'2026-01-01'::timestamptz+k*interval '1 day' FROM generate_series(1,${products})g,generate_series(1,2)k`);
  await run(`INSERT INTO "PurchaseDocument" SELECT 'd'||g,'company',CASE WHEN g%25=0 THEN 'other' ELSE 'store' END,'s'||g%10,CASE WHEN g%9=0 THEN 'DRAFT' ELSE 'APPROVED' END,CASE WHEN g%11=0 THEN 'CREDIT_NOTE' ELSE 'INVOICE' END,'ΤΔΑ '||g,now()-g*interval '1 day',now()-g*interval '1 day',CASE WHEN g%2=0 THEN 'PURCHASE_ORDER' ELSE 'MANUAL' END FROM generate_series(1,300)g`);
  await run(`INSERT INTO "PurchaseOrder" SELECT id,"companyId","storeId" FROM "PurchaseDocument" WHERE "sourceType"='PURCHASE_ORDER'`);
  await run(`INSERT INTO "PurchaseDocumentLine" SELECT 'pl'||d||'-'||k,'d'||d,'p'||((d*31+k*17)%${products}+1),2,1+(k%5),CASE WHEN k%4=0 THEN 'PACKAGE' ELSE 'PIECE' END,CASE WHEN k%8=0 THEN 24 END FROM generate_series(1,300)d,generate_series(1,20)k`);
  await run(`INSERT INTO "PurchaseOrderLine" SELECT 'ol'||l.id,l."purchaseDocumentId",l."productId",2,l."netAmount",0.1,CASE WHEN length(l.id)%2=0 THEN 'PACKAGE' ELSE 'PIECE' END,6 FROM "PurchaseDocumentLine" l JOIN "PurchaseOrder" o ON o.id=l."purchaseDocumentId"`);
  await run(`INSERT INTO "StockMovement" SELECT 'm'||id,'store',"productId",'PURCHASE_ORDER',"purchaseDocumentId",CASE WHEN length(id)%3=0 THEN 'PURCHASE_PACK_CORRECTION' ELSE 'PURCHASE' END,0.33,now() FROM "PurchaseDocumentLine"`);
  await run(`INSERT INTO "StoreOperatorAudit" SELECT 'a'||g,'company','store','POS_SALE_COMPLETED',jsonb_build_object('text',repeat('x',600)),now()-g*interval '1 minute' FROM generate_series(1,${audits})g`);
  await run(`INSERT INTO "StoreOperatorAudit" SELECT 'fix'||id,'company',CASE WHEN length(id)%2=0 THEN 'store' ELSE 'other' END,'PURCHASE_HISTORICAL_COST_CORRECTED',jsonb_build_object('purchaseDocumentId',"purchaseDocumentId",'corrections',jsonb_build_array(jsonb_build_object('productId',"productId",'unitCost',0.77))),now() FROM "PurchaseDocumentLine" WHERE id LIKE '%-5'`);
  await run(`INSERT INTO "Sale" SELECT 'x'||g,'company','store',CASE WHEN g%10=0 THEN 'CANCELLED' ELSE 'COMPLETED' END,now()-g*interval '20 minutes' FROM generate_series(1,2000)g`);
  await run(`INSERT INTO "SaleLine" SELECT 'xl'||g||'-'||k,'x'||g,'p'||((g*k)%${products}+1),k FROM generate_series(1,2000)g,generate_series(1,2)k`);
}
export function mount(db,create=createInventoryArchiveRouter){
  const router=create({db:{store:{findFirst:async()=>({id:'store',name:'Virtual'})},...db}});
  const route=router.stack.find(layer=>layer.route?.path==='/'&&layer.route.methods.get).route.stack.at(-1).handle;
  return query=>new Promise((resolve,reject)=>route({user:{companyId:'company',role:'OWNER'},query:{storeId:'store',...query}},{status(){return this},json:resolve},reject));
}
export const QUERIES=[{},{page:'2',pageSize:'50'},{status:'ACTIVE'},{status:'INACTIVE'},{q:'0012'},{q:'520000000012'},{q:'%'},{category:'Ποτά'},{category:'ΧΩΡΙΣ ΚΑΤΗΓΟΡΙΑ',page:'2',pageSize:'25'},{productId:'p7'},{q:'δεν υπάρχει'},{marginMin:'10',marginMax:'60'},{marginMin:'60',page:'2',pageSize:'25'},{marginMax:'-5'}];
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
test('product list keeps order, filters, paging and every purchase price source',{skip:!isolated(),timeout:60000},async()=>{
  const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema='product_list_'+crypto.randomBytes(6).toString('hex'),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);const db=new PrismaClient({datasourceUrl:url.toString()});
  try{
    for(const sql of TABLES)await db.$executeRawUnsafe(sql);
    await fill(sql=>db.$executeRawUnsafe(sql),400,500);
    const read=mount({$queryRaw:(...args)=>db.$queryRaw(...args)}),all=await read({pageSize:'200'}),second=await read({pageSize:'200',page:'2'});
    assert.equal(all.total,400);assert.equal(new Set([...all.items,...second.items].map(row=>row.productId)).size,400);
    const names=[...all.items,...second.items].map(row=>row.name);assert.deepEqual(names,[...names].sort());
    const prices=new Set([...all.items,...second.items].map(row=>row.lastPurchasePrice));
    for(const price of [0.77,0.33,null])assert.ok(prices.has(price),`missing price ${price}`);
    const margin=await read({marginMin:'10',marginMax:'60',pageSize:'200'});assert.ok(margin.total>0);assert.equal(margin.items.length,Math.min(200,margin.total));
    assert.equal((await read({q:'δεν υπάρχει'})).items.length,0);
    for(const query of QUERIES)await read(query);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
