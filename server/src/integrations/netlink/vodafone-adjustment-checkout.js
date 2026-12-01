import {decodePaidIntent} from './paid-intent-codec.js';
import {readNetlinkPaidConfig} from './paid-issuance-store.js';
import {readNetlinkNativeEvidence} from './paid-native-evidence.js';
import {recoveryFingerprint} from './paid-recovery.js';
import {moneyCents,netlinkPaidError} from '../../../../shared/netlink-fixed-card.mjs';
import {assertVodafoneReplacementEligible} from './vodafone-replacement.js';

export async function assertVodafoneAdjustmentCheckout(db,scope,requestId,body,items,summary){
 const reject=()=>{throw netlinkPaidError('NETLINK_REPLACEMENT_CHECKOUT_INVALID','Η είσπραξη πρέπει να αφορά αποκλειστικά τη διαφορά 1 € της πληρωμένης Vodafone.');};
 if(body.clientTransactionId!==requestId||body.paymentMethod!=='CASH'||body.operationChannel!=='COUNTER'||
    body.audience!=='NORMAL'||body.customerId||body.tableOrderId||body.onlineOrderId||body.redeemPoints||
    items.length!==1||moneyCents(summary.total)!==100||moneyCents(summary.discount)!==0)reject();
 const [stored]=await db.$queryRaw`SELECT * FROM "NetlinkTransaction" WHERE "companyId"=${scope.companyId}
  AND "storeId"=${scope.storeId} AND "requestId"=${requestId} AND "issuanceIntentEnc" IS NOT NULL FOR UPDATE`;
 const original=decodePaidIntent(stored,scope);
 if(!original)reject();
 assertVodafoneReplacementEligible(original);
 if(original.checkoutId===requestId||items[0].productId!==original.saleProductId||items[0].quantity!==1)reject();
 const config=await readNetlinkPaidConfig(db,scope);
 if(config.saleProduct.id!==original.saleProductId)reject();
 const proof=await readNetlinkNativeEvidence(db,scope,original);
 recoveryFingerprint(original,proof);
 const [sale]=await db.$queryRaw`SELECT s."reversalState",s."originalSaleId",
  EXISTS(SELECT 1 FROM "Sale" other WHERE other."companyId"=s."companyId" AND other."storeId"=s."storeId"
   AND other."originalSaleId"=s."id" AND other."clientTransactionId" IS DISTINCT FROM ${requestId}) AS "hasOtherAdjustment"
  FROM "Sale" s WHERE s."id"=${proof.sale.id} AND s."companyId"=${scope.companyId} AND s."storeId"=${scope.storeId} FOR UPDATE`;
 if(!sale||sale.reversalState||sale.originalSaleId||sale.hasOtherAdjustment)reject();
 return proof.sale.id;
}
