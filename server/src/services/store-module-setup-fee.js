import crypto from "crypto";
// Εφάπαξ ενεργοποίησης module ανά κατάστημα: καταγράφεται ΜΙΑ φορά, στην πρώτη ενεργοποίηση,
// στο ελεγμένο "StoreOperatorAudit" (καμία νέα σχέση). Δεν γίνεται αυτόματη χρέωση.
export const SETUP_FEE_EVENT="STORE_MODULE_SETUP_FEE";
// Ποσό προς καταγραφή ή null. Module με πλάνα: μόνο ποσό που στάλθηκε ρητά, ποτέ η τιμή καταλόγου.
export function setupFeeToRecord(catalogModule,setupFee){
  if(catalogModule?.setupFeeEur===undefined)return null;
  if(catalogModule.pricingPlans)return Number(setupFee||0)>0?Number(setupFee):null;
  return setupFee??catalogModule.setupFeeEur;
}
async function auditTable(db){const [row]=await db.$queryRaw`SELECT to_regclass('"StoreOperatorAudit"')::text AS "name"`;return Boolean(row?.name)}
export async function storeSetupFees(db,storeId){
  if(!await auditTable(db))return new Map();
  const rows=await db.$queryRaw`SELECT "details","createdAt" FROM "StoreOperatorAudit" WHERE "storeId"=${storeId} AND "eventType"=${SETUP_FEE_EVENT} ORDER BY "createdAt"`;
  const out=new Map();
  for(const row of rows){const key=row.details?.moduleKey;if(key&&!out.has(key))out.set(key,{amount:Number(row.details.amount||0),at:row.createdAt})}
  return out;
}
export async function recordSetupFeeOnce(tx,{store,moduleKey,amount,actorId}){
  if(!await auditTable(tx))throw Object.assign(new Error("Δεν είναι διαθέσιμο το ημερολόγιο ελέγχου για την καταγραφή του εφάπαξ. Δοκίμασε ξανά."),{status:503});
  const [prior]=await tx.$queryRaw`SELECT 1 FROM "StoreOperatorAudit" WHERE "storeId"=${store.id} AND "eventType"=${SETUP_FEE_EVENT} AND "details"->>'moduleKey'=${moduleKey} LIMIT 1`;
  if(prior)return false;
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${crypto.randomUUID()},${store.companyId},${store.id},${null},${actorId},${SETUP_FEE_EVENT},${JSON.stringify({moduleKey,amount,currency:"EUR"})}::jsonb)`;
  return true;
}

