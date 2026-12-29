import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {classifySuggestions,createSupplierItemMappingSuggestHandler} from "../src/routes/supplier-item-mapping-suggest.js";

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==="test"&&["localhost","127.0.0.1","postgres"].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
const res=()=>{const r={statusCode:200,body:null,status(c){r.statusCode=c;return r},json(b){r.body=b;return r},sendStatus(c){r.statusCode=c;return r},set(){return r}};return r};
const admin={role:"SUPER_ADMIN",companyId:"c",id:"u"};
const code=(value,description="COCA COLA 330ML")=>({supplierId:"s",supplierName:"Σ",code:value,description,lines:1});
const row=(value,productId,productName,unitsPerPackage=null)=>({supplierId:"s",code:value,productId,productName,unitsPerPackage});

test("suggestions: doubtful matches go to review, never to the sure list",()=>{
 const r=classifySuggestions([code("A"),code("B"),code("C"),code("D"),code("E","ΝΕΡΟ ΒΙΚΟΣ"),code("F")],[
  row("A","p1","COCA COLA 330ML",24),row("A","p1","COCA COLA 330ML",null),
  row("B","p1","COCA COLA 330ML"),row("B","p2","COCA COLA ZERO 330ML"),
  row("C","p1","COCA COLA 330ML",24),row("C","p1","COCA COLA 330ML",6),
  row("D","p3","COCA COLA 500ML"),row("E","p4","ΣΟΚΟΛΑΤΑ LACTA")]);
 assert.deepEqual(r.suggestions.map(x=>[x.supplierItemCode,x.productId,x.unitsPerPackage]),[["A","p1",24]]);
 assert.deepEqual(r.review.map(x=>[x.supplierItemCode,x.why]),[["B","DIFFERENT_CARDS"],["C","DIFFERENT_UNITS"],["D","SIZE_MISMATCH"],["E","UNRELATED_NAME"]]);
 assert.deepEqual(r.missing.map(x=>x.supplierItemCode),["F"]);
});

test("suggestions read other companies, so only the Super Admin may call them",async()=>{
 const h=createSupplierItemMappingSuggestHandler({db:{$queryRaw:async()=>{throw Error("must not query")}}});
 for(const user of [{...admin,role:"OWNER"},{...admin,role:"MANAGER"},{...admin,staffAccess:true},{...admin,tokenType:"STORE_OPERATOR"}]){
  const r=res();await h({user,query:{storeId:"st"}},r,e=>{throw e});assert.equal(r.statusCode,403);
 }
 // Token υποστήριξης του Super Admin (platform support-access): role OWNER με isSuperAdmin.
 for(const user of [{...admin,role:"OWNER",isSuperAdmin:true},{...admin,role:"OWNER",platformRole:"SUPER_ADMIN"}]){
  const r=res();await h({user,query:{storeId:"st",from:"x"}},r,e=>{throw e});assert.equal(r.statusCode,400);
 }
 const bad=res();await h({user:admin,query:{storeId:"st",from:"1/12"}},bad,e=>{throw e});assert.equal(bad.statusCode,400);
});

const fixture=[
 'CREATE TABLE "Store"("id" text,"companyId" text)',
 'CREATE TABLE "Supplier"("id" text,"companyId" text,"name" text,"taxId" text,"active" bool)',
 'CREATE TABLE "Product"("id" text,"companyId" text,"name" text,"active" bool)',
 'CREATE TABLE "StoreProduct"("storeId" text,"productId" text,"active" bool)',
 'CREATE TABLE "ProductBarcode"("productId" text,"barcode" text)',
 'CREATE TABLE "SupplierProductMapping"("companyId" text,"supplierId" text,"supplierItemCode" text,"productId" text,"unitsPerPackage" numeric,"confirmedAt" timestamp)',
 'CREATE TABLE "PurchaseOrder"("id" text,"companyId" text,"storeId" text,"supplierId" text,"status" text,"createdAt" timestamptz)',
 'CREATE TABLE "PurchaseOrderLine"("orderId" text,"productId" text,"supplierCode" text,"description" text,"quantity" numeric)',
 'CREATE TABLE "MyDataInboundDocument"("companyId" text,"storeId" text,"issueDate" timestamp,"rawPayload" jsonb)',
 `INSERT INTO "Store" VALUES('st','c'),('other','x')`,
 `INSERT INTO "Supplier" VALUES('s','c','Σ','EL 123456789',true),('sx','x','Σ','123456789',true),('sy','x','ΑΛΛΟΣ','987654321',true)`,
 `INSERT INTO "Product" VALUES('cola','c','COCA COLA 330ML',true),('plu','c','COCA COLA 330ML',true),('off','c','FANTA 330ML',false),('xcola','x','COLA',true),('xplu','x','COLA',true),('xoff','x','FANTA',true)`,
 `INSERT INTO "StoreProduct" SELECT 'st',"id",true FROM "Product" WHERE "companyId"='c'`,
 `INSERT INTO "ProductBarcode" VALUES('cola','5449000000996'),('xcola','5449000000996'),('plu','1234'),('xplu','1234'),('plu','2100012345678'),('xplu','2100012345678'),('off','5449000011527'),('xoff','5449000011527')`,
 `INSERT INTO "SupplierProductMapping" VALUES('x','sx','A1','xcola',24,now()),('x','sx','PLU','xplu',1,now()),('x','sx','OFF','xoff',1,now()),('x','sx','OLD','xcola',1,now()),('x','sx','DONE','xcola',1,now()),('x','sy','B1','xcola',1,now()),('c','s','DONE','cola',1,now())`,
 `INSERT INTO "PurchaseOrder" VALUES('o1','c','st','s','NEW','2026-12-20'),('o2','c','st','s','NEW','2026-12-20'),('o3','c','st','s','INVOICED','2026-12-20')`,
 `INSERT INTO "MyDataInboundDocument" VALUES('c','st','2026-12-02','{"mydataDraftOrderId":"o1"}'),('c','st','2026-11-02','{"mydataDraftOrderId":"o2"}')`,
 `INSERT INTO "PurchaseOrderLine" VALUES('o1',NULL,'a 1','COCA COLA 330ML',1),('o1',NULL,'A1','COCA COLA 330ML',2),('o1',NULL,'PLU','COCA COLA',1),('o1',NULL,'OFF','FANTA 330ML',1),('o1',NULL,'B1','COCA COLA',1),('o1',NULL,'DONE','COCA COLA',1),('o1','cola','HAS','COCA COLA',1),('o2',NULL,'OLD','COCA COLA 330ML',1),('o3',NULL,'INV','COCA COLA',1)`
];
test("suggestions: same VAT + code + real barcode, active card of this store, from the given issue date",{skip:!isolated()},async()=>{
 const {PrismaClient}=await import("@prisma/client");
 const root=new PrismaClient(),schema="map_suggest_"+randomUUID().replaceAll("-","");
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set("schema",schema);const db=new PrismaClient({datasourceUrl:url.toString()});
 try{
  await root.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  for(const sql of fixture)await db.$executeRawUnsafe(sql);
  const h=createSupplierItemMappingSuggestHandler({db}),r=res();
  await h({user:admin,query:{storeId:"st",from:"2026-12-01"}},r,e=>{throw e});
  assert.deepEqual(r.body.suggestions,[{supplierId:"s",supplierName:"Σ",supplierItemCode:"A1",description:"COCA COLA 330ML",lines:2,productId:"cola",product:"COCA COLA 330ML",unitsPerPackage:24}]);
  assert.deepEqual(r.body.review,[]);
  assert.deepEqual(r.body.missing.map(x=>x.supplierItemCode).sort(),["B1","OFF","PLU"]);
  assert.doesNotMatch(JSON.stringify(r.body),/xcola|"sx"|other/);
  const all=res();await h({user:admin,query:{storeId:"st"}},all,e=>{throw e});
  assert.deepEqual(all.body.suggestions.map(x=>x.supplierItemCode).sort(),["A1","OLD"]);
  const foreign=res();await h({user:admin,query:{storeId:"other"}},foreign,e=>{throw e});assert.equal(foreign.statusCode,404);
 }finally{await db.$disconnect();await root.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await root.$disconnect()}
});
