import {randomUUID} from 'node:crypto';
import {encryptStoreIntegrationValue,decryptStoreIntegrationValue} from '../store-integration-crypto.js';

const EVENT='NETLINK_PREPAYMENT_LIMIT_CHECK';
export const CARD_PROOF_MAX_AGE_MS=120_000;
export const CASH_PROOF_MAX_AGE_MS=30*60_000;
const sorted=ids=>[...ids].sort();
function binding(scope,{checkoutId,requestIds,actorId}){
 return {kind:EVENT,companyId:scope.companyId,storeId:scope.storeId,checkoutId,requestIds:sorted(requestIds),actorId};
}
function valid(value,expected,now,maxAgeMs){
 return value?.kind===EVENT&&value.allowed===true&&Object.entries(expected).every(([key,want])=>key==='requestIds'?JSON.stringify(value[key])===JSON.stringify(want):value[key]===want)&&Number.isSafeInteger(value.checkedAt)&&now>=value.checkedAt&&now-value.checkedAt<=maxAgeMs;
}
// Called only after the server has validated the whole basket against both provider limits.
export async function recordNetlinkPrepaymentProof(db,scope,input,now=Date.now(),allowed=true){
 const context=binding(scope,input);
 const details={checkoutId:context.checkoutId,requestIds:context.requestIds,checkedAt:now,allowed,proof:encryptStoreIntegrationValue({...context,checkedAt:now,allowed})};
 await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${randomUUID()},${scope.companyId},${scope.storeId},${input.operatorId||input.actorId},${input.actorId},${EVENT},${JSON.stringify(details)}::jsonb)`;
}
// Staged activation: collect genuine proofs first; enforce only after isolated acceptance and coordinated rollout.
export async function assertNetlinkPrepaymentProof(db,scope,input,{maxAgeMs=CARD_PROOF_MAX_AGE_MS,now=Date.now(),required=process.env.NETLINK_REQUIRE_PREPAYMENT_PROOF==='true'}={}){
 if(!required||!input.requestIds.length)return;
 const context=binding(scope,input);
 const rows=await db.$queryRaw`SELECT "details" FROM "StoreOperatorAudit" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "actorId"=${input.actorId} AND "eventType"=${EVENT} AND "details"->>'checkoutId'=${input.checkoutId} AND "details"->'requestIds'=${JSON.stringify(context.requestIds)}::jsonb ORDER BY "details"->>'checkedAt' DESC, CASE WHEN "details"->>'allowed'='false' THEN 0 ELSE 1 END LIMIT 1`;
 try{
  if(valid(decryptStoreIntegrationValue(rows[0]?.details?.proof),context,now,maxAgeMs))return;
 }catch{/* malformed or untrusted proof fails closed */}
 throw Object.assign(new Error('Δεν υπάρχει έγκυρος έλεγχος ορίων Netlink για αυτό το καλάθι. Μην εισπράξεις ξανά· ζήτησε υπεύθυνο αν έχει ήδη πληρωθεί.'),{status:409,code:'NETLINK_PREPAYMENT_PROOF_REQUIRED'});
}
