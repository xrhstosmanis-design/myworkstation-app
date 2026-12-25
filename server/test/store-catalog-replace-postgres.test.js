import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {buildCatalogReplacePlan,commitCatalogReplace,publicPlan,catalogReplaceAuditDDL,transferVatDepartment} from '../src/services/store-catalog-replace.js';

const native=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

const DDL=`
CREATE TABLE "Company"("id" text PRIMARY KEY,"name" text NOT NULL);
CREATE TABLE "Store"("id" text PRIMARY KEY,"companyId" text NOT NULL REFERENCES "Company"("id"),"name" text NOT NULL,"active" boolean NOT NULL DEFAULT true);
CREATE TABLE "ProductCategory"("id" text PRIMARY KEY,"companyId" text NOT NULL,"name" text NOT NULL,"sortOrder" int NOT NULL DEFAULT 0,"active" boolean NOT NULL DEFAULT true,"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "ProductSubcategory"("id" text PRIMARY KEY,"companyId" text NOT NULL,"categoryId" text NOT NULL,"legacyCode" text,"name" text NOT NULL,"active" boolean NOT NULL DEFAULT true,"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "ManagementVatDepartment"("id" text PRIMARY KEY,"companyId" text NOT NULL,"legacyVatCode" text,"cashRegisterDepartment" int,"description" text NOT NULL,"vatRate" decimal(6,3) NOT NULL DEFAULT 0,"active" boolean NOT NULL DEFAULT true);
CREATE TABLE "Product"("id" text PRIMARY KEY,"companyId" text NOT NULL REFERENCES "Company"("id") ON DELETE CASCADE,"categoryId" text REFERENCES "ProductCategory"("id") ON DELETE SET NULL,"subcategoryId" text,"vatDepartmentId" text,"sku" text,"name" text NOT NULL,"description" text,"unit" text NOT NULL DEFAULT 'PIECE',"vatRate" decimal(6,3) NOT NULL DEFAULT 24,"salePrice" decimal(14,4) NOT NULL DEFAULT 0,"costPrice" decimal(16,6) NOT NULL DEFAULT 0,"trackStock" boolean NOT NULL DEFAULT true,"active" boolean NOT NULL DEFAULT true,"isService" boolean NOT NULL DEFAULT false,"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX "Product_companyId_sku_key" ON "Product"("companyId","sku") WHERE "sku" IS NOT NULL;
CREATE TABLE "ProductBarcode"("id" text PRIMARY KEY,"productId" text NOT NULL REFERENCES "Product"("id") ON DELETE CASCADE,"barcode" text NOT NULL,"unitMultiplier" decimal(14,4) NOT NULL DEFAULT 1,"salePrice" numeric(14,4),"name" text,"updatedAt" timestamptz NOT NULL DEFAULT NOW(),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE("productId","barcode"));
CREATE TABLE "StoreProduct"("id" text PRIMARY KEY,"storeId" text NOT NULL REFERENCES "Store"("id") ON DELETE CASCADE,"productId" text NOT NULL REFERENCES "Product"("id") ON DELETE CASCADE,"salePrice" decimal(14,4),"currentStock" decimal(14,4) NOT NULL DEFAULT 0,"active" boolean NOT NULL DEFAULT true,"vatDepartmentIdOverride" text,"updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE("storeId","productId"));
CREATE TABLE "StockMovement"("id" text PRIMARY KEY,"storeId" text,"productId" text NOT NULL REFERENCES "Product"("id") ON DELETE CASCADE,"quantity" numeric);
CREATE TABLE "Sale"("id" text PRIMARY KEY,"storeId" text);
CREATE TABLE "SaleLine"("id" text PRIMARY KEY,"saleId" text,"productId" text REFERENCES "Product"("id") ON DELETE SET NULL,"description" text,"unitPrice" numeric);
CREATE TABLE "OnlineOrderLine"("id" text PRIMARY KEY,"productId" text NOT NULL,CONSTRAINT "OnlineOrderLine_product_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT);
CREATE TABLE "StoreStockPackage"("companyId" text,"storeId" text,"productId" text,"baseProductId" text,PRIMARY KEY("storeId","productId"));
CREATE TABLE "PurchaseOrderLine"("id" text PRIMARY KEY,"orderId" text,"productId" text,"description" text);
CREATE TABLE "PurchaseDocumentLine"("id" text PRIMARY KEY,"purchaseDocumentId" text,"productId" text REFERENCES "Product"("id") ON DELETE SET NULL,"description" text)`;

// Local runs without node_modules can point MWS_CATALOG_REPLACE_PSQL at a
// psql connection string; CI uses Prisma against its native PostgreSQL 16.
async function psqlAdapter(conn,schema){
  const {execFileSync}=await import('node:child_process');
  const lit=v=>{
    if(v===null||v===undefined)return 'NULL';
    if(Array.isArray(v))return `'${('{'+v.map(e=>e===null?'NULL':'"'+String(e).replaceAll('\\','\\\\').replaceAll('"','\\"')+'"').join(',')+'}').replaceAll("'","''")}'`;
    if(typeof v==='number'||typeof v==='boolean')return String(v);
    return `'${String(v).replaceAll("'","''")}'`;
  };
  const bind=(sql,params)=>sql.replace(/\$(\d+)\b/g,(m,n)=>lit(params[Number(n)-1]));
  const run=sql=>execFileSync('psql',[conn,'-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-c',`SET search_path TO "${schema}";`,'-c',sql],{encoding:'utf8',maxBuffer:1<<28});
  const db={
    $queryRawUnsafe:async(sql,...p)=>JSON.parse(run(`SELECT COALESCE(json_agg(t),'[]'::json) FROM (${bind(sql,p)}) t`).trim()||'[]'),
    $executeRawUnsafe:async(sql,...p)=>{run(bind(sql,p));return 0;},
    $transaction:async fn=>fn(db),$disconnect:async()=>{},
  };
  return db;
}

test('catalogue replace: Kiosk-code VAT mapping, permanent delete, archive of restricted items, destination prices, zero stock, audit',{skip:!native()&&!process.env.MWS_CATALOG_REPLACE_PSQL},async()=>{
  const schema='catalog_replace_'+randomUUID().replaceAll('-','');
  let admin,db;
  if(process.env.MWS_CATALOG_REPLACE_PSQL){
    admin=await psqlAdapter(process.env.MWS_CATALOG_REPLACE_PSQL,'public');
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    db=await psqlAdapter(process.env.MWS_CATALOG_REPLACE_PSQL,schema);
  }else{
    const {PrismaClient}=await import('@prisma/client');
    admin=new PrismaClient();await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);db=new PrismaClient({datasourceUrl:url.toString()});
  }
  const exec=async sql=>{for(const s of sql.split(';').map(v=>v.trim()).filter(Boolean))await db.$executeRawUnsafe(s)};
  try{
    await exec(DDL);await db.$executeRawUnsafe(catalogReplaceAuditDDL);
    await exec(`
      INSERT INTO "Company" VALUES ('cS','Διαδόχου ΑΕ'),('cD','Δράκου ΟΕ');
      INSERT INTO "Store" VALUES ('sS','cS','Διαδόχου Παύλου',true),('sD','cD','Δράκου',true);
      INSERT INTO "ManagementVatDepartment" VALUES
        ('vS45','cS','45',3,'3. ΚΑΡΤΕΣ ΚΙΝΗΤΗΣ',0,true),('vS21','cS','21',4,'04.ΕΙΔΗ 6',6,true),('vS15','cS','15',6,'ΕΙΔΗ 24',24,true),
        ('vS7','cS',NULL,7,'7. ΠΑΡΟΧΗ ΥΠΗΡΕΣΙΑΣ',24,true),('vS62','cS','62',8,'8.ΕΙΣΙΤΗΡΙΑ',0,true),('vS63','cS','63',9,'ΣΚΡΑΤΣ ΞΥΣΤΟ',0,true),
        ('vD12','cD','12',1,'Δ ΤΣΙΓΑΡΑ',0,true),('vD14','cD','14',2,'Δ ΤΥΠΟΣ',0,true),('vD45','cD','45',3,'Δ ΚΑΡΤΕΣ',0,true),
        ('vD21','cD','21',4,'Δ 6%',6,true),('vD15','cD','15',6,'Δ 24%',24,true),('vD7','cD','',7,'Δ ΥΠΗΡΕΣΙΕΣ',24,true),
        ('vD62','cD','62',8,'Δ ΕΙΣΙΤΗΡΙΑ',0,true),('vD63','cD','63',9,'Δ ΞΥΣΤΟ',0,true);
      INSERT INTO "ProductCategory"("id","companyId","name") VALUES ('catS','cS','ΑΝΑΨΥΚΤΙΚΑ'),('catD','cD','ΠΑΛΙΑ');
      INSERT INTO "ProductSubcategory"("id","companyId","categoryId","name") VALUES ('subS','cS','catS','ΚΟΥΤΙ');
      INSERT INTO "Product"("id","companyId","categoryId","subcategoryId","vatDepartmentId","sku","name","vatRate","salePrice","costPrice","isService") VALUES
        ('pS1','cS','catS','subS','vS15','A1','Cola 330',24,1.20,0.55,false),
        ('pS2','cS',NULL,NULL,'vS45','A2','Καρτοκινητή 10',0,10,9.5,false),
        ('pS3','cS',NULL,NULL,'vS7','A3','Φωτοτυπία',24,0.20,0,true),
        ('pS4','cS',NULL,NULL,'vS63','A4','Ξυστό 2€',0,2,2,false),
        ('pS5','cS',NULL,NULL,'vS21','A5','Νερό 0,5',6,0.50,0.15,false),
        ('pS6','cS',NULL,NULL,'vS15','A6','Ανενεργό',24,9,1,false);
      UPDATE "Product" SET "active"=false WHERE "id"='pS6';
      INSERT INTO "ProductBarcode"("id","productId","barcode","unitMultiplier","salePrice") VALUES
        ('bS1','pS1','5200000000011',1,1.20),('bS1x','pS1','5200000000999',6,6.50),('bS5','pS5','5200000000055',1,NULL);
      INSERT INTO "StoreProduct"("id","storeId","productId","salePrice","currentStock","active") VALUES
        ('spS1','sS','pS1',1.25,40,true),('spS2','sS','pS2',NULL,5,true),('spS3','sS','pS3',NULL,0,true),('spS4','sS','pS4',NULL,7,true),('spS5','sS','pS5',0.55,10,true),('spS6','sS','pS6',9,1,true);
      INSERT INTO "Product"("id","companyId","categoryId","vatDepartmentId","sku","name","vatRate","salePrice") VALUES
        ('pD1','cD','catD','vD15','A1','Cola παλιά',24,1.40),('pD2','cD',NULL,'vD14','T1','Εφημερίδα',0,1.50),('pD3','cD',NULL,'vD15','Z9','Online είδος',24,3);
      INSERT INTO "ProductBarcode"("id","productId","barcode","unitMultiplier","salePrice") VALUES ('bD1','pD1','5200000000011',1,1.45),('bD3','pD3','5200000000777',1,NULL);
      INSERT INTO "StoreProduct"("id","storeId","productId","salePrice","currentStock","active") VALUES ('spD1','sD','pD1',1.50,12,true),('spD2','sD','pD2',NULL,3,true),('spD3','sD','pD3',NULL,4,true);
      INSERT INTO "StockMovement" VALUES ('mD1','sD','pD1',12),('mS1','sS','pS1',40);
      INSERT INTO "Sale" VALUES ('saleD','sD');
      INSERT INTO "SaleLine" VALUES ('slD1','saleD','pD1','Cola παλιά',1.50);
      INSERT INTO "OnlineOrderLine" VALUES ('ol1','pD3');
      INSERT INTO "PurchaseOrderLine" VALUES ('polD1','o1','pD1','Cola'),('polD2','o1','pD2','Εφημερίδα');
      INSERT INTO "PurchaseDocumentLine" VALUES ('pdlD1','d1','pD1','Cola'),('pdlD2','d1','pD2','Εφημερίδα')`);

    const plan=await buildCatalogReplacePlan(db,{sourceStoreId:'sS',destinationStoreId:'sD'});
    assert.equal(plan.ready,true,plan.blockers.join(' '));
    assert.deepEqual({products:plan.source.products,toCopy:plan.source.toCopy,kept:plan.source.keptDestinationPrice},{products:5,toCopy:5,kept:1});
    assert.deepEqual({toDelete:plan.destination.toDelete,toArchive:plan.destination.toArchive},{toDelete:2,toArchive:1});
    const byCode=Object.fromEntries(plan.departmentMap.map(m=>[m.sourceDepartment.description,m.destinationDepartment.id]));
    assert.deepEqual(byCode,{'ΕΙΔΗ 24':'vD15','3. ΚΑΡΤΕΣ ΚΙΝΗΤΗΣ':'vD45','7. ΠΑΡΟΧΗ ΥΠΗΡΕΣΙΑΣ':'vD7','ΣΚΡΑΤΣ ΞΥΣΤΟ':'vD63','04.ΕΙΔΗ 6':'vD21'});
    assert.equal(JSON.stringify(publicPlan(plan)).includes('internal'),false);

    await assert.rejects(commitCatalogReplace(db,{sourceStoreId:'sS',destinationStoreId:'sD',token:'0'.repeat(64)}),/προεπισκόπηση/);
    assert.equal((await db.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "Product" WHERE "companyId"='cD'`))[0].n,3);

    const result=await db.$transaction(tx=>commitCatalogReplace(tx,{sourceStoreId:'sS',destinationStoreId:'sD',token:plan.token,actorId:'admin'}));
    assert.deepEqual({d:result.deletedProducts,a:result.archivedProducts,c:result.createdProducts},{d:2,a:1,c:5});
    // Purchase history follows the barcode to the new product; a line without a matching barcode keeps its old id.
    const [newCola]=await db.$queryRawUnsafe(`SELECT "id" FROM "Product" WHERE "companyId"='cD' AND "sku"='A1'`);
    if(!process.env.MWS_CATALOG_REPLACE_PSQL)assert.equal(result.relinkedPurchaseLines,2);
    assert.deepEqual(await db.$queryRawUnsafe(`SELECT "id","productId" FROM "PurchaseOrderLine" ORDER BY 1`),[{id:'polD1',productId:newCola.id},{id:'polD2',productId:'pD2'}]);
    assert.deepEqual(await db.$queryRawUnsafe(`SELECT "id","productId" FROM "PurchaseDocumentLine" ORDER BY 1`),[{id:'pdlD1',productId:newCola.id},{id:'pdlD2',productId:null}]);

    const rows=await db.$queryRawUnsafe(`SELECT p."sku",p."name",p."active",p."vatDepartmentId",p."vatRate"::float8 AS rate,p."salePrice"::float8 AS price,p."costPrice"::float8 AS cost,p."isService",
        sp."salePrice"::float8 AS "storePrice",sp."currentStock"::float8 AS stock,sp."vatDepartmentIdOverride" AS override,pc."name" AS cat,ps."name" AS sub
      FROM "Product" p LEFT JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"='sD'
      LEFT JOIN "ProductCategory" pc ON pc."id"=p."categoryId" LEFT JOIN "ProductSubcategory" ps ON ps."id"=p."subcategoryId"
      WHERE p."companyId"='cD' ORDER BY p."active" DESC,p."sku"`);
    const active=rows.filter(r=>r.active),archived=rows.filter(r=>!r.active);
    assert.deepEqual(active.map(r=>[r.sku,r.vatDepartmentId,r.override,r.rate,r.storePrice,r.stock]),[
      ['A1','vD15',null,24,1.5,0],['A2','vD45',null,0,10,0],['A3','vD7',null,24,0.2,0],['A4','vD63',null,0,2,0],['A5','vD21',null,6,0.55,0]]);
    assert.equal(active[0].cat,'ΑΝΑΨΥΚΤΙΚΑ');assert.equal(active[0].sub,'ΚΟΥΤΙ');assert.equal(active[0].cost,0.55);assert.equal(active[2].isService,true);
    assert.deepEqual(archived.map(r=>[r.sku,r.name,r.storePrice!==undefined]),[[null,'Online είδος',true]]);
    assert.equal((await db.$queryRawUnsafe(`SELECT "active" FROM "StoreProduct" WHERE "id"='spD3'`))[0].active,false);

    const barcodes=await db.$queryRawUnsafe(`SELECT b."barcode",b."unitMultiplier"::float8 AS mult,b."salePrice"::float8 AS price FROM "ProductBarcode" b JOIN "Product" p ON p."id"=b."productId" WHERE p."companyId"='cD' ORDER BY 1`);
    assert.deepEqual(barcodes,[{barcode:'5200000000011',mult:1,price:1.45},{barcode:'5200000000055',mult:1,price:null},{barcode:'5200000000999',mult:6,price:6.5}]);

    // Source untouched; destination history: sale kept without product link, movements removed.
    assert.equal((await db.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "StoreProduct" WHERE "storeId"='sS'`))[0].n,6);
    assert.equal((await db.$queryRawUnsafe(`SELECT "currentStock"::float8 AS s FROM "StoreProduct" WHERE "id"='spS1'`))[0].s,40);
    assert.deepEqual(await db.$queryRawUnsafe(`SELECT "id","productId" FROM "SaleLine"`),[{id:'slD1',productId:null}]);
    assert.deepEqual(await db.$queryRawUnsafe(`SELECT "id" FROM "StockMovement" ORDER BY 1`),[{id:'mS1'}]);
    const [audit]=await db.$queryRawUnsafe(`SELECT "actorId","productIdsJson"->>'kind' AS kind,jsonb_array_length("productIdsJson"->'deletedProducts')::int AS n,"createdCount" FROM "PlatformStoreCatalogTransferAudit"`);
    assert.deepEqual(audit,{actorId:'admin',kind:'CATALOG_REPLACE',n:3,createdCount:5});
    assert.equal((await db.$queryRawUnsafe(`SELECT to_regclass('"PlatformStoreCatalogReplaceAudit"')::text AS rel`))[0].rel,null);

    // A second run against a new preview replaces the copied catalogue again without duplicates.
    const again=await buildCatalogReplacePlan(db,{sourceStoreId:'sS',destinationStoreId:'sD'});
    assert.equal(again.source.keptDestinationPrice,2);
    await db.$transaction(tx=>commitCatalogReplace(tx,{sourceStoreId:'sS',destinationStoreId:'sD',token:again.token}));
    assert.equal((await db.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "Product" WHERE "companyId"='cD' AND "active"`))[0].n,5);
  }finally{
    await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(()=>{});
    await db?.$disconnect();if(admin!==db)await admin.$disconnect();
  }
});

test('catalogue replace blocks unmatched VAT departments, same company and shared destination company',{skip:!native()&&!process.env.MWS_CATALOG_REPLACE_PSQL},async()=>{
  const schema='catalog_replace_'+randomUUID().replaceAll('-','');
  let admin,db;
  if(process.env.MWS_CATALOG_REPLACE_PSQL){
    admin=await psqlAdapter(process.env.MWS_CATALOG_REPLACE_PSQL,'public');await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    db=await psqlAdapter(process.env.MWS_CATALOG_REPLACE_PSQL,schema);
  }else{
    const {PrismaClient}=await import('@prisma/client');
    admin=new PrismaClient();await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);db=new PrismaClient({datasourceUrl:url.toString()});
  }
  const exec=async sql=>{for(const s of sql.split(';').map(v=>v.trim()).filter(Boolean))await db.$executeRawUnsafe(s)};
  try{
    await exec(DDL);
    await exec(`
      INSERT INTO "Company" VALUES ('cS','S'),('cD','D');
      INSERT INTO "Store" VALUES ('sS','cS','Πηγή',true),('sS2','cS','Πηγή 2',true),('sD','cD','Προορισμός',true),('sD2','cD','Δεύτερο',true);
      INSERT INTO "ManagementVatDepartment" VALUES ('v1','cS','99',1,'Άγνωστο',0,true),('v2','cD','45',3,'Κάρτες',0,true),('v3','cD','62',8,'Εισιτήρια',0,true);
      INSERT INTO "Product"("id","companyId","vatDepartmentId","sku","name","vatRate") VALUES ('p1','cS','v1','X','Είδος',0);
      INSERT INTO "StoreProduct"("id","storeId","productId") VALUES ('sp1','sS','p1')`);
    const plan=await buildCatalogReplacePlan(db,{sourceStoreId:'sS',destinationStoreId:'sD'});
    assert.equal(plan.ready,false);
    assert.equal(plan.blockers.length,2);
    assert.match(plan.blockers[0],/Δεύτερο/);
    assert.equal(plan.source.unmapped[0].id,'p1');
    await assert.rejects(db.$transaction(tx=>commitCatalogReplace(tx,{sourceStoreId:'sS',destinationStoreId:'sD',token:plan.token})),/Δεύτερο/);
    await assert.rejects(buildCatalogReplacePlan(db,{sourceStoreId:'sS',destinationStoreId:'sS2'}),/ίδια εταιρεία/);
  }finally{
    await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(()=>{});
    await db?.$disconnect();if(admin!==db)await admin.$disconnect();
  }
});

test('catalogue replace creates missing Kiosk departments and applies explicit per-item choices',{skip:!native()&&!process.env.MWS_CATALOG_REPLACE_PSQL},async()=>{
  const schema='catalog_replace_'+randomUUID().replaceAll('-','');
  let admin,db;
  if(process.env.MWS_CATALOG_REPLACE_PSQL){
    admin=await psqlAdapter(process.env.MWS_CATALOG_REPLACE_PSQL,'public');await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    db=await psqlAdapter(process.env.MWS_CATALOG_REPLACE_PSQL,schema);
  }else{
    const {PrismaClient}=await import('@prisma/client');
    admin=new PrismaClient();await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);db=new PrismaClient({datasourceUrl:url.toString()});
  }
  const exec=async sql=>{for(const s of sql.split(';').map(v=>v.trim()).filter(Boolean))await db.$executeRawUnsafe(s)};
  try{
    await exec(DDL);await db.$executeRawUnsafe(catalogReplaceAuditDDL);
    await exec(`
      ALTER TABLE "ManagementVatDepartment" ADD COLUMN "exemptionCode" text,ADD COLUMN "exemptionDescription" text,ADD COLUMN "commerce" boolean NOT NULL DEFAULT true;
      INSERT INTO "Company" VALUES ('cS','S'),('cD','D');
      INSERT INTO "Store" VALUES ('sS','cS','Διαδόχου',true),('sD','cD','Δράκου',true);
      INSERT INTO "ManagementVatDepartment"("id","companyId","legacyVatCode","cashRegisterDepartment","description","vatRate","exemptionCode") VALUES
        ('s15','cS','15',6,'ΕΙΔΗ 24',24,NULL),('s62','cS','62',8,'8.ΕΙΣΙΤΗΡΙΑ',0,'7'),('s63','cS','63',9,'ΣΚΡΑΤΣ ΞΥΣΤΟ',0,'7'),('s99','cS','99',6,'Συγκρουόμενο',0,NULL),
        ('d15','cD','15',6,'ΕΙΔΗ 24',24,NULL),('d42','cD','42',5,'5.ΕΙΔΗ 13',13,NULL);
      INSERT INTO "Product"("id","companyId","vatDepartmentId","sku","name","vatRate","salePrice") VALUES
        ('p1','cS','s15','A1','Cola',24,1),('p2','cS','s62','T1','Εισιτήριο',0,1.4),('p3','cS','s63','X1','Σκρατς 2',0,2),
        ('p4','cS','s63','MB','MYBLU PODS',0,6),('p5','cS','s62','BOX','Χαρτόκουτα',0,0),('p6','cS','s99','C9','Κωδ. 99',0,1);
      INSERT INTO "StoreProduct"("id","storeId","productId") VALUES ('a1','sS','p1'),('a2','sS','p2'),('a3','sS','p3'),('a4','sS','p4'),('a5','sS','p5'),('a6','sS','p6')`);

    const without=await buildCatalogReplacePlan(db,{sourceStoreId:'sS',destinationStoreId:'sD'});
    assert.equal(without.ready,false);assert.equal(without.source.unmapped.length,5);assert.deepEqual(without.newDepartments,[]);

    const opts={createMissingDepartments:true,overrides:{p4:'d15',p5:'SKIP'}};
    const plan=await buildCatalogReplacePlan(db,{sourceStoreId:'sS',destinationStoreId:'sD',...opts});
    // 99 shares register 6 with an existing destination department: not created, still blocks.
    assert.deepEqual(plan.newDepartments.map(d=>[d.code,d.register,d.vatRate]),[['62',8,0],['63',9,0]]);
    assert.deepEqual(plan.source.unmapped.map(u=>u.id),['p6']);
    assert.equal(plan.ready,false);
    const ready=await buildCatalogReplacePlan(db,{sourceStoreId:'sS',destinationStoreId:'sD',createMissingDepartments:true,overrides:{...opts.overrides,p6:'SKIP'}});
    assert.equal(ready.ready,true,ready.blockers.join(' '));
    assert.deepEqual(ready.source.skipped.map(u=>u.id).sort(),['p5','p6']);
    await assert.rejects(db.$transaction(tx=>commitCatalogReplace(tx,{sourceStoreId:'sS',destinationStoreId:'sD',token:ready.token,...opts})),/προεπισκόπηση|δεν αντιστοιχίζονται/);

    const result=await db.$transaction(tx=>commitCatalogReplace(tx,{sourceStoreId:'sS',destinationStoreId:'sD',token:ready.token,createMissingDepartments:true,overrides:{...opts.overrides,p6:'SKIP'}}));
    assert.deepEqual({dep:result.createdDepartments,skip:result.skippedProducts,created:result.createdProducts},{dep:2,skip:2,created:4});
    const depts=await db.$queryRawUnsafe(`SELECT "legacyVatCode" AS code,"cashRegisterDepartment" AS reg,"vatRate"::float8 AS rate,"description","exemptionCode" FROM "ManagementVatDepartment" WHERE "companyId"='cD' ORDER BY reg`);
    assert.deepEqual(depts.map(d=>[d.code,d.reg,d.rate,d.exemptionCode]),[['42',5,13,null],['15',6,24,null],['62',8,0,'7'],['63',9,0,'7']]);
    const rows=await db.$queryRawUnsafe(`SELECT p."sku",d."legacyVatCode" AS code,p."vatRate"::float8 AS rate FROM "Product" p JOIN "ManagementVatDepartment" d ON d."id"=p."vatDepartmentId" WHERE p."companyId"='cD' ORDER BY 1`);
    assert.deepEqual(rows.map(r=>[r.sku,r.code,r.rate]),[['A1','15',24],['MB','15',24],['T1','62',0],['X1','63',0]]);
  }finally{
    await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(()=>{});
    await db?.$disconnect();if(admin!==db)await admin.$disconnect();
  }
});

test('catalogue transfer maps VAT by Kiosk code, not by rate alone',()=>{
  const dest=[{id:'d12',code:'12',vatRate:0,register:1},{id:'d45',code:'45',vatRate:0,register:3},{id:'d62',code:'62',vatRate:0,register:8},
    {id:'d15',code:'15',vatRate:24,register:6},{id:'d7',code:'',vatRate:24,register:7}];
  const row=(code,rate,reg,vat=rate)=>({vatRate:vat,sourceVatDepartmentId:'s',sourceVatCode:code,sourceVatRate:rate,sourceVatRegister:reg});
  assert.equal(transferVatDepartment(row('45',0,3),dest).department.id,'d45');
  assert.equal(transferVatDepartment(row('62',0,8),dest).department.id,'d62');
  assert.equal(transferVatDepartment(row(null,24,7),dest).department.id,'d7');
  assert.equal(transferVatDepartment(row('15',24,6),dest).department.id,'d15');
  assert.match(transferVatDepartment(row('63',0,9),dest).reason,/63/);
  assert.match(transferVatDepartment(row('15',24,6,0),dest).reason,/διαφέρει/);
  assert.match(transferVatDepartment({vatRate:0},dest).reason,/Χωρίς τμήμα/);
});
