import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {applyCategoryLayout,deleteHiddenCategories,hideEmptyCategories,normalizeCategoryGroups} from '../src/services/category-layout.js';
import {parseCategoryLayout} from '../src/integrations/claude-workstation/category-layout-tools.js';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('text: one line per subcategory, empty ids create only the subcategory, bad lines refused',()=>{
 assert.deepEqual(parseCategoryLayout('ΓΛΥΚΑ > ΚΕΙΚ: a, b\n\nΠΑΓΩΤΑ > ΠΑΓΟΣ:'),[{category:'ΓΛΥΚΑ',subcategory:'ΚΕΙΚ',productIds:['a','b']},{category:'ΠΑΓΩΤΑ',subcategory:'ΠΑΓΟΣ',productIds:[]}]);
 for(const bad of ['','ΓΛΥΚΑ: a','ΓΛΥΚΑ > ΚΕΙΚ: a b;','> Χ: a'])assert.throws(()=>parseCategoryLayout(bad),{code:'MWS_INVALID_ARGUMENTS'});
});

test('groups: same name in other case joins, a product in two subcategories is refused',()=>{
 assert.equal(normalizeCategoryGroups([{category:'Γλυκά',subcategory:'Κέικ',productIds:['a']},{category:'ΓΛΥΚΑ',subcategory:'ΚΕΙΚ',productIds:['b']}]).length,1);
 assert.throws(()=>normalizeCategoryGroups([{category:'Α',subcategory:'Β',productIds:['a']},{category:'Α',subcategory:'Γ',productIds:['a']}]),{status:400});
});

test('connector: Super Admin only, preview first, one write after confirmation',async()=>{
 const calls=[],grant=kind=>({kind,displayName:'Δ',identity:{userId:'u1',companyId:'c1',sessionId:'s1',sessionVersion:1,kind,authorization:'Bearer n'}});
 const native=async(g,r)=>{calls.push(r);return {ok:true,data:{ok:true,preview:r.body?.preview,newCategories:['ΓΛΥΚΑ'],newSubcategories:['ΓΛΥΚΑ › ΚΕΙΚ'],reactivated:[],moved:1,unchanged:0,missing:[],alsoInOtherStores:0,companionCategories:[],moves:[]}}};
 const ctx={native,platform:{scoped:async()=>'Bearer scoped'},confirmations:createConfirmations()},args={storeId:'st1',content:'ΓΛΥΚΑ > ΚΕΙΚ: a'};
 assert.equal((await callClaudeTool(grant('OWNER'),'mws_prepare_category_layout',args,ctx)).ok,false);
 const writes=()=>calls.filter(c=>c.path==='/api/owner-products/category-layout'&&c.body.preview===false);
 const p=await callClaudeTool(grant('SUPER_ADMIN'),'mws_prepare_category_layout',args,ctx);
 assert.equal(p.moved,1);assert.equal(writes().length,0);
 const done=await callClaudeTool(grant('SUPER_ADMIN'),'mws_confirm',{confirmationId:p.confirmationId},ctx);
 assert.equal(done.done,'CATEGORY_LAYOUT');
 await callClaudeTool(grant('SUPER_ADMIN'),'mws_confirm',{confirmationId:p.confirmationId},ctx);
 assert.equal(writes().length,1);assert.equal(writes()[0].authorization,'Bearer scoped');
});

test('connector: hiding empty categories previews first and sends the previewed ids once',async()=>{
 const calls=[],grant=kind=>({kind,displayName:'Δ',identity:{userId:'u1',companyId:'c1',sessionId:'s1',sessionVersion:1,kind,authorization:'Bearer n'}});
 const native=async(g,r)=>{calls.push(r);return {ok:true,data:{ok:true,categories:['ΠΟΤΑ'],subcategories:['ΑΛΜΥΡΑ › ΠΑΛΙΑ'],remainingCategories:2,ids:['k1','k2']}}};
 const ctx={native,platform:{scoped:async()=>'Bearer scoped'},confirmations:createConfirmations()};
 assert.equal((await callClaudeTool(grant('OWNER'),'mws_prepare_hide_empty_categories',{storeId:'st1'},ctx)).ok,false);
 const p=await callClaudeTool(grant('SUPER_ADMIN'),'mws_prepare_hide_empty_categories',{storeId:'st1'},ctx);
 assert.deepEqual(p.categories,['ΠΟΤΑ']);const writes=()=>calls.filter(c=>c.path==='/api/owner-products/category-hide-empty'&&c.body.preview===false);
 assert.equal(writes().length,0);
 for(let i=0;i<2;i++)await callClaudeTool(grant('SUPER_ADMIN'),'mws_confirm',{confirmationId:p.confirmationId},ctx);
 assert.equal(writes().length,1);assert.deepEqual(writes()[0].body.ids,['k1','k2']);
});

test('connector: deleting hidden categories is Super Admin only, previewed, sent once',async()=>{
 const calls=[],grant=kind=>({kind,displayName:'Δ',identity:{userId:'u1',companyId:'c1',sessionId:'s1',sessionVersion:1,kind,authorization:'Bearer n'}});
 const native=async(g,r)=>{calls.push(r);return {ok:true,data:{ok:true,categories:['ΠΟΤΑ'],subcategories:[],keptCategories:['ΝΕΡΑ'],keptSubcategories:[],ids:['k1']}}};
 const ctx={native,platform:{scoped:async()=>'Bearer scoped'},confirmations:createConfirmations()},name='mws_prepare_delete_hidden_categories';
 assert.equal((await callClaudeTool(grant('OWNER'),name,{storeId:'st1'},ctx)).ok,false);assert.equal(calls.length,0);
 const p=await callClaudeTool(grant('SUPER_ADMIN'),name,{storeId:'st1'},ctx);assert.equal(p.categoryCount,1);assert.deepEqual(p.keptCategories,['ΝΕΡΑ']);
 const writes=()=>calls.filter(c=>c.path==='/api/owner-products/category-delete-hidden'&&c.body.preview===false);assert.equal(writes().length,0);
 for(let i=0;i<2;i++)await callClaudeTool(grant('SUPER_ADMIN'),'mws_confirm',{confirmationId:p.confirmationId},ctx);
 assert.equal(writes().length,1);assert.deepEqual(writes()[0].body.ids,['k1']);
});

test('KAT startup seed keeps the category somebody chose for an existing card',async()=>{
 const source=await readFile(new URL('../src/kat-preparation-bootstrap.js',import.meta.url),'utf8');
 assert.doesNotMatch(source,/UPDATE "Product" SET "categoryId"=\$\{main\.id\}/);
 assert.equal(source.match(/"categoryId"=COALESCE\("categoryId",\$\{main\.id\}\)/g).length,2);
 assert.doesNotMatch(source,/UPDATE "Product(Sub)?[Cc]ategory" SET "active"=true/);
});

test('PostgreSQL: creates, moves, clears the store override, all or nothing, other company untouched',{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client'),{ensureKioskReportAuditSchema}=await import('../src/kiosk-report-audit.js');await ensureKioskReportAuditSchema();
 const admin=new PrismaClient(),schema='catlayout_'+randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
 const db=new PrismaClient({datasourceUrl:url.toString()});
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  const stamps='"createdAt" timestamp default now(),"updatedAt" timestamp default now()';
  for(const [name,columns] of Object.entries({
   Store:'"id" text primary key,"companyId" text',
   ProductCategory:`"id" text primary key,"companyId" text,"name" text,"active" bool default true,${stamps}`,
   ProductSubcategory:`"id" text primary key,"companyId" text,"categoryId" text,"name" text,"active" bool default true,${stamps}`,
   Product:`"id" text primary key,"companyId" text,"categoryId" text,"subcategoryId" text,"salePrice" numeric,"active" bool default true,${stamps}`,
   StoreProduct:`"storeId" text,"productId" text,"salePrice" numeric,"currentStock" numeric,"active" bool default true,"categoryIdOverride" text,"subcategoryIdOverride" text,${stamps}`,
   StoreCategoryCompanion:'"companyId" text,"storeId" text,"categoryId" text'
  }))await db.$executeRawUnsafe(`CREATE TABLE "${name}"(${columns})`);
  await db.$executeRawUnsafe(`CREATE TABLE "KioskAuditEvent" (LIKE public."KioskAuditEvent" INCLUDING DEFAULTS)`);
  await db.$executeRaw`INSERT INTO "Store" VALUES ('st','co'),('st2','co'),('stx','other')`;
  await db.$executeRaw`INSERT INTO "ProductCategory" ("id","companyId","name","active") VALUES ('old','co','ΦΑΓΩΣΙΜΑ',true),('cards','co','ΚΑΡΤΕΣ',true),('ice','co','Παγωτά',false),('x','other','ΓΛΥΚΑ',true)`;
  await db.$executeRaw`INSERT INTO "Product" ("id","companyId","categoryId","salePrice") VALUES ('a','co','old',1.5),('b','co','old',1.5),('c','other','x',1.5),('card','co','cards',10)`;
  await db.$executeRaw`INSERT INTO "StoreProduct" ("storeId","productId","salePrice","currentStock","categoryIdOverride") VALUES ('st','a',2.5,7,NULL),('st','b',2.5,7,'old'),('st2','a',3,1,NULL),('stx','c',3,1,NULL),('st','card',10,0,NULL)`;
  await db.$executeRaw`INSERT INTO "StoreCategoryCompanion" VALUES ('co','st','cards')`;
  const base={companyId:'co',storeId:'st',groups:[{category:'ΓΛΥΚΑ',subcategory:'ΚΕΙΚ',productIds:['a','b','c']},{category:'ΓΛΥΚΑ',subcategory:'ΖΕΛΕ'},{category:'ΠΑΓΩΤΑ',subcategory:'ΠΑΓΟΣ'}]};
  const seen=await applyCategoryLayout(db,base);
  assert.equal(seen.moved,2);assert.deepEqual(seen.missing,['c']);assert.equal(seen.alsoInOtherStores,1);
  assert.deepEqual(seen.newCategories,['ΓΛΥΚΑ']);assert.deepEqual(seen.reactivated,['Παγωτά']);assert.equal(seen.newSubcategories.length,3);
  assert.equal(Number((await db.$queryRaw`SELECT COUNT(*)::int AS n FROM "ProductSubcategory"`)[0].n),0);
  assert.equal((await applyCategoryLayout(db,{...base,preview:false,actorName:'T'})).moved,2);
  const rows=await db.$queryRaw`SELECT c."name" AS cat,s."name" AS sub,p."salePrice"::float AS price,sp."salePrice"::float AS store,sp."currentStock"::float AS stock,sp."categoryIdOverride" AS o
   FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"='st' JOIN "ProductCategory" c ON c."id"=p."categoryId" JOIN "ProductSubcategory" s ON s."id"=p."subcategoryId" WHERE p."id" IN ('a','b')`;
  assert.deepEqual(rows,[1,2].map(()=>({cat:'ΓΛΥΚΑ',sub:'ΚΕΙΚ',price:1.5,store:2.5,stock:7,o:null})));
  assert.equal((await db.$queryRaw`SELECT "categoryId" AS c FROM "Product" WHERE "id"='c'`)[0].c,'x');
  const again=await applyCategoryLayout(db,{...base,preview:false});assert.equal(again.moved,0);assert.equal(again.newSubcategories.length,0);
  assert.equal(Number((await db.$queryRaw`SELECT COUNT(*)::int AS n FROM "KioskAuditEvent" WHERE "eventType"='PRODUCT_CATEGORY_LAYOUT'`)[0].n),2);
  const rule={...base,groups:[{category:'ΝΕΑ',subcategory:'ΚΑΡΤΕΣ ΚΙΝΗΤΗΣ',productIds:['card']}]};
  assert.deepEqual((await applyCategoryLayout(db,rule)).companionCategories,['ΚΑΡΤΕΣ']);
  await assert.rejects(applyCategoryLayout(db,{...rule,preview:false}),{status:409});
  assert.equal((await db.$queryRaw`SELECT 1 AS n FROM "ProductCategory" WHERE "name"='ΝΕΑ'`).length,0);
  await assert.rejects(applyCategoryLayout(db,{...base,companyId:'other'}),{status:404});
  await db.$executeRaw`INSERT INTO "Product" ("id","companyId","categoryId") VALUES ('abcdef1-one','co','cards'),('abcdef12-two','co','cards'),('bbbbbbb-three','co','old'),('ccccccc-four','co','old')`;
  await db.$executeRaw`INSERT INTO "StoreProduct" ("storeId","productId") VALUES ('st','abcdef1-one'),('st','abcdef12-two'),('st','bbbbbbb-three'),('st2','ccccccc-four')`;
  const brief=(...productIds)=>({companyId:'co',storeId:'st',groups:[{category:'ΓΛΥΚΑ',subcategory:'ΚΕΙΚ',productIds}]});
  const three=await applyCategoryLayout(db,brief('bbbbbbb','ccccccc'));assert.equal(three.moved,1);assert.deepEqual(three.missing,['ccccccc']);
  assert.equal((await applyCategoryLayout(db,{...brief('bbbbbbb'),preview:false})).moved,1);
  assert.equal((await db.$queryRaw`SELECT c."name" AS n FROM "Product" p JOIN "ProductCategory" c ON c."id"=p."categoryId" WHERE p."id"='bbbbbbb-three'`)[0].n,'ΓΛΥΚΑ');
  await assert.rejects(applyCategoryLayout(db,brief('abcdef1')),{status:400});
  await assert.rejects(applyCategoryLayout(db,{...base,groups:[{category:'Α',subcategory:'Β',productIds:['bbbbbbb']},{category:'Α',subcategory:'Γ',productIds:['bbbbbbb-three']}]}),{status:400});
  await db.$executeRaw`DELETE FROM "StoreProduct" WHERE "productId" LIKE '%-%'`;
  await db.$executeRaw`INSERT INTO "ProductCategory" ("id","companyId","name") VALUES ('sys','co','ΧΩΡΙΣ ΚΑΤΗΓΟΡΙΑ'),('gone','co','ΠΟΤΑ')`;
  await db.$executeRaw`INSERT INTO "ProductSubcategory" ("id","companyId","categoryId","name") VALUES ('dup','co',(SELECT "id" FROM "ProductCategory" WHERE "companyId"='co' AND "name"='ΓΛΥΚΑ'),'ΚΕΙΚ ΚΑΙ ΑΛΛΑ')`;
  const empty=await hideEmptyCategories(db,{companyId:'co',storeId:'st'});
  assert.deepEqual(empty.categories,['Παγωτά','ΠΟΤΑ','ΦΑΓΩΣΙΜΑ'].sort((a,b)=>empty.categories.indexOf(a)-empty.categories.indexOf(b)));assert.equal(empty.categories.length,3);
  assert.deepEqual([...empty.subcategories].sort(),['ΓΛΥΚΑ › ΖΕΛΕ','ΓΛΥΚΑ › ΚΕΙΚ ΚΑΙ ΑΛΛΑ']);
  await db.$executeRaw`UPDATE "Product" SET "categoryId"='gone' WHERE "id"='b'`;
  const hid=await hideEmptyCategories(db,{companyId:'co',storeId:'st',ids:empty.ids,preview:false,actorName:'T'});
  assert.equal(hid.categories.includes('ΠΟΤΑ'),false);assert.equal(hid.categories.length,2);assert.equal(hid.subcategories.length,2);
  assert.deepEqual((await db.$queryRaw`SELECT "id" FROM "ProductCategory" WHERE "active" ORDER BY "id"`).map(r=>r.id).filter(id=>['cards','gone','ice','old','sys','x'].includes(id)),['cards','gone','sys','x']);
  assert.equal((await hideEmptyCategories(db,{companyId:'co',storeId:'st'})).ids.length,0);
  await assert.rejects(hideEmptyCategories(db,{companyId:'co',storeId:'st',preview:false}),{status:400});
  // Οριστική διαγραφή: μόνο κρυμμένες χωρίς κανένα είδος, ούτε ανενεργό. Ό,τι γέμισε μετά την προεπισκόπηση μένει.
  await db.$executeRaw`INSERT INTO "ProductCategory" ("id","companyId","name","active") VALUES ('h1','co','ΚΕΝΗ',false),('h2','co','ΜΕ ΑΝΕΝΕΡΓΟ',false),('h3','co','ΜΕ ΥΠΟ ΣΕ ΧΡΗΣΗ',false),('h4','co','ΓΕΜΙΣΕ',false),('v1','co','ΟΡΑΤΗ ΑΔΕΙΑ',true),('hx','other','ΞΕΝΗ',false),('h5','co','ΑΠΟΓΡΑΦΗ',false)`;
  await db.$executeRaw`INSERT INTO "ProductSubcategory" ("id","companyId","categoryId","name","active") VALUES ('h1s','co','h1','ΥΠΟ',true),('h3s','co','h3','ΥΠΟ',false),('h3e','co','h3','ΑΔΕΙΑ',false),('v1s','co','v1','ΟΡΑΤΗ',true)`;
  await db.$executeRaw`INSERT INTO "Product" ("id","companyId","categoryId","subcategoryId","active") VALUES ('dead','co','h2',NULL,false),('dead2','co',NULL,'h3s',false)`;
  await db.$executeRawUnsafe(`CREATE TABLE "Stocktake"("companyId" text,"scopeType" text,"scopeJson" jsonb)`);
  await db.$executeRaw`INSERT INTO "Stocktake" VALUES ('co','PARTIAL_CATEGORIES','{"categoryIds":["h5"]}'::jsonb)`;
  const del=await deleteHiddenCategories(db,{companyId:'co',storeId:'st'}),has=id=>del.ids.includes(id);
  for(const id of ['h1','h1s','h3e','h4'])assert.equal(has(id),true,id);
  for(const id of ['h2','h3','h3s','h5','v1','v1s','hx','x','sys','cards'])assert.equal(has(id),false,id);
  assert.ok(del.keptCategories.includes('ΜΕ ΑΝΕΝΕΡΓΟ')&&del.keptSubcategories.includes('ΜΕ ΥΠΟ ΣΕ ΧΡΗΣΗ › ΥΠΟ'));
  const exists=async id=>(await db.$queryRaw`SELECT "id" FROM "ProductCategory" WHERE "id"=${id} UNION ALL SELECT "id" FROM "ProductSubcategory" WHERE "id"=${id}`).length>0;
  assert.equal(await exists('h1'),true);
  await db.$executeRaw`INSERT INTO "Product" ("id","companyId","categoryId") VALUES ('late','co','h4')`;
  await deleteHiddenCategories(db,{companyId:'co',storeId:'st',ids:del.ids,preview:false,actorName:'T'});
  for(const id of ['h1','h1s','h3e'])assert.equal(await exists(id),false,id);
  for(const id of ['h2','h3','h3s','h4','h5','v1','v1s','hx','x','sys','cards'])assert.equal(await exists(id),true,id);
  assert.equal((await deleteHiddenCategories(db,{companyId:'co',storeId:'st'})).ids.length,0);
  assert.equal((await db.$queryRaw`SELECT 1 FROM "KioskAuditEvent" WHERE "sourceType"='CATEGORY_DELETE_HIDDEN'`).length,1);
  await assert.rejects(deleteHiddenCategories(db,{companyId:'co',storeId:'st',preview:false}),{status:400});
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(()=>{});await admin.$disconnect()}
});
