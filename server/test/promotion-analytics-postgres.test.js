import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {promotionAnalyticsFilters,readPromotionAnalytics} from '../src/services/promotion-analytics.js';

const wasm = process.env.MWS_FINANCIAL_PGLITE_MODULE;
const native = () => {
  try {
    const url = new URL(process.env.DATABASE_URL);
    return process.env.NODE_ENV === 'test' && ['localhost','127.0.0.1','postgres'].includes(url.hostname) && /test/i.test(url.pathname);
  } catch {
    return false;
  }
};

test('PostgreSQL promotion analysis isolates scope, counts signed linked returns and never duplicates multi-supplier items',{skip:!native()&&!wasm},async()=>{
  let pg,db,admin,schema;
  if (wasm) {
    const {PGlite} = await import(wasm);
    pg = new PGlite();
    db = {
      $executeRawUnsafe:sql=>pg.exec(sql),
      $queryRaw:async (sql,...params)=>(await pg.query(sql.reduce((text,part,index)=>text+(index?'$'+index:'')+part,''),params)).rows
    };
  } else {
    admin = new PrismaClient();
    schema = 'promotion_analytics_' + randomUUID().replaceAll('-','');
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    const url = new URL(process.env.DATABASE_URL);
    url.searchParams.set('schema',schema);
    db = new PrismaClient({datasourceUrl:url.toString()});
  }
  try {
    const schemaAndFixtures = `
      CREATE TABLE "Sale"("id" text,"companyId" text,"storeId" text,"status" text,"source" text,"originalSaleId" text,"transactionMode" text,"occurredAt" timestamp);
      CREATE TABLE "SaleLine"("saleId" text,"productId" text,"description" text,"quantity" numeric,"lineTotal" numeric,"discount" numeric,"promotionId" text);
      CREATE TABLE "PriceCatalogPromotion"("id" text,"companyId" text,"promotionType" text,"name" text);
      CREATE TABLE "PriceCatalogPromotionStore"("promotionId" text,"companyId" text,"storeId" text);
      CREATE TABLE "Product"("id" text,"companyId" text,"name" text);
      CREATE TABLE "SupplierProductLink"("companyId" text,"productId" text,"supplierId" text,"active" boolean);
      CREATE TABLE "Supplier"("id" text,"companyId" text,"name" text,"active" boolean);
      INSERT INTO "PriceCatalogPromotion" VALUES ('offer','tenant','GIFT','Gift'),('other-offer','tenant','LEAFLET','Other'),('foreign','tenant2','LEAFLET','Foreign');
      INSERT INTO "PriceCatalogPromotionStore" VALUES ('offer','tenant','store'),('offer','tenant','store2'),('other-offer','tenant','store2'),('foreign','tenant2','store');
      INSERT INTO "Product" VALUES ('item','tenant','Item'),('gift','tenant','Gift'),('other-item','tenant','Other item');
      INSERT INTO "Supplier" VALUES ('s1','tenant','Supplier 1',true),('s2','tenant','Supplier 2',true),('foreign','tenant2','Wrong',true),('inactive','tenant','Inactive',false);
      INSERT INTO "SupplierProductLink" VALUES ('tenant','item','s1',true),('tenant','item','s1',true),('tenant','item','foreign',true),
        ('tenant','gift','s1',true),('tenant','gift','s2',true),('tenant','other-item','inactive',true);
      INSERT INTO "Sale" VALUES
        ('sale','tenant','store','COMPLETED','POS',NULL,NULL,'2026-03-28 22:00'),
        ('return','tenant','store','COMPLETED','POS_REVERSAL','sale',NULL,'2026-03-29 20:59:59'),
        ('unlinked','tenant','store','COMPLETED','POS_REVERSAL',NULL,NULL,'2026-03-29 12:00'),
        ('cross-return','tenant','store','COMPLETED','POS_REVERSAL','wrong-store',NULL,'2026-03-29 15:00'),
        ('wrong-store','tenant','store2','COMPLETED','POS',NULL,NULL,'2026-03-29 12:00'),
        ('wrong-tenant','tenant2','store','COMPLETED','POS',NULL,NULL,'2026-03-29 12:00'),
        ('late','tenant','store','COMPLETED','POS',NULL,NULL,'2026-03-29 21:00'),
        ('void','tenant','store','VOID','POS',NULL,NULL,'2026-03-29 11:00'),
        ('mixed','tenant','store','COMPLETED','POS',NULL,NULL,'2026-03-27 12:00'),
        ('mixed-return','tenant','store','COMPLETED','POS_REVERSAL','mixed',NULL,'2026-03-29 12:00');
      INSERT INTO "SaleLine" VALUES
        ('sale','item','Item',2,5,1,'offer'),('sale','item','Item again',1,2.50,.50,'offer'),
        ('sale','gift','Gift',1,0,2,'offer'),('sale','other-item','Other item',1,1,0,'offer'),
        ('sale','other-item','Other offer is not mapped to this store',100,999,1,'other-offer'),
        ('return','item','Item',-1,-2.5,-.5,NULL),('unlinked','item','Item',-1,-99,0,NULL),
        ('cross-return','item','Item',-1,-99,0,NULL),('wrong-store','item','Item',99,999,0,'offer'),
        ('wrong-tenant','item','Item',99,999,0,'foreign'),('late','item','Item',99,999,0,'offer'),
        ('void','item','Item',99,999,0,'offer'),('mixed','item','Item',1,1,0,'offer'),
        ('mixed','item','Item',1,1,0,NULL),('mixed-return','item','Item',-1,-99,0,NULL)
    `;
    for (const statement of schemaAndFixtures.split(';').map(value=>value.trim()).filter(Boolean)) await db.$executeRawUnsafe(statement);
    const filters = promotionAnalyticsFilters({from:'2026-03-29',to:'2026-03-29'});
    const result = await readPromotionAnalytics(db,{id:'store',companyId:'tenant',name:'Lab'},filters);
    assert.deepEqual(result.items.map(row=>[row.productId,row.supplierStatus,row.supplierId]),[
      ['item','MAPPED','s1'],['other-item','UNMAPPED',null],['gift','AMBIGUOUS',null]
    ]);
    assert.ok(result.items.every(row=>row.promotionName==='Gift'));
    assert.equal(result.items[0].salesCount,1);
    assert.equal(result.totals.salesAmount,8.5);
    assert.equal(result.totals.discountAmount,3.5);
    assert.equal(result.totals.returnedAmount,2.5);
    assert.equal(result.totals.returnedQuantity,1);
    await db.$executeRawUnsafe("SET TIME ZONE 'Europe/Athens'");
    assert.deepEqual(await readPromotionAnalytics(db,{id:'store',companyId:'tenant',name:'Lab'},filters),result);
  } finally {
    if (pg) await pg.close();
    else {
      await db?.$disconnect();
      await admin?.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
      await admin?.$disconnect();
    }
  }
});
