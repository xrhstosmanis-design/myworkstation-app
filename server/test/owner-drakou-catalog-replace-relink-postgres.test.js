import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

// Local runs without a generated Prisma client can set MWS_RELINK_PSQL to a psql connection string.
async function psqlDb(conn,schema){
  const {execFileSync}=await import('node:child_process');
  const lit=v=>v===null||v===undefined?'NULL':Array.isArray(v)?`'{${v.map(e=>'"'+String(e).replaceAll('"','\\"')+'"').join(',')}}'`:typeof v==='number'||typeof v==='boolean'?String(v):`'${String(v).replaceAll("'","''")}'`;
  const bind=(sql,p)=>sql.replace(/\$(\d+)\b/g,(m,i)=>lit(p[Number(i)-1]));
  const tag=(s,v)=>s.reduce((a,part,i)=>a+part+(i<v.length?`$${i+1}`:''),'');
  const run=sql=>execFileSync('psql',[conn,'-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-c',`SET search_path TO "${schema}";`,'-c',sql],{encoding:'utf8'});
  const q=(sql,p)=>{const t=bind(sql,p).trim();if(/^(UPDATE|INSERT|DELETE)/i.test(t)&&/RETURNING/i.test(t))return JSON.parse(run(`WITH t AS (${t}) SELECT COALESCE(json_agg(t),'[]'::json) FROM t`).trim()||'[]');
    if(/^SELECT/i.test(t))return JSON.parse(run(`SELECT COALESCE(json_agg(t),'[]'::json) FROM (${t.replace(/FOR UPDATE( OF \w+)?$/i,'')}) t`).trim()||'[]');run(t);return [];};
  const db={$queryRawUnsafe:async(s,...p)=>q(s,p),$executeRawUnsafe:async(s,...p)=>{q(s,p);return 0},$queryRaw:async(s,...v)=>q(tag(s,v),v),$executeRaw:async(s,...v)=>{q(tag(s,v),v);return 0},$transaction:async fn=>fn(db),$disconnect:async()=>{}};
  return db;
}

test('Δράκου 26/12: purchase lines of deleted products relink, stock is posted once, the credit gets its supplier',{skip:!isolated()&&!process.env.MWS_RELINK_PSQL},async()=>{
  const {relinkDrakouPurchases,RELINK,SCOPE,CREDIT_SUPPLIER}=await import('../scripts/relink-drakou-catalog-replace-purchases.js');
  const schema='relink_'+crypto.randomUUID().replaceAll('-','');
  let admin,db;
  if(process.env.MWS_RELINK_PSQL){admin=await psqlDb(process.env.MWS_RELINK_PSQL,'public');await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);db=await psqlDb(process.env.MWS_RELINK_PSQL,schema);}
  else{const {PrismaClient}=await import('@prisma/client');admin=new PrismaClient();await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);db=new PrismaClient({datasources:{db:{url:url.toString()}}});}
  const run=sql=>db.$executeRawUnsafe(sql),{companyId:c,storeId:s}=SCOPE;
  const credits=new Set([CREDIT_SUPPLIER.orderId,'c6de6ca3-2de0-4b16-9014-f4148b408e27']);
  try{
    for(const sql of ['CREATE TABLE "Product" ("id" text PRIMARY KEY,"companyId" text)',
      'CREATE TABLE "StoreProduct" ("id" text PRIMARY KEY,"storeId" text,"productId" text,"currentStock" numeric(14,4),"updatedAt" timestamptz)',
      'CREATE TABLE "PurchaseOrder" ("id" text PRIMARY KEY,"companyId" text,"storeId" text,"status" text,"invoiceNumber" text,"supplierId" text,"updatedAt" timestamptz)',
      'CREATE TABLE "PurchaseOrderPosting" ("orderId" text PRIMARY KEY,"companyId" text,"purchaseDocumentId" text,"supplierId" text,"updatedAt" timestamptz)',
      'CREATE TABLE "PurchaseDocument" ("id" text PRIMARY KEY,"documentType" text,"status" text,"supplierId" text,"updatedAt" timestamptz)',
      'CREATE TABLE "PurchaseOrderLine" ("id" text PRIMARY KEY,"orderId" text,"productId" text,"description" text,"quantity" numeric,"netAmount" numeric,"stockUnitsPerInvoiceUnit" numeric,"updatedAt" timestamptz)',
      'CREATE TABLE "PurchaseDocumentLine" ("id" text PRIMARY KEY,"purchaseDocumentId" text,"productId" text,"description" text,"quantity" numeric,"netAmount" numeric)',
      'CREATE TABLE "StockMovement" ("id" text PRIMARY KEY,"storeId" text,"productId" text,"movementType" text,"quantity" numeric,"unitCost" numeric,"sourceType" text,"sourceId" text,"note" text,"createdByUserId" text)',
      'CREATE TABLE "StoreOperatorAudit" ("id" text PRIMARY KEY,"companyId" text NOT NULL,"storeId" text NOT NULL,"operatorId" text,"actorId" text NOT NULL,"eventType" text NOT NULL,"details" jsonb NOT NULL)'])await run(sql);
    for(const p of new Set(RELINK.map(r=>r[2]))){await run(`INSERT INTO "Product" VALUES('${p}','${c}')`);await run(`INSERT INTO "StoreProduct" VALUES('sp-${p}','${s}','${p}',0,NOW())`);}
    for(const o of new Set(RELINK.map(r=>r[0]))){
      const doc=credits.has(o)?'doc-'+o:o,type=credits.has(o)?'CREDIT_NOTE':'INVOICE',sup=o===CREDIT_SUPPLIER.orderId?'NULL':"'sup'";
      await run(`INSERT INTO "PurchaseOrder" VALUES('${o}','${c}','${s}','INVOICED','N-${o.slice(0,4)}',${sup},NOW())`);
      await run(`INSERT INTO "PurchaseOrderPosting" VALUES('${o}','${c}','${doc}',${sup},NOW())`);
      await run(`INSERT INTO "PurchaseDocument" VALUES('${doc}','${type}','APPROVED',${sup},NOW())`);
    }
    for(const [i,[o,l]] of RELINK.entries()){
      const doc=credits.has(o)?'doc-'+o:o;
      await run(`INSERT INTO "PurchaseOrderLine" VALUES('${l}','${o}','dead-${i}','Γραμμή ${i%3}',2,3,1,NOW())`);
      await run(`INSERT INTO "PurchaseDocumentLine" VALUES('d-${l}','${doc}',NULL,'Γραμμή ${i%3}',2,3)`);
    }
    // A movement already there means somebody fixed it another way: nothing changes.
    await run(`INSERT INTO "StockMovement" VALUES('x','${s}','p','PURCHASE',1,1,'PURCHASE_ORDER','${RELINK[0][0]}',NULL,NULL)`);
    await assert.rejects(db.$transaction(relinkDrakouPurchases),/already has stock/);
    await run(`DELETE FROM "StockMovement"`);
    assert.deepEqual(await db.$transaction(relinkDrakouPurchases),{done:false,orders:7,lines:RELINK.length});
    assert.deepEqual(await db.$transaction(relinkDrakouPurchases),{done:true,orders:0,lines:0});
    const [row]=await db.$queryRawUnsafe(`SELECT
      (SELECT COUNT(*) FROM "PurchaseOrderLine" WHERE "productId" LIKE 'dead-%')::int AS dead,
      (SELECT COUNT(*) FROM "PurchaseDocumentLine" WHERE "productId" IS NULL)::int AS nulls,
      (SELECT COUNT(*) FROM "StockMovement")::int AS moves,
      (SELECT COUNT(*) FROM "StockMovement" WHERE "movementType"='SUPPLIER_RETURN' AND "quantity"<0 AND "sourceType"='CREDIT_NOTE_APPROVAL' AND "sourceId" LIKE 'doc-%')::int AS returns,
      (SELECT COUNT(*) FROM "StockMovement" WHERE "movementType"='PURCHASE' AND "unitCost"=1.5 AND "sourceType"='PURCHASE_ORDER')::int AS buys,
      (SELECT "supplierId" FROM "PurchaseOrder" WHERE "id"='${CREDIT_SUPPLIER.orderId}') AS sup,
      (SELECT "supplierId" FROM "PurchaseOrderPosting" WHERE "orderId"='${CREDIT_SUPPLIER.orderId}') AS psup`);
    assert.deepEqual(row,{dead:0,nulls:0,moves:RELINK.length,returns:2,buys:RELINK.length-2,sup:CREDIT_SUPPLIER.supplierId,psup:CREDIT_SUPPLIER.supplierId});
    const [stock]=await db.$queryRawUnsafe(`SELECT SUM("currentStock")::float8 AS s FROM "StoreProduct"`);
    assert.equal(stock.s,2*(RELINK.length-2)-2*2);
  }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(()=>{});await admin.$disconnect()}
});
