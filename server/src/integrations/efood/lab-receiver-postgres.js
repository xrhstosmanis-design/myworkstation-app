import crypto from "crypto";
import {buildEfoodOrderSnapshot,nextEfoodLabOrder} from "./lab-receiver.js";

const ATTEMPTS_KEPT=200;
let schemaPromise;

// Separate LAB tables: nothing here is read by POS, stock, cash or fiscal flows.
// 23/12/2026: οι πίνακες δεν δημιουργούνται πια την ώρα που τρέχει ο server. Δημιουργημένοι έτσι, χωρίς δήλωση
// στον έλεγχο εκκίνησης (store lifecycle), σταματούσαν κάθε νέο deploy («Unreviewed database relation»).
// Η δημιουργία μένει μόνο για δοκιμές/μελλοντική ελεγμένη εγκατάσταση· ο δέκτης δουλεύει μόνο όταν υπάρχουν.
export async function ensureEfoodLabReceiverSchema(db){
  const [row]=await db.$queryRaw`SELECT to_regclass('"EfoodLabOrder"') IS NOT NULL AS "order",to_regclass('"EfoodWebhookAttempt"') IS NOT NULL AS "attempt"`;
  if(row?.order&&row?.attempt)return true;
  throw Object.assign(new Error("Ο δέκτης efood LAB είναι σε αναμονή: οι πίνακές του δεν έχουν δηλωθεί στον έλεγχο εκκίνησης."),{status:503,code:"EFOOD_LAB_RECEIVER_PENDING_REVIEW"});
}

export function createEfoodLabReceiverSchema(db){
  if(!schemaPromise)schemaPromise=db.$transaction(async tx=>{
    await tx.$executeRaw`SET LOCAL lock_timeout='5s'`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('myworkstation.efood-lab-receiver-schema'))`;
    await tx.$executeRaw`CREATE TABLE IF NOT EXISTS "EfoodLabOrder" (
      "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,
      "integrationId" TEXT NOT NULL REFERENCES "StoreIntegrationCredential"("id") ON DELETE CASCADE,
      "externalOrderId" TEXT NOT NULL,"displayCode" TEXT,"status" TEXT NOT NULL,"paymentType" TEXT,
      "totalCents" INTEGER,"linesJson" JSONB NOT NULL DEFAULT '[]'::jsonb,"contentHash" TEXT,"attention" TEXT,
      "lastEventId" TEXT,"receivedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE ("integrationId","externalOrderId"))`;
    await tx.$executeRaw`CREATE TABLE IF NOT EXISTS "EfoodWebhookAttempt" (
      "id" TEXT PRIMARY KEY,
      "integrationId" TEXT NOT NULL REFERENCES "StoreIntegrationCredential"("id") ON DELETE CASCADE,
      "outcome" TEXT NOT NULL,"httpStatus" INTEGER NOT NULL,"code" TEXT,"externalOrderId" TEXT,"externalStatus" TEXT,
      "receivedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
    await tx.$executeRaw`CREATE INDEX IF NOT EXISTS "EfoodWebhookAttempt_integration_received_idx" ON "EfoodWebhookAttempt" ("integrationId","receivedAt" DESC)`;
  }).catch(error=>{schemaPromise=undefined;throw error});
  return schemaPromise;
}

function orderFromRow(row){
  return row?{id:row.id,status:row.status,displayCode:row.displayCode,paymentType:row.paymentType,totalCents:row.totalCents,lines:Array.isArray(row.linesJson)?row.linesJson:[],contentHash:row.contentHash,attention:row.attention}:null;
}

export async function readEfoodLabOrder(tx,integrationId,externalOrderId){
  const [row]=await tx.$queryRaw`SELECT * FROM "EfoodLabOrder" WHERE "integrationId"=${integrationId} AND "externalOrderId"=${externalOrderId} LIMIT 1 FOR UPDATE`;
  return orderFromRow(row);
}

// Must run in the webhook transaction, after the integration row is locked.
export async function applyEfoodLabOrderEvent(tx,{integration,payload,parsed,eventId}){
  const current=await readEfoodLabOrder(tx,integration.id,parsed.externalOrderId);
  const next=nextEfoodLabOrder(current,parsed.status,buildEfoodOrderSnapshot(payload,parsed));
  if(!next)return {recorded:false,order:current};
  const lines=JSON.stringify(next.lines);
  await tx.$executeRaw`INSERT INTO "EfoodLabOrder" ("id","companyId","storeId","integrationId","externalOrderId","displayCode","status","paymentType","totalCents","linesJson","contentHash","attention","lastEventId") VALUES (${current?.id||crypto.randomUUID()},${integration.companyId},${integration.storeId},${integration.id},${parsed.externalOrderId},${next.displayCode},${next.status},${next.paymentType},${next.totalCents}::integer,${lines}::jsonb,${next.contentHash},${next.attention},${eventId}) ON CONFLICT ("integrationId","externalOrderId") DO UPDATE SET "displayCode"=EXCLUDED."displayCode","status"=EXCLUDED."status","paymentType"=EXCLUDED."paymentType","totalCents"=EXCLUDED."totalCents","linesJson"=EXCLUDED."linesJson","contentHash"=EXCLUDED."contentHash","attention"=EXCLUDED."attention","lastEventId"=EXCLUDED."lastEventId","updatedAt"=NOW()`;
  return {recorded:true,order:next};
}

export async function flagEfoodLabOrder(tx,integrationId,externalOrderId,attention){
  await tx.$executeRaw`UPDATE "EfoodLabOrder" SET "attention"=${attention},"updatedAt"=NOW() WHERE "integrationId"=${integrationId} AND "externalOrderId"=${externalOrderId}`;
}

// Every call that reaches the LAB callback leaves a trace, also when it is refused.
// Never stores the Authorization header, the payload or customer details.
export async function recordEfoodWebhookAttempt(db,{integrationId,outcome,httpStatus,code=null,externalOrderId=null,externalStatus=null}){
  await db.$executeRaw`INSERT INTO "EfoodWebhookAttempt" ("id","integrationId","outcome","httpStatus","code","externalOrderId","externalStatus") VALUES (${crypto.randomUUID()},${integrationId},${outcome},${httpStatus}::integer,${code},${externalOrderId},${externalStatus})`;
  await db.$executeRaw`DELETE FROM "EfoodWebhookAttempt" WHERE "integrationId"=${integrationId} AND "id" IN (SELECT "id" FROM "EfoodWebhookAttempt" WHERE "integrationId"=${integrationId} ORDER BY "receivedAt" DESC,"id" OFFSET ${ATTEMPTS_KEPT}::integer)`;
}

export async function listEfoodLabReceiver(db,{companyId,storeId,integrationId}){
  const [orders,attempts,mappings]=await Promise.all([
    db.$queryRaw`SELECT * FROM "EfoodLabOrder" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "integrationId"=${integrationId} ORDER BY "receivedAt" DESC LIMIT 100`,
    db.$queryRaw`SELECT "id","outcome","httpStatus","code","externalOrderId","externalStatus","receivedAt" FROM "EfoodWebhookAttempt" WHERE "integrationId"=${integrationId} ORDER BY "receivedAt" DESC LIMIT 50`,
    db.$queryRaw`SELECT m."externalProductId",m."externalSku",p."name" AS "productName" FROM "EfoodProductMapping" m JOIN "Product" p ON p."id"=m."productId" AND p."companyId"=${companyId} JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} WHERE m."integrationId"=${integrationId} AND m."status"='MATCHED'`
  ]);
  return {attempts,orders:orders.map(row=>{
    const order=orderFromRow(row);
    const lines=order.lines.map(line=>{
      const found=mappings.filter(map=>(line.externalProductId&&map.externalProductId===line.externalProductId)||(line.externalSku&&map.externalSku===line.externalSku));
      return {...line,productName:found.length===1?found[0].productName:null};
    });
    return {id:order.id,externalOrderId:row.externalOrderId,displayCode:order.displayCode,status:order.status,paymentType:order.paymentType,totalCents:order.totalCents,attention:order.attention,receivedAt:row.receivedAt,updatedAt:row.updatedAt,lines,unmatchedLines:lines.filter(line=>!line.productName).length};
  })};
}
