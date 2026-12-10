import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {previewCoffeeTransfer,applyCoffeeTransfer,SOURCE_STORE,TARGET_STORE} from '../src/services/lykovrysi-coffee-transfer.js';
let native=false;
try{const u=new URL(process.env.DATABASE_URL);native=process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{}
let PGlite;try{({PGlite}=await import('@electric-sql/pglite'))}catch{}
const normalize=x=>({quickKeys:[],categories:[],...x});
const ddl=`
CREATE TABLE "Company" (id text primary key,name text,active boolean default true);
CREATE TABLE "Store" (id text primary key,"companyId" text,name text,active boolean default true);
CREATE TABLE "ProductCategory" (id text primary key,"companyId" text,name text,"sortOrder" int default 0,active boolean default true);
CREATE TABLE "ProductSubcategory" (id text primary key,"companyId" text,"categoryId" text,name text,property text,classification text,points numeric,"pluGroup" int,active boolean default true);
CREATE TABLE "ManagementVatDepartment" (id text primary key,"companyId" text,description text,"vatRate" numeric,active boolean default true);
CREATE TABLE "Product" (id text primary key,"companyId" text,"categoryId" text,"subcategoryId" text,"vatDepartmentId" text,sku text,name text,description text,unit text default 'PIECE',"vatRate" numeric,"vatVerified" boolean default true,"salePrice" numeric default 0,"costPrice" numeric default 0,"trackStock" boolean default true,"staffPrice" numeric,"deliveryPrice" numeric,capacity numeric,"allowDiscount" boolean default true,"allowPosPriceChange" boolean default false,"freeSalePrice" boolean default false,"negativeStockWarning" boolean default false,"isSet" boolean default false,"isRecipe" boolean default false,"discountA" numeric default 0,"discountB" numeric default 0,"discountC" numeric default 0,active boolean default true);
CREATE TABLE "ProductBarcode" (id text primary key,"productId" text,barcode text,"unitMultiplier" numeric,"salePrice" numeric,name text);
CREATE TABLE "StoreProduct" (id text primary key,"storeId" text,"productId" text,"salePrice" numeric,"currentStock" numeric default 0,active boolean default true);
CREATE TABLE "ManagementModifierGroup" (id text primary key,"companyId" text,description text,active boolean default true);
CREATE TABLE "ManagementModifier" (id text primary key,"companyId" text,"groupId" text,sequence int,description text,price numeric,"costNet" numeric,active boolean default true);
CREATE TABLE "PreparationProductSettings" ("companyId" text,"productId" text,"preparationEnabled" boolean,"environmentalFee" numeric,"productionStation" text,"autoPrint" boolean,"recipeProfileVersion" int,primary key("companyId","productId"));
CREATE TABLE "PreparationRecipeLine" (id text primary key,"companyId" text,"productId" text,"ingredientProductId" text,quantity numeric,unit text,automatic boolean,"updatedBy" text,"updatedByName" text);
CREATE TABLE "PreparationProductModifierGroup" (id text primary key,"companyId" text,"productId" text,"groupId" text,required boolean,"minSelections" int,"maxSelections" int,sequence int);
CREATE TABLE "PreparationModifierConsumption" (id text primary key,"companyId" text,"modifierId" text,"ingredientProductId" text,quantity numeric,unit text,"multiplierMode" text);
CREATE TABLE "ProductSetItem" (id text primary key,"companyId" text,"productId" text,"relatedProductId" text,quantity numeric,"salePrice" numeric,"updatedBy" text,"updatedByName" text);
CREATE TABLE "StorePosLayout" ("storeId" text primary key,"companyId" text,"layoutJson" jsonb,version int,"publishedBy" text,"publishedAt" timestamptz);
CREATE TABLE "StoreOperatorAudit" (id text primary key,"companyId" text,"storeId" text,"actorId" text,"eventType" text,details jsonb);
`;
async function open(){
 if(native){const {PrismaClient}=await import('@prisma/client');const admin=new PrismaClient();const schema='coffee_'+randomUUID().replaceAll('-','');await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);const u=new URL(process.env.DATABASE_URL);u.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:u.toString()});return {db,close:async()=>{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);await admin.$disconnect()}}}
 const pg=new PGlite();const adapt=conn=>{const query=async(sql,values)=>{if(Array.isArray(sql)){let text='';sql.forEach((s,i)=>{text+=s;if(i<values.length)text+=`$${i+1}`});sql=text}return conn.query(sql,values)};const db={$queryRaw:(sql,...values)=>query(sql,values).then(r=>r.rows),$queryRawUnsafe:(sql,...values)=>query(sql,values).then(r=>r.rows),$executeRaw:(sql,...values)=>query(sql,values).then(r=>r.affectedRows),$executeRawUnsafe:(sql,...values)=>query(sql,values).then(r=>r.affectedRows)};db.$transaction=fn=>pg.transaction(tx=>fn(adapt(tx)));return db};return {db:adapt(pg),close:()=>pg.close()};
}
async function seed(db){for(const sql of ddl.split(';').map(x=>x.trim()).filter(Boolean))await db.$executeRawUnsafe(sql);
 await db.$executeRawUnsafe(`INSERT INTO "Company" VALUES ('source','DAILY BITE',true),('target','ALL DAY STORES',true)`);
 await db.$executeRaw`INSERT INTO "Store" VALUES (${SOURCE_STORE},'source','DAILY BITE',true),(${TARGET_STORE},'target','Λυκόβρυση',true)`;
 await db.$executeRawUnsafe(`INSERT INTO "ProductCategory" (id,"companyId",name) VALUES ('cold','source','ΡΟΦΗΜΑΤΑ ΚΡΥΑ ΠΑΡΑΓΩΓΗΣ'),('materials','source','ΥΛΙΚΑ')`);
 await db.$executeRawUnsafe(`INSERT INTO "ManagementVatDepartment" (id,"companyId",description,"vatRate") VALUES ('v13','source','ΦΠΑ 13%',13),('v24','source','ΦΠΑ 24%',24),('t13','target','ΦΠΑ 13%',13),('t24','target','ΦΠΑ 24%',24)`);
 for(const [id,name,cat,unit,price,vat] of [['drink','FREDDO ESPRESSO','cold','PIECE',2.25,13],['coffee','ΚΑΦΕΣ','materials','KG',0,13],['sugar','ΖΑΧΑΡΗ','materials','KG',0,13],['fee','ΠΕΡΙΒ ΤΕΛΟΣ','materials','PIECE',.05,24]]){
  await db.$executeRaw`INSERT INTO "Product" (id,"companyId","categoryId","vatDepartmentId",sku,name,unit,"salePrice","vatRate","isRecipe","isSet") VALUES (${id},'source',${cat},${vat===13?'v13':'v24'},${id},${name},${unit},${price},${vat},${id==='drink'},${id==='drink'})`;
  await db.$executeRaw`INSERT INTO "StoreProduct" (id,"storeId","productId","salePrice","currentStock") VALUES (${id},${SOURCE_STORE},${id},${price},123)`;
 }
 await db.$executeRawUnsafe(`INSERT INTO "Product" (id,"companyId",sku,name,unit,"salePrice","vatRate") VALUES ('control','target','control','MARKET CONTROL','PIECE',3,13)`);
 await db.$executeRaw`INSERT INTO "StoreProduct" (id,"storeId","productId","salePrice","currentStock") VALUES ('control',${TARGET_STORE},'control',3,7)`;
 await db.$executeRawUnsafe(`INSERT INTO "ManagementModifierGroup" VALUES ('s','source','Ζάχαρη',true)`);
 await db.$executeRawUnsafe(`INSERT INTO "ManagementModifier" VALUES ('m','source','s',0,'Μέτριος',0,0,true)`);
 await db.$executeRawUnsafe(`INSERT INTO "PreparationProductSettings" VALUES ('source','drink',true,0,'ΠΑΡΑΓΩΓΗ',true,0)`);
 await db.$executeRawUnsafe(`INSERT INTO "PreparationRecipeLine" VALUES ('r','source','drink','coffee',18,'GR',true,null,null)`);
 await db.$executeRawUnsafe(`INSERT INTO "PreparationProductModifierGroup" VALUES ('l','source','drink','s',true,1,1,0)`);
 await db.$executeRawUnsafe(`INSERT INTO "PreparationModifierConsumption" VALUES ('c','source','m','sugar',4,'GR','FIXED')`);
 await db.$executeRawUnsafe(`INSERT INTO "ProductSetItem" VALUES ('f','source','drink','fee',1,.05,null,null)`);
 await db.$executeRawUnsafe(`INSERT INTO "ProductBarcode" VALUES ('b','drink','123',1,null,'scan')`);
}
test('PostgreSQL: atomic transfer remaps every dependency, preserves source/control stock, rejects stale preview and safely replays',{skip:!native&&!PGlite},async()=>{
 const {db,close}=await open();try{await seed(db);const before=await db.$queryRawUnsafe('SELECT row_to_json(t) AS row FROM "StoreProduct" t ORDER BY id');const p=await previewCoffeeTransfer(db,normalize);assert.equal(p.drinks,1);assert.equal(p.ingredients,3);assert.equal(p.recipeLines,1);
 await assert.rejects(applyCoffeeTransfer(db,normalize,{hash:'0'.repeat(64),actorId:'u'}),/άλλαξε/);
 assert.equal((await db.$queryRawUnsafe('SELECT count(*)::int AS n FROM "Product"'))[0].n,5);
 const result=await applyCoffeeTransfer(db,normalize,{hash:p.hash,actorId:'u'});assert.equal(result.ok,true);
 const after=await db.$queryRawUnsafe('SELECT row_to_json(t) AS row FROM "StoreProduct" t ORDER BY id');assert.deepEqual(after.filter(x=>!String(x.row.productId).startsWith('lyk-coffee-')),before);assert.equal(after.filter(x=>String(x.row.productId).startsWith('lyk-coffee-')).length,4);assert.ok(after.filter(x=>String(x.row.productId).startsWith('lyk-coffee-')).every(x=>Number(x.row.currentStock)===0));
 const related=await db.$queryRawUnsafe(`SELECT r.*,p."companyId" AS pc,i."companyId" AS ic FROM "PreparationRecipeLine" r JOIN "Product" p ON p.id=r."productId" JOIN "Product" i ON i.id=r."ingredientProductId" WHERE r."companyId"='target'`);assert.equal(related.length,1);assert.equal(related[0].pc,'target');assert.equal(related[0].ic,'target');assert.equal(Number(related[0].quantity),18);assert.equal(related[0].unit,'GR');
 const sugar=await db.$queryRawUnsafe(`SELECT * FROM "PreparationModifierConsumption" WHERE "companyId"='target'`);assert.equal(Number(sugar[0].quantity),4);assert.match(sugar[0].modifierId,/^lyk-coffee-/);assert.match(sugar[0].ingredientProductId,/^lyk-coffee-/);
 assert.equal((await previewCoffeeTransfer(db,normalize)).alreadyApplied,true);assert.equal((await applyCoffeeTransfer(db,normalize,{hash:p.hash,actorId:'u'})).alreadyApplied,true);assert.equal((await db.$queryRawUnsafe('SELECT count(*)::int AS n FROM "Product"'))[0].n,9);
 }finally{await close()}
});
test('PostgreSQL: mid-transfer failure rolls back products and catalog changes',{skip:!native&&!PGlite},async()=>{const {db,close}=await open();try{await seed(db);const p=await previewCoffeeTransfer(db,normalize);await db.$executeRawUnsafe(`ALTER TABLE "ManagementModifierGroup" ADD CONSTRAINT refuse_target CHECK ("companyId" <> 'target')`);await assert.rejects(applyCoffeeTransfer(db,normalize,{hash:p.hash,actorId:'u'}));assert.equal((await db.$queryRawUnsafe('SELECT count(*)::int AS n FROM "Product"'))[0].n,5);assert.equal((await db.$queryRawUnsafe('SELECT count(*)::int AS n FROM "StoreOperatorAudit"'))[0].n,0);}finally{await close()}});
