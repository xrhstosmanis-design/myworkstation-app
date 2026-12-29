import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {cardName,parseRules,planProducts,printedPrice,vatDepartmentFor} from '../src/services/products-from-drafts-plan.js';
import {productsFromDrafts} from '../src/services/products-from-drafts.js';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
const line=(id,vat,supplierCode,description,o={})=>({id,vat,orderId:'o',supplierCode,description,quantity:10,netAmount:10,exciseTotal:0,grossAmount:12.4,vatRate:24,invoiceUnit:'PIECE',stockUnitsPerInvoiceUnit:1,issueDate:'2026-12-01',...o});
const plan=(lines,rules='',hints={})=>planProducts({lines,rules:parseRules(rules),hints:new Map(Object.entries(hints))});

test('rules: first match, supplier scope, whole word, expense, bad line refused',()=>{
 const cards=plan([line('1','111111111','A','SOL ΜΠΥΡΑ'),line('2','111111111','B','SOLAR DRINK'),line('3','222222222','C','ΡΑΦΙΕΡΑ')],'SOL! => ΚΑΒΑ > ΜΠΥΡΕΣ\n@222222222 * => ΕΞΟΔΟ\n@111111111 * => ΨΥΓΕΙΟ > ΑΝΑΨΥΚΤΙΚΑ');
 assert.deepEqual(cards.cards.map(c=>[c.name,c.subcategory]),[['SOL ΜΠΥΡΑ','ΜΠΥΡΕΣ'],['SOLAR DRINK','ΑΝΑΨΥΚΤΙΚΑ']]);
 assert.deepEqual(cards.expenses.map(e=>e.lineId),['3']);
 assert.throws(()=>parseRules('ΧΩΡΙΣ ΒΕΛΟΣ'),{status:400});
});

test('each supplier code is its own card, also with the same text; shared only by rule or ΕΦΚ twin',()=>{
 const r=plan([line('1','111111111','A1','CHIPS 125g'),line('2','111111111','A2','CHIPS 125g'),line('3','111111111','K1','ΚΑΦΕΣ'),line('4','111111111','ΕΦΚ-K1','ΚΑΦΕΣ'),line('5','111111111','N1','ΝΕΡΟ ΒΙΚΟΣ 0,5L'),line('6','222222222','N9','ΝΕΡΟ ΖΑΓΟΡΙ 0,5L')],'ΝΕΡΟ => Ψ > ΝΕΡΑ => ΝΕΡΟ 500ML');
 assert.deepEqual(r.cards.map(c=>c.name).sort(),['CHIPS 125g (A1)','CHIPS 125g (A2)','ΚΑΦΕΣ','ΝΕΡΟ 500ML'].sort());
});

test('price: printed tobacco price, then other stores, never below cost or with other VAT',()=>{
 assert.equal(cardName('MARLBORO RED *4.80*',0),'MARLBORO RED');assert.equal(printedPrice('MARLBORO RED *4.80*',0),4.8);
 const h=(salePrice,vatRate=24)=>[{salePrice,vatRate,unitsPerPackage:1,barcodes:[]}];
 const price=hints=>plan([line('1','111111111','A','COLA')],'',{'111111111|A':hints}).cards[0].salePrice;
 assert.deepEqual([price(h(2)),price(h(1)),price(h(2,13)),price([])],[2,0,0,0]);
});

test('VAT department: tobacco name wins, otherwise ΕΙΔΗ',()=>{
 const d=[{id:'a',vatRate:0,description:'ΚΑΡΤΕΣ'},{id:'b',vatRate:0,description:'ΚΑΠΝΙΚΑ'},{id:'c',vatRate:0,description:'ΕΙΔΗ 0'}];
 assert.deepEqual([vatDepartmentFor(d,0,'ΚΑΠΝΙΚΑ')?.id,vatDepartmentFor(d,0,'ΕΙΔΗ ΚΑΠΝΙΣΤΟΥ')?.id,vatDepartmentFor(d,24,'Χ')],['b','c',null]);
});

test('connector: Super Admin only, one write after confirmation with the same fingerprint',async()=>{
 const calls=[],grant=kind=>({kind,displayName:'Δ',identity:{userId:'u1',companyId:'c1',sessionId:'s1',sessionVersion:1,kind,authorization:'Bearer n'}});
 const native=async(g,r)=>{calls.push(r);return {ok:true,data:{ok:true,preview:r.body?.preview,products:3,draftsGetSupplier:2,fingerprint:'f'.repeat(64)}}};
 const ctx={native,platform:{scoped:async()=>'Bearer scoped'},confirmations:createConfirmations()},args={storeId:'st1',content:'* => Α > Β'};
 assert.equal((await callClaudeTool(grant('OWNER'),'mws_prepare_products_from_drafts',args,ctx)).ok,false);
 const p=await callClaudeTool(grant('SUPER_ADMIN'),'mws_prepare_products_from_drafts',args,ctx),writes=()=>calls.filter(c=>c.body?.preview===false);
 assert.equal(p.products,3);assert.equal(writes().length,0);
 assert.equal((await callClaudeTool(grant('SUPER_ADMIN'),'mws_confirm',{confirmationId:p.confirmationId},ctx)).done,'PRODUCTS_FROM_DRAFTS');
 await callClaudeTool(grant('SUPER_ADMIN'),'mws_confirm',{confirmationId:p.confirmationId},ctx);
 assert.equal(writes().length,1);assert.equal(writes()[0].body.fingerprint,'f'.repeat(64));
});

const DDL=`CREATE TABLE "Store"("id" text PRIMARY KEY,"companyId" text NOT NULL);
CREATE TABLE "Supplier"("id" text PRIMARY KEY,"companyId" text NOT NULL,"name" text NOT NULL,"taxId" text,"active" boolean NOT NULL DEFAULT true,"createdAt" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "PurchaseOrder"("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"supplierId" text,"status" text NOT NULL DEFAULT 'NEW',"invoiceNumber" text,"sourceDocumentId" text,"updatedAt" timestamptz);
CREATE TABLE "PurchaseDocument"("id" text PRIMARY KEY,"companyId" text NOT NULL,"supplierId" text,"purchaseOrderId" text,"status" text NOT NULL DEFAULT 'DRAFT',"updatedAt" timestamp);
CREATE TABLE "MyDataInboundDocument"("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"issuerVat" text,"invoiceType" text,"issueDate" date,"rawPayload" jsonb NOT NULL);
CREATE TABLE "PurchaseOrderLine"("id" text PRIMARY KEY,"orderId" text NOT NULL,"productId" text,"supplierCode" text,"description" text NOT NULL,"quantity" numeric NOT NULL DEFAULT 10,"netAmount" numeric NOT NULL DEFAULT 10,"exciseTotal" numeric NOT NULL DEFAULT 0,"grossAmount" numeric NOT NULL DEFAULT 12.4,"vatRate" numeric NOT NULL DEFAULT 24,"invoiceUnit" text DEFAULT 'PIECE',"stockUnitsPerInvoiceUnit" numeric DEFAULT 1,"resolutionStatus" text NOT NULL DEFAULT 'MATCHED',"ocrLineType" text NOT NULL DEFAULT 'PRODUCT',"printedMeasureUnit" text,"updatedAt" timestamptz);
CREATE TABLE "Product"("id" text PRIMARY KEY,"companyId" text NOT NULL,"sku" text,"name" text NOT NULL,"categoryId" text,"subcategoryId" text,"vatDepartmentId" text,"unit" text,"vatRate" numeric,"vatVerified" boolean,"salePrice" numeric,"costPrice" numeric,"trackStock" boolean,"active" boolean NOT NULL DEFAULT true);
CREATE TABLE "ProductBarcode"("id" text PRIMARY KEY,"productId" text NOT NULL,"barcode" text NOT NULL);
CREATE TABLE "StoreProduct"("id" text PRIMARY KEY,"storeId" text NOT NULL,"productId" text NOT NULL,"salePrice" numeric,"currentStock" numeric,"active" boolean NOT NULL DEFAULT true,"updatedAt" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "SupplierProductMapping"("id" text PRIMARY KEY,"companyId" text NOT NULL,"supplierId" text NOT NULL,"supplierItemCode" text NOT NULL,"productId" text NOT NULL,"lastDescription" text,"unitsPerPackage" numeric,"usageCount" int,"confirmedByUserId" text,UNIQUE("companyId","supplierId","supplierItemCode"));
CREATE TABLE "ProductCategory"("id" text PRIMARY KEY,"companyId" text NOT NULL,"name" text NOT NULL,"active" boolean NOT NULL DEFAULT true);
CREATE TABLE "ProductSubcategory"("id" text PRIMARY KEY,"companyId" text NOT NULL,"categoryId" text NOT NULL,"name" text NOT NULL,"active" boolean NOT NULL DEFAULT true);
CREATE TABLE "ManagementVatDepartment"("id" text PRIMARY KEY,"companyId" text NOT NULL,"description" text NOT NULL,"vatRate" numeric NOT NULL,"active" boolean NOT NULL DEFAULT true);
CREATE TABLE "KioskAuditEvent"("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text,"eventType" text NOT NULL,"productId" text,"productName" text,"sku" text,"quantity" numeric,"unitPrice" numeric,"oldActive" boolean,"newActive" boolean,"reason" text,"sourceType" text,"sourceId" text,"shiftId" text,"actorId" text,"actorName" text,"details" jsonb,"createdAt" timestamptz)`;

test('PostgreSQL: suppliers, barcode-free products, mappings and lines in one write; other drafts and companies stay',{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client'),schema='from_drafts_'+randomUUID().replaceAll('-',''),admin=new PrismaClient();let db;
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);db=new PrismaClient({datasourceUrl:url.toString()});
  const exec=async sql=>{for(const s of sql.split(';').map(v=>v.trim()).filter(Boolean))await db.$executeRawUnsafe(s)};
  await exec(DDL);
  await exec(`INSERT INTO "Store" VALUES ('s','c'),('sB','b');
   INSERT INTO "Supplier"("id","companyId","name","taxId") VALUES ('supB','b','ΑΝΑΨΥΚΤΙΚΑ ΑΕ','111111111');
   INSERT INTO "Product"("id","companyId","sku","name","vatRate","salePrice") VALUES ('pB','b','7','Cola Β',24,2);
   INSERT INTO "ProductBarcode" VALUES ('bc','pB','5200000000011');
   INSERT INTO "StoreProduct"("id","storeId","productId","salePrice","currentStock") VALUES ('spB','sB','pB',2.5,9);
   INSERT INTO "SupplierProductMapping"("id","companyId","supplierId","supplierItemCode","productId") VALUES ('mB','b','supB','A1','pB');
   INSERT INTO "ProductCategory"("id","companyId","name") VALUES ('k','c','ΨΥΓΕΙΟ');INSERT INTO "ProductSubcategory"("id","companyId","categoryId","name") VALUES ('u','c','k','ΑΝΑΨΥΚΤΙΚΑ');
   INSERT INTO "ManagementVatDepartment"("id","companyId","description","vatRate") VALUES ('v24','c','ΕΙΔΗ 24',24);
   INSERT INTO "PurchaseDocument"("id","companyId") VALUES ('d1','c');
   INSERT INTO "PurchaseOrder"("id","companyId","storeId","status","sourceDocumentId","invoiceNumber") VALUES ('o1','c','s','NEW','d1','Τ1'),('o2','c','s','NEW',NULL,'Τ2'),('o3','c','s','INVOICED',NULL,'Τ3'),('oc','c','s','NEW',NULL,'Π1');
   INSERT INTO "MyDataInboundDocument" VALUES ('i1','c','s','111111111','1.1','2026-12-01','{"mydataDraftOrderId":"o1","xml":"<invoice/>"}'),
    ('i2','c','s','222222222','1.1','2026-12-02','{"mydataDraftOrderId":"o2","xml":"<invoice><issuer><vatNumber>222222222</vatNumber><name>ΡΑΦΙΑ ΟΕ</name></issuer></invoice>"}'),
    ('i3','c','s','111111111','1.1','2026-12-02','{"mydataDraftOrderId":"o3"}'),('ic','c','s','111111111','5.2','2026-12-02','{"mydataDraftOrderId":"oc"}');
   INSERT INTO "PurchaseOrderLine"("id","orderId","supplierCode","description") VALUES ('l1','o1','A1','COLA 330'),('l2','o1','','ΧΥΜΟΣ ΧΩΡΙΣ ΚΩΔΙΚΟ'),('l3','o2','R1','ΡΑΦΙΕΡΑ'),('l4','o3','A1','COLA 330'),('lc','oc','Z','ΕΚΠΤΩΣΗ')`);
  await exec(`UPDATE "PurchaseOrderLine" SET "printedMeasureUnit"='KG',"invoiceUnit"='PACKAGE' WHERE "id"='l2'`);
  const input={companyId:'c',storeId:'s',content:'@222222222 * => ΕΞΟΔΟ\n* => ΨΥΓΕΙΟ > ΑΝΑΨΥΚΤΙΚΑ',actorId:'admin'};
  const p=await productsFromDrafts(db,input);
  assert.deepEqual([p.products,p.withPrice,p.newSuppliers,p.draftsGetSupplier,p.linesLinked,p.supplierCodes],[2,1,2,3,2,1]);
  assert.deepEqual(p.expenseDrafts.map(e=>e.orderId),['o2']);
  const n=async t=>(await db.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "${t}"`))[0].n;
  assert.equal(await n('Product'),1);
  await assert.rejects(productsFromDrafts(db,{...input,preview:false}),{status:400});
  await assert.rejects(productsFromDrafts(db,{...input,preview:false,fingerprint:'0'.repeat(64)}),{status:409});
  await assert.rejects(productsFromDrafts(db,{...input,content:'* => ΛΑΘΟΣ > ΧΧΧ'}),{status:400});
  await productsFromDrafts(db,{...input,preview:false,fingerprint:p.fingerprint});
  const made=await db.$queryRawUnsafe(`SELECT p."name",p."salePrice"::float8 AS s,p."costPrice"::float8 AS c,p."active",p."subcategoryId" AS u,p."vatDepartmentId" AS v,sp."currentStock"::float8 AS q FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" WHERE p."companyId"='c' ORDER BY 1`);
  assert.deepEqual(made,[{name:'COLA 330',s:2.5,c:1,active:true,u:'u',v:'v24',q:0},{name:'ΧΥΜΟΣ ΧΩΡΙΣ ΚΩΔΙΚΟ',s:0,c:1,active:true,u:'u',v:'v24',q:0}]);
  assert.deepEqual((await db.$queryRawUnsafe(`SELECT "printedMeasureUnit" AS m,"invoiceUnit" AS u FROM "PurchaseOrderLine" WHERE "id"='l2'`))[0],{m:null,u:'PIECE'});
  assert.equal(await n('ProductBarcode'),1);assert.equal(await n('SupplierProductMapping'),2);
  assert.deepEqual((await db.$queryRawUnsafe(`SELECT "id" FROM "PurchaseOrderLine" WHERE "productId" IS NULL ORDER BY 1`)).map(r=>r.id),['l3','l4','lc']);
  assert.deepEqual((await db.$queryRawUnsafe(`SELECT "id" FROM "PurchaseOrder" WHERE "supplierId" IS NULL`)).map(r=>r.id),['o3']);
  assert.equal((await db.$queryRawUnsafe(`SELECT s."name" FROM "PurchaseDocument" d JOIN "Supplier" s ON s."id"=d."supplierId"`))[0].name,'ΑΝΑΨΥΚΤΙΚΑ ΑΕ');
  await assert.rejects(productsFromDrafts(db,{...input,preview:false,fingerprint:p.fingerprint}),{status:409});
  assert.equal((await productsFromDrafts(db,input)).products,0);
 }finally{
  await db?.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(()=>{});await admin.$disconnect();
 }
});
