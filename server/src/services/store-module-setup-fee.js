import crypto from "crypto";
// Εφάπαξ ενεργοποίησης module ανά κατάστημα: καταγράφεται ΜΙΑ φορά, στην πρώτη ενεργοποίηση,
// στο ελεγμένο "StoreOperatorAudit" (καμία νέα σχέση). Δεν γίνεται αυτόματη χρέωση.
export const SETUP_FEE_EVENT="STORE_MODULE_SETUP_FEE";
// 31/12/2026: η ακύρωση είναι νέα εγγραφή· η αρχική δεν σβήνεται ποτέ.
export const SETUP_FEE_CANCEL_EVENT="STORE_MODULE_SETUP_FEE_CANCELLED";
// Ποσό προς καταγραφή ή null. Module με πλάνα: μόνο ποσό που στάλθηκε ρητά, ποτέ η τιμή καταλόγου.
export function setupFeeToRecord(catalogModule,setupFee){
  if(catalogModule?.setupFeeEur===undefined)return null;
  if(catalogModule.pricingPlans)return Number(setupFee||0)>0?Number(setupFee):null;
  return setupFee??catalogModule.setupFeeEur;
}
async function auditTable(db){const [row]=await db.$queryRaw`SELECT to_regclass('"StoreOperatorAudit"')::text AS "name"`;return Boolean(row?.name)}
export async function storeSetupFees(db,storeId){
  if(!await auditTable(db))return new Map();
  const rows=await db.$queryRaw`SELECT "eventType","details","createdAt" FROM "StoreOperatorAudit" WHERE "storeId"=${storeId} AND "eventType" IN (${SETUP_FEE_EVENT},${SETUP_FEE_CANCEL_EVENT}) ORDER BY "createdAt","id"`;
  const out=new Map();
  for(const row of rows){
    const key=row.details?.moduleKey;if(!key)continue;
    if(row.eventType===SETUP_FEE_CANCEL_EVENT)out.delete(key);
    else if(!out.has(key))out.set(key,{amount:Number(row.details.amount||0),at:row.createdAt});
  }
  return out;
}
export async function recordSetupFeeOnce(tx,{store,moduleKey,amount,actorId}){
  if(!await auditTable(tx))throw Object.assign(new Error("Δεν είναι διαθέσιμο το ημερολόγιο ελέγχου για την καταγραφή του εφάπαξ. Δοκίμασε ξανά."),{status:503});
  if((await storeSetupFees(tx,store.id)).has(moduleKey))return false;
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${crypto.randomUUID()},${store.companyId},${store.id},${null},${actorId},${SETUP_FEE_EVENT},${JSON.stringify({moduleKey,amount,currency:"EUR"})}::jsonb)`;
  return true;
}
export async function cancelSetupFee(tx,{store,moduleKey,actorId}){
  const fee=(await storeSetupFees(tx,store.id)).get(moduleKey);
  if(!fee)throw Object.assign(new Error("Δεν υπάρχει καταγεγραμμένο εφάπαξ για ακύρωση."),{status:409});
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${crypto.randomUUID()},${store.companyId},${store.id},${null},${actorId},${SETUP_FEE_CANCEL_EVENT},${JSON.stringify({moduleKey,amount:fee.amount,currency:"EUR",recordedAt:new Date(fee.at).toISOString()})}::jsonb)`;
  return fee;
}
