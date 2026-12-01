import {randomUUID} from 'node:crypto';
import {encryptStoreIntegrationValue} from '../store-integration-crypto.js';
import {decodePaidIntent} from './paid-intent-codec.js';
import {executeClaimedNetlink,netlinkPaidError} from './paid-issuance-contract.js';
import {nextNetlinkProviderRequestId} from './provider-request-id.js';
import {readNetlinkNativeEvidence} from './paid-native-evidence.js';
import {recoveryFingerprint} from './paid-recovery.js';
import {assertVodafoneReplacementEligible,quoteVodafoneReplacement,readVodafoneCashSettlement} from './vodafone-replacement.js';

const flow='VODAFONE_CASH_REPLACEMENT';
const unavailable=()=>netlinkPaidError('NETLINK_REPLACEMENT_NOT_ELIGIBLE','Η πληρωμένη Vodafone χρειάζεται έλεγχο πριν από την αντικατάσταση.');

export async function issueVodafoneReplacement({db,scope,originalId,actor,provider}){
 const menu=await provider.menu();
 const claim=await db.$transaction(async tx=>{
  const [stored]=await tx.$queryRaw`SELECT * FROM "NetlinkTransaction" WHERE "companyId"=${scope.companyId}
   AND "storeId"=${scope.storeId} AND "requestId"=${originalId} FOR UPDATE`;
  const original=decodePaidIntent(stored,scope);
  if(!original)throw unavailable();
  const settlement=await readVodafoneCashSettlement(tx,scope,original);
  if(!settlement)throw netlinkPaidError('NETLINK_REPLACEMENT_CASH_REQUIRED','Το 1 € μετρητά δεν έχει ακόμη καταχωριστεί.');
  const requestId=settlement.saleId;
  const [existing]=await tx.$queryRaw`SELECT "status","flow" FROM "NetlinkTransaction" WHERE "companyId"=${scope.companyId}
   AND "storeId"=${scope.storeId} AND "requestId"=${requestId}`;
  if(existing){
   if(existing.flow!==flow)throw unavailable();
   return {requestId,status:existing.status,idempotentReplay:true};
  }
  assertVodafoneReplacementEligible(original);
  recoveryFingerprint(original,await readNetlinkNativeEvidence(tx,scope,original));
  const quote=quoteVodafoneReplacement(original,menu);
  const providerRequestId=await nextNetlinkProviderRequestId(tx);
  const intent={...scope,version:1,requestId,providerRequestId,checkoutId:originalId,
   productId:quote.replacementProductId,title:'Vodafone 16 €',amount:16,
   saleProductId:original.saleProductId,serviceFeeProductId:original.serviceFeeProductId,originalRequestId:originalId};
  await tx.$executeRaw`INSERT INTO "NetlinkTransaction" ("id","companyId","storeId","saleId","requestId","checkoutId",
    "productId","flow","status","amount","serviceFeeAmount","customerTotal","paymentMethod","operatorId",
    "operatorName","providerDispatchedAt","issuanceIntentEnc")
   VALUES (${randomUUID()},${scope.companyId},${scope.storeId},${requestId},${requestId},${originalId},
    ${intent.productId},${flow},'EXECUTING',16,0.50,16.50,'CASH',${actor.id},${actor.fullName??null},NOW(),${encryptStoreIntegrationValue(intent)})`;
  return {requestId,intent};
 },{maxWait:5000,timeout:20000});
 if(!claim.intent)return claim;
 const {requestId,intent}=claim;
 const repository={
  async uncertain(scope,id,code){
   await db.$executeRaw`UPDATE "NetlinkTransaction" SET "status"='UNKNOWN',"errorCode"=${code},"updatedAt"=NOW()
    WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "requestId"=${id} AND "flow"=${flow} AND "status"='EXECUTING'`;
  },
  async review(scope,id,encrypted){
   await db.$executeRaw`UPDATE "NetlinkTransaction" SET "status"='AMOUNT_REVIEW',"issuanceResultEnc"=${encrypted},"updatedAt"=NOW()
    WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "requestId"=${id} AND "flow"=${flow} AND "status"='EXECUTING'`;
  },
  async complete(scope,id,{encrypted,providerTransactionId,reference}){
   await db.$transaction(async tx=>{
    const replaced=await tx.$executeRaw`UPDATE "NetlinkTransaction" SET "status"='REPLACED',"updatedAt"=NOW()
     WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "requestId"=${originalId} AND "status"='UNKNOWN'`;
    if(Number(replaced)!==1)throw unavailable();
    const completed=await tx.$executeRaw`UPDATE "NetlinkTransaction" SET "status"='COMPLETED',"completedAt"=NOW(),"updatedAt"=NOW(),
     "issuanceResultEnc"=${encrypted},"providerTransactionId"=${providerTransactionId},"providerReference"=${reference},"commissionAmount"=0.16
     WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "requestId"=${id} AND "flow"=${flow} AND "status"='EXECUTING'`;
    if(Number(completed)!==1)throw unavailable();
   });
  }
 };
 return executeClaimedNetlink({repository,scope,requestId,intent,paid:{cardCents:1600},provider,
  encryptResult:async result=>encryptStoreIntegrationValue({...scope,requestId,result})});
}
