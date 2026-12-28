import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {readFile} from 'node:fs/promises';
import {readCashExpenseEvidence,purchaseDocumentMime} from '../src/services/cash-expense-evidence.js';
const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('cash report reads: one ledger pass for all documents, and the instant range equals the Athens day',{skip:!isolated(),timeout:120000},async()=>{
 const {PrismaClient}=await import('@prisma/client'),admin=new PrismaClient(),schema='cash_reads_'+randomUUID().replaceAll('-','');
 const url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);const db=new PrismaClient({datasourceUrl:url.toString()});
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  await db.$executeRawUnsafe('CREATE TABLE "PurchaseDocument"("id" text primary key,"companyId" text,"storeId" text,"documentNumber" text,"documentType" text,"status" text,"totalGross" numeric,"paymentTransactionId" text)');
  await db.$executeRawUnsafe('CREATE TABLE "StoreTransaction"("id" text primary key,"companyId" text,"storeId" text,"sessionId" text,"type" text,"amount" numeric,"subtractFromShift" boolean,"attachmentMimeType" text,"attachmentFilename" text,"reversedAt" timestamptz)');
  // Mixed links: by attachment, by paymentTransactionId, by both, to a different document, reversed, foreign, bad amounts, no session.
  await db.$executeRawUnsafe(`INSERT INTO "PurchaseDocument" SELECT 'd'||g,'c',CASE WHEN g%17=0 THEN 'other' ELSE 's' END,'N'||g,CASE WHEN g%9=0 THEN 'CREDIT_NOTE' ELSE 'INVOICE' END,CASE WHEN g%11=0 THEN 'DRAFT' ELSE 'APPROVED' END,g,CASE WHEN g%3=0 THEN 't'||g WHEN g%3=1 THEN 't'||(g+1) END FROM generate_series(1,400) g`);
  await db.$executeRawUnsafe(`INSERT INTO "StoreTransaction" SELECT 't'||g,CASE WHEN g%53=0 THEN 'x' ELSE 'c' END,CASE WHEN g%47=0 THEN 'other' ELSE 's' END,CASE WHEN g%5=0 THEN NULL ELSE 'shift' END,CASE WHEN g%7=0 THEN 'SALE_CASH' WHEN g%2=0 THEN 'SUPPLIER_PAYMENT' ELSE 'OTHER_EXPENSE' END,CASE WHEN g%41=0 THEN 0.001 WHEN g%43=0 THEN -1 ELSE g END,CASE WHEN g%31=0 THEN NULL ELSE g%4=0 END,CASE WHEN g%3<2 THEN '${purchaseDocumentMime}' WHEN g%8=0 THEN 'image/png' END,CASE WHEN g%3<2 THEN 'd'||(1+g%400) END,CASE WHEN g%19=0 THEN NOW() END FROM generate_series(1,1500) g`);
  // The previous per-document query is the reference.
  const reference=await db.$queryRawUnsafe(`SELECT p."id",a.* FROM "PurchaseDocument" p CROSS JOIN LATERAL (SELECT COUNT(*)::int AS "paymentCount",COALESCE(SUM(t."amount"),0) AS total,COALESCE(SUM(t."amount") FILTER (WHERE t."subtractFromShift"=true),0) AS cash,COALESCE(SUM(t."amount") FILTER (WHERE t."subtractFromShift"=false),0) AS external FROM "StoreTransaction" t WHERE t."companyId"=p."companyId" AND t."storeId"=p."storeId" AND ((t."attachmentMimeType"='${purchaseDocumentMime}' AND t."attachmentFilename"=p."id") OR (t."type"='SUPPLIER_PAYMENT' AND t."id"=p."paymentTransactionId" AND (t."attachmentMimeType" IS DISTINCT FROM '${purchaseDocumentMime}' OR t."attachmentFilename"=p."id"))) AND t."type" IN ('SUPPLIER_PAYMENT','OTHER_EXPENSE') AND t."reversedAt" IS NULL) a WHERE p."companyId"='c' AND p."storeId"='s'`);
  let captured;const spy={$queryRaw:async(...args)=>{const rows=await db.$queryRaw(...args);if(args[0].join('').includes('FROM "PurchaseDocument" p'))captured=rows;return rows}};
  const rows=reference.map((d,i)=>({id:'row'+i,type:'OTHER_EXPENSE',amount:1,purchaseDocumentId:d.id,subtractFromShift:false}));
  await readCashExpenseEvidence(spy,{companyId:'c',storeId:'s'},rows);
  const shape=(id,n,total,cash,external)=>[id,n,Number(total),Number(cash),Number(external)],sort=list=>list.sort((a,b)=>a[0]<b[0]?-1:1);
  assert.equal(captured.length,reference.length);assert.ok(reference.filter(d=>d.paymentCount>1).length>50);
  assert.deepEqual(sort(captured.map(d=>shape(d.id,d.paymentCount,d.documentPaymentTotal,d.cashPaymentTotal,d.externalPaymentTotal))),sort(reference.map(d=>shape(d.id,d.paymentCount,d.total,d.cash,d.external))));

  // Every half hour of a year, plus the edges of each Athens midnight: old and new day filters select the same rows.
  await db.$executeRawUnsafe('CREATE TABLE stamps(at timestamptz)');
  await db.$executeRawUnsafe(`INSERT INTO stamps SELECT generate_series('2026-01-01Z'::timestamptz,'2027-01-02Z','30 minutes') UNION ALL SELECT d-interval '1 millisecond' FROM generate_series('2025-12-31 22:00Z'::timestamptz,'2027-01-02Z','30 minutes') d`);
  for(const [from,to] of [['2026-12-27','2026-12-27'],['2026-03-28','2026-03-30'],['2026-03-29','2026-03-29'],['2026-10-25','2026-10-25'],['2026-01-01','2026-12-31'],['2026-05-02','2026-05-01']]){
   const [r]=await db.$queryRaw`SELECT count(*) FILTER (WHERE a)::int AS n,count(*) FILTER (WHERE a IS DISTINCT FROM b)::int AS different FROM (SELECT (at AT TIME ZONE 'Europe/Athens')::date BETWEEN ${from}::date AND ${to}::date AS a,at>=(${from}::date::timestamp AT TIME ZONE 'Europe/Athens') AND at<((${to}::date+1)::timestamp AT TIME ZONE 'Europe/Athens') AS b FROM stamps) x`;
   assert.equal(r.different,0,from+' '+to);assert.equal(r.n>0,from<=to);
  }
  for(const file of ['routes/cash-control.js','services/cash-receipt-numbering.js'])assert.doesNotMatch(await readFile(new URL('../src/'+file,import.meta.url),'utf8'),/"createdAt" AT TIME ZONE 'Europe\/Athens'\)::date BETWEEN/);
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
