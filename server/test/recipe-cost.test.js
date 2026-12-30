import test from 'node:test';
import assert from 'node:assert/strict';
import {recipeCosts,readRecipeCosts,applyRecipeCosts,readSaleRecipeCosts,RECIPE_COST_UPDATED} from '../src/services/recipe-cost.js';

const p=(id,unit,costPrice,sku=id)=>({id,sku,name:id,unit,active:true,costPrice,salePrice:2.26,vatRate:13});
const dose=(productId,ingredientProductId,quantity,unit)=>({productId,ingredientProductId,quantity,unit,automatic:true}),holds=(productId,ingredientProductId,quantity,unit)=>({...dose(productId,ingredientProductId,quantity,unit),automatic:false});

test('a recipe costs exactly its materials: kilos, litres, bottles, packs of cups, water free',()=>{
 const products=[p('drink','PIECE',.6),p('beans','GR',0,'MWS-PREP-COFFEE-BEANS'),p('bag','KG',26),p('milk','LITER',2),p('bottle','PIECE',3),p('cups','PIECE',5),p('water','ML',0,'MWS-PREP-WATER')];
 const r=recipeCosts({products,lines:[holds('beans','bag',1000,'GR'),holds('bottle','bottle',1500,'ML'),holds('cups','cups',100,'PCS'),
  dose('drink','beans',18,'GR'),dose('drink','milk',100,'ML'),dose('drink','bottle',150,'ML'),dose('drink','cups',1,'PCS'),dose('drink','water',200,'ML')]}).recipes.get('drink');
 assert.equal(r.cost,.468+.2+.3+.05);assert.deepEqual(r.missing,[]);
});
test('sandwich inside another recipe works; unknown, ambiguous and circular materials never become zero',()=>{
 const products=[p('menu','PIECE',0),p('sandwich','PIECE',0),p('bread','PIECE',.2),p('ham','KG',8),p('mix','GR',0,'MWS-PREP-MIX'),p('a','KG',1),p('b','KG',2),p('bad','PIECE',0),p('loop','PIECE',1),p('free','PIECE',0)];
 const {recipes}=recipeCosts({products,lines:[dose('sandwich','bread',1,'PCS'),dose('sandwich','ham',50,'GR'),dose('menu','sandwich',2,'PCS'),
  holds('mix','a',1000,'GR'),holds('mix','b',1000,'GR'),dose('bad','mix',5,'GR'),dose('bad','bread',5,'GR'),dose('bad','free',1,'PCS'),dose('loop','loop',1,'PCS')]});
 assert.equal(recipes.get('sandwich').cost,.6);assert.equal(recipes.get('menu').cost,1.2);
 assert.equal(recipes.get('bad').cost,null);assert.deepEqual(recipes.get('bad').missing.map(m=>m.why),['πάνω από μία κάρτα αγοράς','δεν ξέρω πόσα GR έχει μία μονάδα της κάρτας','δεν έχει τιμή αγοράς']);
 assert.equal(recipes.get('loop').cost,null);
});

// Isolated loopback TEMP data only.
test('card cost follows the recipe and purchase prices, incomplete stays; each sale costs what it really used',{skip:!process.env.DATABASE_URL,timeout:45000},async()=>{
 const url=new URL(process.env.DATABASE_URL);assert.ok(['localhost','127.0.0.1'].includes(url.hostname));assert.match(url.pathname,/test/i);
 const {PrismaClient}=await import('@prisma/client'),prisma=new PrismaClient(),rollback=new Error('rollback');
 try{await assert.rejects(prisma.$transaction(async tx=>{
  for(const sql of [
   'CREATE TEMP TABLE "Store" ("id" TEXT,"companyId" TEXT,"active" BOOLEAN)',
   'CREATE TEMP TABLE "Product" ("id" TEXT,"companyId" TEXT,"name" TEXT,"sku" TEXT,"unit" TEXT,"active" BOOLEAN,"costPrice" NUMERIC(16,6),"salePrice" NUMERIC(14,4),"vatRate" NUMERIC(6,2),"updatedAt" TIMESTAMP)',
   'CREATE TEMP TABLE "PreparationRecipeLine" ("id" TEXT,"companyId" TEXT,"productId" TEXT,"ingredientProductId" TEXT,"quantity" NUMERIC(14,4),"unit" TEXT,"automatic" BOOLEAN)',
   'CREATE TEMP TABLE "Recipe" ("id" TEXT,"companyId" TEXT,"productId" TEXT,"yieldQuantity" NUMERIC(14,4),"active" BOOLEAN)',
   'CREATE TEMP TABLE "RecipeItem" ("id" TEXT,"recipeId" TEXT,"ingredientProductId" TEXT,"quantity" NUMERIC(14,4),"unit" TEXT)',
   'CREATE TEMP TABLE "ManagementModifierGroup" ("id" TEXT,"companyId" TEXT,"description" TEXT,"active" BOOLEAN)',
   'CREATE TEMP TABLE "ManagementModifier" ("id" TEXT,"companyId" TEXT,"groupId" TEXT,"sequence" INT,"description" TEXT,"active" BOOLEAN)',
   'CREATE TEMP TABLE "PreparationModifierConsumption" ("id" TEXT,"companyId" TEXT,"modifierId" TEXT,"ingredientProductId" TEXT,"quantity" NUMERIC(14,4),"unit" TEXT)',
   'CREATE TEMP TABLE "PreparationProductModifierGroup" ("companyId" TEXT,"productId" TEXT,"groupId" TEXT)',
   'CREATE TEMP TABLE "StoreOperatorAudit" ("id" TEXT,"companyId" TEXT,"storeId" TEXT,"operatorId" TEXT,"actorId" TEXT,"eventType" TEXT,"details" JSONB)',
   'CREATE TEMP TABLE "Sale" ("id" TEXT,"companyId" TEXT,"storeId" TEXT,"status" TEXT,"transactionMode" TEXT,"source" TEXT,"originalSaleId" TEXT,"occurredAt" TIMESTAMP)',
   'CREATE TEMP TABLE "SaleLine" ("saleId" TEXT,"productId" TEXT,"quantity" NUMERIC)',
   'CREATE TEMP TABLE "PreparationStockConsumption" ("companyId" TEXT,"saleId" TEXT,"sourceProductId" TEXT,"ingredientProductId" TEXT,"quantity" NUMERIC(14,4),"unit" TEXT)',
   'CREATE TEMP TABLE "PurchaseDocumentLine" ("purchaseDocumentId" TEXT,"productId" TEXT)','CREATE TEMP TABLE "PurchaseDocument" ("id" TEXT,"companyId" TEXT,"status" TEXT)',
   `INSERT INTO "Store" VALUES ('s1','c1',true)`,
   `INSERT INTO "Product" SELECT id,co,id,id,unit,true,cost,sale,13 FROM (VALUES ('coffee','c1','PIECE',.6,2.26),('salad','c1','PIECE',0,5.65),('half','c1','PIECE',.7,2.26),('wrong','c1','PIECE',.7,2.26),('beans','c1','KG',26,0),('sugar','c1','KG',1,0),('lettuce','c1','KG',2,0),('box','c1','PIECE',10,0),('noprice','c1','PIECE',0,0),('other','c2','PIECE',.9,2.26)) v(id,co,unit,cost,sale)`,
   `INSERT INTO "PreparationRecipeLine" VALUES ('1','c1','coffee','beans',18,'GR',true),('2','c1','half','beans',18,'GR',true),('3','c1','half','noprice',1,'PCS',true),('4','c1','wrong','box',1,'PCS',true),('5','c2','other','beans',18,'GR',true)`,
   `INSERT INTO "Recipe" VALUES ('r','c1','salad',10,true)`,`INSERT INTO "RecipeItem" VALUES ('i','r','lettuce',2,'KG')`,
   `INSERT INTO "ManagementModifierGroup" VALUES ('g','c1','ΖΑΧΑΡΗ',true)`,`INSERT INTO "ManagementModifier" VALUES ('m0','c1','g',1,'ΣΚΕΤΟΣ',true),('m1','c1','g',2,'ΚΑΣΤΑΝΗ ΖΑΧΑΡΗ',true)`,
   `INSERT INTO "PreparationModifierConsumption" VALUES ('x','c1','m1','sugar',8,'GR')`,`INSERT INTO "PreparationProductModifierGroup" VALUES ('c1','coffee','g')`,
   `INSERT INTO "Sale" VALUES ('a','c1','s1','COMPLETED','NORMAL','POS',NULL,'2032-01-02'),('b','c1','s1','COMPLETED','NORMAL','POS',NULL,'2032-01-02'),('back','c1','s1','COMPLETED','NORMAL','POS_REVERSAL','a','2032-01-03')`,
   `INSERT INTO "SaleLine" VALUES ('a','coffee',2),('b','coffee',1),('back','coffee',-1)`,
   `INSERT INTO "PreparationStockConsumption" VALUES ('c1','a','coffee','beans',.036,'KG'),('c1','a','coffee','sugar',.016,'KG')`
  ])await tx.$executeRawUnsafe(sql);
  const db={$queryRaw:(...a)=>tx.$queryRaw(...a),$transaction:work=>work(tx)},cost=async id=>Number((await tx.$queryRawUnsafe(`SELECT "costPrice" AS c FROM "Product" WHERE "id"='${id}'`))[0].c);
  const read=await readRecipeCosts(db,{companyId:'c1'});
  assert.deepEqual(read.modifiers.map(m=>[m.name,m.cost]),[['ΣΚΕΤΟΣ',null],['ΚΑΣΤΑΝΗ ΖΑΧΑΡΗ',.008]]);
  assert.equal(read.items.find(i=>i.productId==='wrong').suspect,true);
  assert.deepEqual((await applyRecipeCosts(db,{companyId:'c1'})).changed.map(c=>[c.productId,c.before,c.after]).sort(),[['coffee',.6,.468],['salad',0,.4]]);
  assert.deepEqual([await cost('half'),await cost('wrong'),await cost('other')],[.7,.7,.9],'incomplete, suspicious and foreign cards stay');
  assert.equal((await applyRecipeCosts(db,{companyId:'c1'})).changed.length,0,'second run writes nothing');
  const audit=await tx.$queryRawUnsafe('SELECT "eventType","details" FROM "StoreOperatorAudit"');assert.equal(audit.length,1);assert.equal(audit[0].eventType,RECIPE_COST_UPDATED);assert.equal(audit[0].details.items.length,2);
  const sold=(await readSaleRecipeCosts(db,{companyId:'c1',from:new Date('2032-01-01'),to:new Date('2032-02-01')})).map(x=>[x.saleId,x.quantity,Math.round(x.unitCost*1e6)/1e6]).sort();
  assert.deepEqual(sold,[['a',2,.476],['back',-1,.476]],'sugar counts, the return gives back the same cost, sale without consumption keeps the card');
  await tx.$executeRawUnsafe(`UPDATE "Product" SET "costPrice"=30 WHERE "id"='beans'`);await applyRecipeCosts(db,{companyId:'c1'});assert.equal(await cost('coffee'),.54,'new invoice price moves the recipe');
  // Κάθε παλιό κόστος αλλάζει: ο αριθμός δεν χαλάει στη μεταφορά (0,932 και 0,884268 στην παραγωγή, 30/12/2026)
  for(const old of ['0.932','0.884268','0.7155','19.2','0.1']){await tx.$executeRawUnsafe(`UPDATE "Product" SET "costPrice"=${old} WHERE "id"='coffee'`);assert.equal((await applyRecipeCosts(db,{companyId:'c1'})).changed.length,1,old);assert.equal(await cost('coffee'),.54)}
  throw rollback;
 },{timeout:40000}),error=>{if(error!==rollback)throw error;return true})}finally{await prisma.$disconnect()}
});
