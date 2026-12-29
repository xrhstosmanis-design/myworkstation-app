import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renameCardFromInvoiceLine} from '../src/lib/invoice-line-card-name.js';
import {invoiceDbFixture,isolatedInvoiceDb} from './helpers/invoice-common-draft-fixture.js';

const owner={user:{id:'o',role:'OWNER'}},staff={user:{id:'v',staffAccess:true}};
const target={companyId:'c',storeId:'s',productId:'p',name:'LONG CHIPS TRUFFLE 75G'};

test('invoice line description renames only the matched card of the store',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await invoiceDbFixture(),{db}=f;
 try{
  await db.$executeRawUnsafe('ALTER TABLE "Product" ADD COLUMN "name" text,ADD COLUMN "active" boolean DEFAULT true');
  await db.$executeRawUnsafe('ALTER TABLE "StoreProduct" ADD COLUMN "active" boolean DEFAULT true');
  await db.$executeRawUnsafe(`UPDATE "Product" SET "name"='CHIPS 75g',"salePrice"=1.5`);
  await db.$executeRawUnsafe(`INSERT INTO "Product"("id","companyId","name") VALUES('other','c','CHIPS 75g'),('foreign','x','CHIPS 75g')`);
  const run=(req,patch={},verify)=>db.$transaction(tx=>renameCardFromInvoiceLine(tx,req,{...target,...patch},verify));
  assert.deepEqual(await run(owner),{productId:'p',from:'CHIPS 75g',to:target.name});
  const cards=await db.$queryRawUnsafe('SELECT "id","name","salePrice"::text AS price FROM "Product" ORDER BY "id"');
  assert.deepEqual(cards.map(c=>[c.id,c.name]),[['foreign','CHIPS 75g'],['other','CHIPS 75g'],['p',target.name]]);assert.equal(Number(cards[2].price),1.5);
  assert.equal(await run(owner),null,'same name writes nothing');
  const seen=[];assert.equal((await run(staff,{name:'NEW NAME'},async(_tx,user,store,cap)=>seen.push([user.id,store,cap]))).to,'NEW NAME');assert.deepEqual(seen,[['v','s','products.edit']]);
  await assert.rejects(run(staff,{name:'DENIED'},async()=>{throw Object.assign(new Error('no grant'),{status:403})}),{status:403});
  await assert.rejects(run({user:{tokenType:'STORE_OPERATOR',role:'OWNER'}},{name:'DENIED'}),{status:403});
  await assert.rejects(run(owner,{productId:'other'}),{status:404});await assert.rejects(run(owner,{productId:'foreign'}),{status:404});
  await assert.rejects(run(owner,{productId:null}),{status:400});
  assert.equal((await db.$queryRawUnsafe(`SELECT "name" FROM "Product" WHERE "id"='p'`))[0].name,'NEW NAME');
 }finally{await f.close()}
});

test('only the single-line correction can rename a card and the change is audited',()=>{
 const route=readFileSync(new URL('../src/routes/purchase-orders.js',import.meta.url),'utf8');
 assert.equal((route.match(/renameProduct:z\.boolean/g)||[]).length,1);
 assert.equal(route.slice(route.indexOf('const assistantTransferSchema='),route.indexOf('export async function readStaffInvoiceProductReference')).includes('renameProduct'),false);
 assert.match(route,/\.\.\.\(productRenamed\?\{productRenamed\}:\{\}\),storeMappingConfirmed/);
});
