import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('six loose gum barcodes move once to the 0,10 card, all or nothing',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client'),{moveBarcodes,BARCODES,SCOPE}=await import('../scripts/move-rizareiou-loose-gum-barcodes.js');
  const schema='gum_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
  const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}}),run=text=>db.$executeRawUnsafe(text);
  const on=async id=>(await db.$queryRaw`SELECT "barcode" FROM "ProductBarcode" WHERE "productId"=${id} ORDER BY 1`).map(row=>row.barcode);
  try{
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    for(const sql of ['CREATE TABLE "Product" ("id" text PRIMARY KEY,"companyId" text,"active" boolean DEFAULT true)',
      'CREATE TABLE "StoreProduct" ("storeId" text,"productId" text,"salePrice" numeric(12,4),"active" boolean DEFAULT true)',
      'CREATE TABLE "ProductBarcode" ("id" text PRIMARY KEY,"productId" text,"barcode" text,"unitMultiplier" numeric DEFAULT 1,"salePrice" numeric,"name" text,"updatedAt" timestamptz)',
      'CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL)',
      `INSERT INTO "Product" VALUES('${SCOPE.sourceId}','${SCOPE.companyId}'),('${SCOPE.targetId}','${SCOPE.companyId}'),('other','other-company')`,
      `INSERT INTO "StoreProduct" VALUES('${SCOPE.storeId}','${SCOPE.sourceId}',1.2),('${SCOPE.storeId}','${SCOPE.targetId}',1.2)`,
      `INSERT INTO "ProductBarcode"("id","productId","barcode") VALUES('own','${SCOPE.sourceId}','80801382'),('foreign','other','${BARCODES[0]}')`])await run(sql);
    for(const barcode of BARCODES)await run(`INSERT INTO "ProductBarcode"("id","productId","barcode") VALUES('${barcode}','${SCOPE.sourceId}','${barcode}')`);
    await assert.rejects(db.$transaction(moveBarcodes),/card changed/);
    await run(`UPDATE "StoreProduct" SET "salePrice"=0.10 WHERE "productId"='${SCOPE.targetId}'`);
    await run(`UPDATE "ProductBarcode" SET "productId"='${SCOPE.targetId}' WHERE "id"='${BARCODES[5]}'`);
    await assert.rejects(db.$transaction(moveBarcodes),/changed owner/);
    assert.equal((await on(SCOPE.targetId)).length,1);
    await run(`UPDATE "ProductBarcode" SET "productId"='${SCOPE.sourceId}' WHERE "id"='${BARCODES[5]}'`);
    assert.deepEqual(await db.$transaction(moveBarcodes),{done:false,moved:6});
    assert.deepEqual(await db.$transaction(moveBarcodes),{done:true,moved:0});
    assert.deepEqual([await on(SCOPE.sourceId),await on(SCOPE.targetId),await on('other')],[['80801382'],[...BARCODES].sort(),[BARCODES[0]]]);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
