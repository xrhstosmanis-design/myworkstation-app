import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('Δράκου 26/12: pack history follows the relinked purchase line, once, only after the first relink',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{relinkPackHistory}=await import('../scripts/relink-drakou-pack-history.js');
  const {SCOPE,RELINK,MARKER}=await import('../scripts/relink-drakou-catalog-replace-purchases.js');
  const schema='packrelink_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=t=>db.$executeRawUnsafe(t);
  const [o,l,p]=RELINK[0],{companyId:c,storeId:s}=SCOPE;
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of ['CREATE TABLE "Product" ("id" text PRIMARY KEY)',
      'CREATE TABLE "PurchaseOrderLine" ("id" text PRIMARY KEY,"orderId" text,"productId" text,"description" text)',
      'CREATE TABLE "PurchaseOrderPackCorrection" ("orderId" text PRIMARY KEY,"companyId" text,"details" text)',
      'CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL)',
      `INSERT INTO "Product" VALUES('${p}'),('alive')`,
      `INSERT INTO "PurchaseOrderLine" VALUES('${l}','${o}','${p}','ΟΙΝΟΣ: 500'),('l2','${o}','alive','ΑΛΛΟ')`,
      `INSERT INTO "PurchaseOrderPackCorrection" VALUES('${o}','${c}','${JSON.stringify([{productId:'dead',stockQty:6,details:['ΟΙΝΟΣ: 500: 6 ΚΒ × 1']},{productId:'alive',stockQty:1,details:['ΑΛΛΟ: 1 ΚΒ × 1']}])}')`])await run(sql);
    await assert.rejects(db.$transaction(relinkPackHistory),/has not run yet/);
    await run(`INSERT INTO "StoreOperatorAudit" VALUES('${MARKER}','${c}','${s}',NULL,'x','X','{}')`);
    assert.deepEqual(await db.$transaction(relinkPackHistory),{done:false,orders:1,rows:1});
    assert.deepEqual(await db.$transaction(relinkPackHistory),{done:true,orders:0,rows:0});
    const [row]=await db.$queryRawUnsafe(`SELECT "details" FROM "PurchaseOrderPackCorrection"`);
    assert.deepEqual(JSON.parse(row.details).map(d=>d.productId),[p,'alive']);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
