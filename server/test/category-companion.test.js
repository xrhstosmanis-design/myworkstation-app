import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {addSetCartProduct,removeSetCartProduct,setCartProductQuantity,autoCompanionInCart} from '../../client/src/components/store/pos-set-cart.js';
import {companionCatalog,readCategoryCompanion,saveCategoryCompanion} from '../src/lib/category-companion.js';
import {enableCardServiceFee} from '../scripts/enable-card-service-fee-20261226.js';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};
const fee={id:'fee',name:'ΠΑΡΟΧΗ',salePrice:.5,quantity:1,autoCompanion:true};
const card=(id,salePrice)=>({id,name:id,salePrice,isSet:true,setItems:[fee]});
const qty=(rows,id)=>Number(rows.find(r=>r.id===id)?.quantity||0);

test('one ΠΑΡΟΧΗ per card, also when the cashier rang it up first by hand',()=>{
 let rows=addSetCartProduct(addSetCartProduct([],card('c20',20)),card('v30',30));
 assert.equal(qty(rows,'fee'),2);
 rows=setCartProductQuantity(rows,'c20',2);assert.equal(qty(rows,'fee'),3);
 rows=removeSetCartProduct(rows,'c20');assert.equal(qty(rows,'fee'),1);
 rows=removeSetCartProduct(rows,'v30');assert.equal(rows.length,0);
 rows=addSetCartProduct([],{id:'fee',name:'ΠΑΡΟΧΗ',salePrice:.5});
 assert.equal(autoCompanionInCart(rows,{id:'fee'}),false);
 rows=addSetCartProduct(rows,card('c20',20));assert.equal(qty(rows,'fee'),1);
 assert.equal(autoCompanionInCart(rows,{id:'fee'}),true);
 rows=addSetCartProduct(rows,card('c20',20));assert.equal(qty(rows,'fee'),2);
 rows=addSetCartProduct(rows,card('v30',30));assert.equal(qty(rows,'fee'),3);
});

test('no rule table: the catalog is returned untouched',async()=>{
 const products=[{id:'a'}];
 assert.equal(await companionCatalog({$queryRaw:async()=>[{name:null}]},{companyId:'c',storeId:'s'},products),products);
});

test('connector: preview lists every product, writes only after confirmation, staff refused',async()=>{
 const calls=[],grant=(kind='OWNER')=>({kind,displayName:'Δ',identity:{userId:'u1',companyId:'c1',sessionId:'s1',sessionVersion:1,kind,authorization:'Bearer n'}});
 const native=async(g,r)=>{calls.push(r);
  if(r.path==='/api/owner-products/catalog')return {ok:true,data:[{id:'fee',name:'ΠΑΡΟΧΗ',salePrice:'0.50',stores:[{storeId:'st1',salePrice:'0.50',active:true}]}]};
  if(r.method==='GET')return {ok:true,data:{category:{id:'cat',name:'ΚΑΡΤΕΣ'},current:null,products:[{id:'a',name:'COSMOTE 20€',salePrice:20}]}};
  return {ok:true,data:{ok:true,category:{name:'ΚΑΡΤΕΣ'},products:1,cleaned:0}};};
 const ctx={native,confirmations:createConfirmations()},args={storeId:'st1',categoryId:'cat',relatedProductId:'fee'};
 const p=await callClaudeTool(grant(),'mws_prepare_category_companion',args,ctx);
 assert.equal(p.count,1);assert.equal(p.companion.salePrice,.5);assert.equal(calls.some(c=>c.method==='PUT'),false);
 const done=await callClaudeTool(grant(),'mws_confirm',{confirmationId:p.confirmationId},ctx);
 assert.equal(done.done,'CATEGORY_COMPANION');
 assert.deepEqual(calls.find(c=>c.method==='PUT').body,{storeId:'st1',categoryId:'cat',relatedProductId:'fee',quantity:1,confirmed:true});
 assert.equal((await callClaudeTool(grant('STAFF'),'mws_prepare_category_companion',args,ctx)).ok,false);
 await assert.rejects(callClaudeTool(grant(),'mws_prepare_category_companion',{...args,quantity:0},ctx),{code:'MWS_INVALID_ARGUMENTS'});
});

test('native: rule covers old and new cards of one store, replaces identical own links, tenant and role scoped',{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client');const admin=new PrismaClient(),schema='companion_'+randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()});
 const owner={id:'owner',companyId:'company',role:'OWNER',fullName:'Synthetic Owner'},scope={companyId:'company',storeId:'store'};
 const body=(extra={})=>({storeId:'store',categoryId:'cards',relatedProductId:'fee',confirmed:true,...extra});
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  for(const [name,columns] of Object.entries({
   Store:'"id" text primary key,"companyId" text,"active" bool default true',
   ProductCategory:'"id" text primary key,"companyId" text,"name" text,"active" bool default true',
   Product:'"id" text primary key,"companyId" text,"categoryId" text,"name" text,"sku" text,"salePrice" numeric,"active" bool default true,"isSet" bool default false,"isRecipe" bool default false,"freeSalePrice" bool default false,"negativeStockWarning" bool default false,"updatedAt" timestamp default NOW()',
   StoreProduct:'"storeId" text,"productId" text,"salePrice" numeric,"currentStock" numeric default 0,"active" bool default true,"categoryIdOverride" text,primary key("storeId","productId")',
   ProductSetItem:'"id" text primary key,"companyId" text,"productId" text,"relatedProductId" text,"quantity" numeric,"salePrice" numeric',
   StoreOperatorAudit:'"id" text primary key,"companyId" text,"storeId" text,"operatorId" text,"actorId" text,"eventType" text,"details" jsonb'
  }))await db.$executeRawUnsafe(`CREATE TABLE "${name}"(${columns})`);
  await db.$executeRaw`INSERT INTO "Store" VALUES ('store','company',true),('second','company',true),('foreign','other',true)`;
  await db.$executeRaw`INSERT INTO "ProductCategory" VALUES ('cards','company','ΚΑΡΤΕΣ',true),('misc','company','ΔΙΑΦΟΡΑ',true),('foreign-cards','other','ΚΑΡΤΕΣ',true)`;
  await db.$executeRaw`INSERT INTO "Product" ("id","companyId","categoryId","name","salePrice","isSet") VALUES ('a','company','cards','COSMOTE 20',20,false),('b','company','cards','WIND 15',15,true),('bag','company','cards','ΜΕ ΔΩΡΟ',5,true),('fee','company','misc','ΠΑΡΟΧΗ',.5,false),('gift','company','misc','ΔΩΡΟ',1,false),('foreign-fee','other',null,'ΞΕΝΟ',.5,false)`;
  await db.$executeRaw`INSERT INTO "StoreProduct" ("storeId","productId","salePrice","currentStock") VALUES ('store','a',20,3),('store','b',15,0),('store','bag',5,1),('store','fee',.5,-4),('store','gift',1,9),('second','a',20,1),('second','fee',.6,0),('foreign','foreign-fee',.5,0)`;
  await db.$executeRaw`INSERT INTO "ProductSetItem" VALUES ('l1','company','b','fee',1,NULL),('l2','company','bag','gift',1,1)`;
  const catalog=(ids,storeId='store')=>companionCatalog(db,{companyId:'company',storeId},ids.map(id=>({id,isSet:id==='bag',setItems:id==='bag'?[{id:'gift',quantity:1,salePrice:1}]:[]})));
  assert.equal((await catalog(['a']))[0].isSet,false);
  for(const user of [{...owner,role:'EMPLOYEE'},{...owner,tokenType:'STORE_OPERATOR'},{...owner,staffAccess:true}])await assert.rejects(saveCategoryCompanion(db,user,body()),/Ιδιοκτήτη/);
  await assert.rejects(saveCategoryCompanion(db,owner,{...body(),confirmed:false}));
  await assert.rejects(saveCategoryCompanion(db,{...owner,companyId:'other'},body()),/Δεν βρέθηκε/);
  await assert.rejects(saveCategoryCompanion(db,owner,body({relatedProductId:'foreign-fee'})),/ίδιου καταστήματος/);
  await assert.rejects(saveCategoryCompanion(db,owner,body({relatedProductId:'a'})),/ίδια κατηγορία/);
  const saved=await saveCategoryCompanion(db,owner,body());
  assert.deepEqual([saved.products,saved.cleaned],[3,1]);
  assert.equal((await db.$queryRaw`SELECT "isSet" FROM "Product" WHERE "id"='b'`)[0].isSet,false);
  await db.$executeRaw`INSERT INTO "Product" ("id","companyId","categoryId","name","salePrice") VALUES ('new','company','cards','ΝΕΑ ΚΑΡΤΑ',10)`;
  await db.$executeRaw`INSERT INTO "StoreProduct" ("storeId","productId","salePrice") VALUES ('store','new',10)`;
  const rows=await catalog(['a','b','new','fee','gift','bag']);
  assert.deepEqual(rows.map(r=>[r.isSet,...r.setItems.map(i=>[i.id,i.salePrice,i.quantity])]),[[true,['fee',.5,1]],[true,['fee',.5,1]],[true,['fee',.5,1]],[false],[false],[true,['gift',1,1],['fee',.5,1]]]);
  assert.equal((await catalog(['a'],'second'))[0].isSet,false);
  assert.equal((await companionCatalog(db,{companyId:'other',storeId:'store'},[{id:'a',isSet:false}]))[0].isSet,false);
  assert.equal(Number((await db.$queryRaw`SELECT sum("currentStock") AS n FROM "StoreProduct" WHERE "storeId"='store'`)[0].n),9);
  assert.equal((await readCategoryCompanion(db,owner,{storeId:'store',categoryId:'cards'})).current.relatedProductId,'fee');
  await saveCategoryCompanion(db,owner,body({relatedProductId:null}));
  assert.equal((await catalog(['a']))[0].isSet,false);
  assert.equal(Number((await db.$queryRaw`SELECT count(*) AS n FROM "StoreOperatorAudit"`)[0].n),2);
  const once=[{companyId:'company',storeId:'store',categoryId:'cards',relatedProductId:'fee'},{companyId:'company',storeId:'second',categoryId:'cards',relatedProductId:'fee'}];
  assert.deepEqual(await enableCardServiceFee(db,once),{stores:0,products:0},'an owner decision and an unexpected price both stay as they are');
  await db.$executeRaw`UPDATE "StoreProduct" SET "salePrice"=.5 WHERE "storeId"='second' AND "productId"='fee'`;
  assert.deepEqual(await enableCardServiceFee(db,once),{stores:1,products:1});
  assert.deepEqual(await enableCardServiceFee(db,once),{stores:0,products:0});
  assert.equal((await catalog(['a'],'second'))[0].setItems[0].salePrice,.5);
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
