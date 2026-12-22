// 22/12/2026, owner instruction: five cash payments of ΔΙΑΔΟΧΟΥ were wages but were
// recorded as plain expenses. Link exactly those StoreTransaction rows to the December
// payroll, once. No till movement is created or changed. A problem here is logged and
// never stops the application from starting.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';

const COMPANY='cmulmjjoa000oqlbfyi0h53ju',STORE='cmulmjjoc000qqlbf2bn2ifj0';
const TSIAKALOS='cmwhpsiob004go5g1870rkfgi',ANASTASIOU='cmumq1l6c000spbbfnbc5dgz9';
export const ITEMS=[
  {tx:'pay_b8a87929a94886e81ca964cbae543c80afbc6a232bfd10f0e47259c08c242ea5',employee:TSIAKALOS,kind:'REST_DAY',amount:60},
  {tx:'pay_b54db28009754c3270e6f87e8c0de48e8b849383affe2d0d84d3ccc5f6c02411',employee:TSIAKALOS,kind:'REST_DAY',amount:60},
  {tx:'pay_2f0fefd0fd4f86887a946d47bc4beb792b54484005de503d86ad5028e3c3c89f',employee:TSIAKALOS,kind:'REST_DAY',amount:60},
  {tx:'pay_aa3cfd7bb6a98abf58002bf49f78abd2ce253d10f098ac23b0d730d089fec548',employee:ANASTASIOU,kind:'REST_DAY',amount:60},
  {tx:'pay_7fa54616d1531e6dc06627ae44b06ccdfd9d7e4cb6eae141be373329ea4666fa',employee:ANASTASIOU,kind:'OVERTIME',amount:36}
];
// Every condition must still hold; otherwise the row is left alone.
export const LINK_SQL=`WITH item AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS x("tx" text,"employee" text,"kind" text,"amount" numeric)),
 linked AS (
  INSERT INTO "WorkforceEmployeePayment" ("id","companyId","storeId","employeeId","paymentDate","paymentType","amount","paymentMethod","sourceType","sourceId","requestKey","note")
  SELECT 'link-'||t."id",t."companyId",t."storeId",e."id",t."occurredAt" AT TIME ZONE 'UTC',i."kind",t."amount",t."paymentMethod",'STORE_TRANSACTION',t."id",'owner-link-20261222:'||t."id",'Περίοδος 2026-12 · Σύνδεση απλού εξόδου με μισθοδοσία, εντολή ιδιοκτήτη 22/12/2026'
  FROM item i
  JOIN "StoreTransaction" t ON t."id"=i."tx" AND t."companyId"=$2 AND t."storeId"=$3 AND t."amount"=i."amount" AND t."type"='OTHER_EXPENSE' AND t."paymentMethod"='CASH_SHIFT' AND t."reversedAt" IS NULL AND t."supplierId" IS NULL
  JOIN "WorkforceEmployee" e ON e."id"=i."employee" AND e."companyId"=t."companyId"
  WHERE NOT EXISTS (SELECT 1 FROM "WorkforceEmployeePayment" p WHERE p."sourceId"=t."id")
  ON CONFLICT DO NOTHING RETURNING "id","companyId","storeId","employeeId","sourceId","amount","paymentType"
 ), logged AS (
  INSERT INTO "WorkforceAuditLog" ("id","companyId","storeId","action","entityType","entityId","afterJson","reason")
  SELECT 'audit-'||l."id",l."companyId",l."storeId",'WORKFORCE_EXPENSE_LINKED_TO_PAYROLL','WORKFORCE_EMPLOYEE_PAYMENT',l."id",jsonb_build_object('employeeId',l."employeeId",'sourceTransactionId',l."sourceId",'amount',l."amount",'paymentType',l."paymentType",'period','2026-12'),'Εντολή ιδιοκτήτη 22/12/2026: το απλό έξοδο ήταν μισθοδοσία. Καμία νέα κίνηση ταμείου.'
  FROM linked l ON CONFLICT DO NOTHING RETURNING "id"
 ) SELECT (SELECT COUNT(*) FROM linked)::int AS "linked",(SELECT COUNT(*) FROM logged)::int AS "logged"`;
export const LINK_PARAMS=[JSON.stringify(ITEMS),COMPANY,STORE];

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const [result]=await prisma.$transaction(async tx=>{
      await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
      await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
      return tx.$queryRawUnsafe(LINK_SQL,...LINK_PARAMS);
    });
    console.log(`Διαδόχου: linked ${result.linked} wage expenses to payroll (audit ${result.logged}).`);
  }catch(error){console.error('Διαδόχου payroll link skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
