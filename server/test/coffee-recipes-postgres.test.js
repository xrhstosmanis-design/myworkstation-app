import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import express from 'express';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';
import {isMilkCard,recipeStockTarget} from '../src/lib/preparation-stock-card.js';

const grant=(kind='OWNER')=>({kind,displayName:'Δ',identity:{userId:'u1',companyId:'c1',sessionId:'s1',sessionVersion:1,kind,authorization:'Bearer n'}});

test('bad arguments and staff never reach the store',async()=>{
 const ctx={native:async()=>assert.fail('no native call'),confirmations:createConfirmations()};
 assert.equal((await callClaudeTool(grant('STAFF'),'mws_prepare_coffee_recipes',{storeId:'s1',recipes:[]},{...ctx,moduleGate:undefined}).catch(()=>({ok:false}))).ok,false);
 for(const args of [{storeId:'s1'},{storeId:'s1',contents:[{materialProductId:null,stockProductId:'a',quantity:-1,unit:'GR'}]},{storeId:'s1',recipes:[{productId:'d',lines:[]}]},{storeId:'s1',recipes:[{productId:'d',lines:[{ingredientProductId:'a',quantity:1,unit:'KG'}]}]}])
  await assert.rejects(callClaudeTool(grant(),'mws_prepare_coffee_recipes',args,ctx),{code:'MWS_INVALID_ARGUMENTS'});
});

// Real route, tool and SQL on isolated loopback TEMP data only.
test('store recipes: preview writes nothing, one approval links purchase cards and doses, other stores stay out',{skip:!process.env.DATABASE_URL,timeout:45000},async()=>{
 const url=new URL(process.env.DATABASE_URL);assert.ok(['localhost','127.0.0.1'].includes(url.hostname));assert.match(url.pathname,/\/[^/]+_test$/);
 const {PrismaClient}=await import('@prisma/client'),{createPreparationStoreSetupRouter}=await import('../src/routes/preparation-store-setup.js');
 const prisma=new PrismaClient(),rollback=new Error('rollback');
 try{await assert.rejects(prisma.$transaction(async tx=>{
  for(const sql of [
   'CREATE TEMP TABLE "Store" ("id" TEXT,"companyId" TEXT,"active" BOOLEAN)',
   'CREATE TEMP TABLE "Product" ("id" TEXT,"companyId" TEXT,"name" TEXT,"sku" TEXT,"unit" TEXT,"active" BOOLEAN)',
   'CREATE TEMP TABLE "StoreProduct" ("id" TEXT,"storeId" TEXT,"productId" TEXT,"active" BOOLEAN,"currentStock" NUMERIC)',
   'CREATE TEMP TABLE "PreparationProductSettings" ("companyId" TEXT,"productId" TEXT,"preparationEnabled" BOOLEAN,"recipeProfileVersion" INTEGER,"updatedAt" TIMESTAMPTZ)',
   'CREATE TEMP TABLE "PreparationRecipeLine" ("id" TEXT,"companyId" TEXT,"productId" TEXT,"ingredientProductId" TEXT,"quantity" NUMERIC(14,4),"unit" TEXT,"automatic" BOOLEAN)',
   'CREATE TEMP TABLE "ManagementModifierGroup" ("id" TEXT,"companyId" TEXT,"description" TEXT,"active" BOOLEAN)','CREATE TEMP TABLE "ManagementModifier" ("id" TEXT,"companyId" TEXT,"groupId" TEXT,"description" TEXT,"active" BOOLEAN)',
   'CREATE TEMP TABLE "PreparationModifierConsumption" ("id" TEXT,"companyId" TEXT,"modifierId" TEXT,"ingredientProductId" TEXT,"quantity" NUMERIC(14,4),"unit" TEXT,"multiplierMode" TEXT)',
   `INSERT INTO "ManagementModifierGroup" VALUES ('g1','c1','ΖΑΧΑΡΗ',true),('g2','c2','ΖΑΧΑΡΗ',true)`,`INSERT INTO "ManagementModifier" VALUES ('brown','c1','g1','ΚΑΣΤΑΝΗ ΖΑΧΑΡΗ',true),('foreign','c2','g2','ΚΑΣΤΑΝΗ ΖΑΧΑΡΗ',true)`,
   'CREATE TEMP TABLE "StoreOperatorAudit" ("id" TEXT,"companyId" TEXT,"storeId" TEXT,"operatorId" TEXT,"actorId" TEXT,"eventType" TEXT,"details" JSONB)',
   `INSERT INTO "Store" VALUES ('s1','c1',true),('s2','c1',true),('sx','c2',true)`,
   `INSERT INTO "Product" VALUES ('drink','c1','CAPPUCCINO','D1','PIECE',true),('shared','c1','ΚΟΙΝΟ','D2','PIECE',true),
     ('beans','c1','ΚΑΦΕΣ','MWS-PREP-COFFEE-BEANS','GR',true),('milk','c1','ΓΑΛΑ ΦΡΕΣΚΟ','MWS-PREP-MILK','ML',true),
     ('bag','c1','ESPRESSO 1KG','K1','KG',true),('bag2','c1','ESPRESSO ΑΛΛΟ','K5','KG',true),('hot','c1','LATTIZ','K2','LITER',true),('cold','c1','BARISTA 1,5L','K3','PIECE',true),
     ('lid','c1','ΚΑΠΑΚΙ 100','K4','PIECE',true),('away','c1','ΑΛΛΟΥ','K6','PIECE',true)`,
   `INSERT INTO "StoreProduct" SELECT 'sp-'||id,'s1',id,true,10 FROM "Product" WHERE id NOT IN ('beans','milk','away')`,
   `INSERT INTO "StoreProduct" VALUES ('sp2','s2','shared',true,0),('sp3','s2','away',true,0)`,
   `INSERT INTO "PreparationProductSettings" VALUES ('c1','drink',true,7,NOW()),('c1','shared',true,7,NOW())`,
   `INSERT INTO "PreparationRecipeLine" VALUES ('old','c1','drink','beans',18,'GR',true)`
  ])await tx.$executeRawUnsafe(sql);
  let point=0;
  const db={$queryRaw:(...a)=>tx.$queryRaw(...a),$transaction:async work=>{const name='p'+(++point);await tx.$executeRawUnsafe('SAVEPOINT '+name);try{return await work(tx)}catch(error){await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT '+name);throw error}}};
  const app=express();let user={id:'u1',companyId:'c1',role:'OWNER'};
  app.use(express.json(),(req,res,next)=>{req.user=user;next()});
  app.use('/api/management/preparation',createPreparationStoreSetupRouter({db}));
  app.use((error,req,res,next)=>res.status(500).json({error:String(error.message)}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');const origin=`http://127.0.0.1:${server.address().port}`;
  try{
   const native=async(g,r)=>{const res=await fetch(origin+r.path,{method:r.method,headers:{'Content-Type':'application/json'},body:r.body?JSON.stringify(r.body):undefined}),data=await res.json();return res.ok?{ok:true,status:res.status,data}:{ok:false,status:res.status,message:data.error}};
   const ctx={native,confirmations:createConfirmations()},run=args=>callClaudeTool(grant(),'mws_prepare_coffee_recipes',{storeId:'s1',...args},ctx);
   const contents=[{materialProductId:'beans',stockProductId:'bag',quantity:1000,unit:'GR'},{materialProductId:'milk',stockProductId:'hot',quantity:1000,unit:'ML'},
    {materialProductId:'milk',stockProductId:'cold',quantity:1500,unit:'ML'},{materialProductId:null,stockProductId:'lid',quantity:100,unit:'PCS'}];
   const recipe=lines=>[{productId:'drink',lines:lines.map(([ingredientProductId,quantity,unit])=>({ingredientProductId,quantity,unit}))}];
   const good=recipe([['beans',18,'GR'],['cold',100,'ML'],['lid',1,'PCS']]);

   const p=await run({contents,recipes:good});
   assert.equal(p.ok,true,p.reason);assert.equal(p.recipes[0].before,'ΚΑΦΕΣ 18 GR');assert.match(p.recipes[0].after,/BARISTA 1,5L 100 ML/);assert.equal(p.contents.length,4);
   assert.equal(Number((await tx.$queryRawUnsafe('SELECT COUNT(*) AS n FROM "PreparationRecipeLine"'))[0].n),1,'preview writes nothing');
   const done=await callClaudeTool(grant(),'mws_confirm',{confirmationId:p.confirmationId},ctx);
   assert.deepEqual([done.ok,done.recipes,done.contents],[true,1,4]);
   const now=await callClaudeTool(grant(),'mws_coffee_recipes',{storeId:'s1'},ctx);
   assert.equal(now.drinks.find(d=>d.id==='drink').lines.length,3);
   assert.equal(Number((await tx.$queryRawUnsafe(`SELECT "recipeProfileVersion" AS v FROM "PreparationProductSettings" WHERE "productId"='drink'`))[0].v)>7,true);
   assert.equal(Number((await tx.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM "StoreOperatorAudit" WHERE "eventType"='PREPARATION_SETUP_UPDATED'`))[0].n),1);
   assert.equal((await callClaudeTool(grant(),'mws_coffee_recipes',{storeId:'s2'},ctx)).contents.length,0);

   const at=async(ingredientProductId,quantity,unit,storeId='s1')=>{const x=await recipeStockTarget(tx,{companyId:'c1',storeId,ingredientProductId,quantity,unit});return [x.productId,x.quantity]};
   assert.deepEqual(await at('beans',18,'GR'),['bag',.018]);assert.deepEqual(await at('beans',18,'GR','s2'),['beans',18]);
   assert.deepEqual(await at('cold',150,'ML'),['cold',.1]);assert.deepEqual(await at('hot',50,'ML'),['hot',.05]);
   assert.deepEqual(await at('lid',1,'PCS'),['lid',.01]);assert.deepEqual(await at('milk',100,'ML'),['milk',100],'two cards: never guess');
   assert.equal(await isMilkCard(tx,{companyId:'c1',ingredientProductId:'cold'}),true);assert.equal(await isMilkCard(tx,{companyId:'c1',ingredientProductId:'bag'}),false);

   for(const [args,why] of [
    [{contents:[{materialProductId:'beans',stockProductId:'bag2',quantity:1000,unit:'GR'}]},/πάνω από μία κάρτα/],
    [{contents:[{materialProductId:'beans',stockProductId:'bag',quantity:500,unit:'GR'}]},/1000 GR/],
    [{contents:[{materialProductId:'beans',stockProductId:'away',quantity:1000,unit:'GR'}]},/δεν είναι ενεργή/],
    [{contents:[{materialProductId:'lid',stockProductId:'bag',quantity:1000,unit:'GR'}]},/γενικό υλικό/],
    [{recipes:recipe([['bag',18,'ML']])},/δεν μετατρέπεται/],[{recipes:recipe([['lid',5,'GR']])},/δεν μετατρέπεται/],
    [{recipes:recipe([['bag',1,'GR'],['bag',2,'GR']])},/δύο φορές/],[{recipes:recipe([['away',1,'PCS']])},/δεν είναι ενεργό/],
    [{recipes:[{productId:'shared',lines:[{ingredientProductId:'beans',quantity:9,unit:'GR'}]}]},/άλλο κατάστημα/],
    [{recipes:[{productId:'bag',lines:[{ingredientProductId:'beans',quantity:9,unit:'GR'}]}]},/δεν είναι ενεργό ρόφημα/]]){
    const r=await run(args);assert.equal(r.ok,false);assert.match(r.reason,why);
   }
   // Two previews of the same state: the second approval sees changed recipes and writes nothing.
   const a=await run({recipes:recipe([['beans',9,'GR']])}),b=await run({recipes:recipe([['beans',36,'GR']])});
   assert.equal((await callClaudeTool(grant(),'mws_confirm',{confirmationId:a.confirmationId},ctx)).ok,true);
   const late=await callClaudeTool(grant(),'mws_confirm',{confirmationId:b.confirmationId},ctx);assert.equal(late.ok,false);assert.match(late.reason,/άλλαξαν/);
   const off=await run({contents:[{materialProductId:null,stockProductId:'lid',quantity:0,unit:'PCS'}]});await callClaudeTool(grant(),'mws_confirm',{confirmationId:off.confirmationId},ctx);
   assert.deepEqual(await at('lid',1,'PCS'),['lid',1]);
   const sugar=quantity=>run({modifiers:[{modifierId:'brown',ingredientProductId:'bag',quantity,unit:'GR'}]}),spent=async()=>Number((await tx.$queryRawUnsafe('SELECT COALESCE(SUM("quantity"),0) AS q FROM "PreparationModifierConsumption"'))[0].q);
   const m=await sugar(8);assert.equal(m.ok,true,m.reason);assert.deepEqual(m.modifiers,[{name:'ΖΑΧΑΡΗ · ΚΑΣΤΑΝΗ ΖΑΧΑΡΗ',before:'δεν ξόδευε τίποτα',after:'ESPRESSO 1KG 8 GR'}]);assert.equal(await spent(),0,'preview writes nothing');
   assert.equal((await callClaudeTool(grant(),'mws_confirm',{confirmationId:m.confirmationId},ctx)).modifiers,1);assert.equal(await spent(),8);
   await callClaudeTool(grant(),'mws_confirm',{confirmationId:(await sugar(4)).confirmationId},ctx);assert.equal(await spent(),4,'replaces, never adds');
   assert.match((await run({modifiers:[{modifierId:'foreign',ingredientProductId:'bag',quantity:8,unit:'GR'}]})).reason,/Δεν βρέθηκε η επιλογή/);
   assert.match((await run({modifiers:[{modifierId:'brown',ingredientProductId:'bag',quantity:8,unit:'ML'}]})).reason,/δεν μετατρέπεται/);
   user={id:'e1',companyId:'c1',role:'EMPLOYEE'};assert.equal((await native(null,{method:'GET',path:'/api/management/preparation/stores/s1/setup'})).status,403);
   user={id:'o2',companyId:'c2',role:'OWNER'};assert.equal((await native(null,{method:'GET',path:'/api/management/preparation/stores/s1/setup'})).status,404);
  }finally{server.closeAllConnections?.();server.close()}
  throw rollback;
 },{timeout:40000}),error=>{if(error!==rollback)throw error;return true})}finally{await prisma.$disconnect()}
});
