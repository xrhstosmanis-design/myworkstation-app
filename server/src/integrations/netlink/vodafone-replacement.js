import {fixedCardFromMenu,moneyCents,netlinkPaidError} from '../../../../shared/netlink-fixed-card.mjs';

export const VODAFONE_CASH_ADJUSTMENT_MODE='NETLINK_VODAFONE_CASH_ADJUSTMENT';

export function assertVodafoneReplacementEligible(original){
 if(original.status!=='UNKNOWN'||String(original.productId)!=='153'||
    moneyCents(original.amount)!==1500||moneyCents(original.serviceFeeAmount)!==50||
    moneyCents(original.customerTotal)!==1550){
  throw netlinkPaidError('NETLINK_REPLACEMENT_NOT_ELIGIBLE','Η συναλλαγή δεν είναι εκκρεμής Vodafone 15 €.');
 }
}

export function quoteVodafoneReplacement(original,menu){
 assertVodafoneReplacementEligible(original);
 const replacement=fixedCardFromMenu(menu,'555');
 if(replacement.amountCents!==1600){
  throw netlinkPaidError('NETLINK_REPLACEMENT_PRICE_CHANGED','Η αξία της κάρτας αντικατάστασης δεν είναι 16 €.');
 }
 const originalCardCents=moneyCents(original.amount);
 return {
  requestId:original.requestId,
  originalProductId:'153',
  replacementProductId:replacement.productId,
  originalCardCents,
  replacementCardCents:replacement.amountCents,
  existingFeeCents:moneyCents(original.serviceFeeAmount),
  cashDifferenceCents:replacement.amountCents-originalCardCents
 };
}

export function hasVodafoneDifferenceLine(original,checkoutItems,resolvedItems){
 if(!Array.isArray(checkoutItems)||!Array.isArray(resolvedItems)||checkoutItems.length!==resolvedItems.length)return false;
 const marker=`VODAFONE_CASH_ADJUSTMENT:${original.requestId}`;
 const indexes=checkoutItems.flatMap((item,index)=>item.overrideReason===marker?[index]:[]);
 if(indexes.length!==1)return false;
 const line=resolvedItems[indexes[0]];
 return line?.productId===original.saleProductId&&Number(line.quantity)===1&&moneyCents(line.lineTotal)===100;
}

export function assertVodafoneCashSettlement({scope,original,adjustment,payments,cashEntries,fiscalCommits}){
 const [cashEntry]=cashEntries??[];
 const [fiscalCommit]=fiscalCommits??[];
 const totalCents=adjustment?moneyCents(adjustment.total):0;
 const valid=adjustment?.companyId===scope.companyId&&adjustment?.storeId===scope.storeId&&
  adjustment.originalSaleId===original.saleId&&adjustment.id!==original.saleId&&
  adjustment.transactionMode===VODAFONE_CASH_ADJUSTMENT_MODE&&
  adjustment.status==='COMPLETED'&&adjustment.fiscalStatus==='ISSUED'&&
  totalCents>=100&&payments?.length===1&&
  fiscalCommits?.length===1&&fiscalCommit.status==='SALE_COMMITTED'&&fiscalCommit.paymentMethod==='CASH'&&
  moneyCents(fiscalCommit.total)===totalCents&&
  hasVodafoneDifferenceLine(original,fiscalCommit.checkoutJson?.items,fiscalCommit.checkoutJson?.resolvedItems)&&
  payments[0].method==='CASH'&&moneyCents(payments[0].amount)===totalCents&&
  cashEntries?.length===1&&cashEntry.companyId===scope.companyId&&cashEntry.storeId===scope.storeId&&
  cashEntry.sessionId&&cashEntry.type==='SALE_CASH'&&
  cashEntry.description===`POS πώληση ${adjustment.id} · ΜΕΤΡΗΤΑ`&&moneyCents(cashEntry.amount)===totalCents;
 if(!valid)throw netlinkPaidError('NETLINK_REPLACEMENT_CASH_REQUIRED','Απαιτείται καταχωρισμένη είσπραξη 1 € μετρητών με απόδειξη, συνδεδεμένη με την αρχική πώληση.');
}

export async function readVodafoneCashSettlement(db,scope,original){
 if(!original.saleId)return null;
 const adjustments=await db.$queryRaw`SELECT s."id",s."companyId",s."storeId",
  COALESCE(s."originalSaleId",${original.saleId}) AS "originalSaleId",
  CASE WHEN s."originalSaleId" IS NULL THEN ${VODAFONE_CASH_ADJUSTMENT_MODE} ELSE s."transactionMode" END AS "transactionMode",
  s."status",s."fiscalStatus",s."total"
  FROM "Sale" s WHERE s."companyId"=${scope.companyId} AND s."storeId"=${scope.storeId}
  AND s."status"='COMPLETED' AND COALESCE(s."reversalState",'')=''
  AND (s."originalSaleId"=${original.saleId} OR (s."originalSaleId" IS NULL AND s."transactionMode"='NORMAL'
   AND s."clientTransactionId"=${original.requestId} AND EXISTS(
    SELECT 1 FROM "RbsCapDriverV1Request" r WHERE r."saleId"=s."id" AND r."storeId"=s."storeId"
    AND r."companyId"=s."companyId" AND r."clientTransactionId"=s."clientTransactionId"
    AND r."status"='SALE_COMMITTED' AND r."checkoutJson"->>'vodafoneReplacementRequestId'=${original.requestId})))
  LIMIT 2`;
 if(adjustments.length!==1)return null;
 const [adjustment]=adjustments;
 const [payments,cashEntries,fiscalCommits]=await Promise.all([
  db.$queryRaw`SELECT "method","amount" FROM "Payment" WHERE "saleId"=${adjustment.id}`,
  db.$queryRaw`SELECT t."companyId",t."storeId",t."sessionId",t."type",t."description",t."amount"
   FROM "StoreTransaction" t JOIN "CashShiftSession" shift
   ON shift."id"=t."sessionId" AND shift."companyId"=t."companyId" AND shift."storeId"=t."storeId"
   WHERE t."companyId"=${scope.companyId} AND t."storeId"=${scope.storeId} AND t."type"='SALE_CASH'
   AND t."description"=${`POS πώληση ${adjustment.id} · ΜΕΤΡΗΤΑ`} LIMIT 2`,
  db.$queryRaw`SELECT r."status",r."paymentMethod",r."total",r."checkoutJson" FROM "RbsCapDriverV1Request" r
   JOIN "Sale" s ON s."id"=r."saleId" AND s."companyId"=r."companyId" AND s."storeId"=r."storeId"
   AND s."clientTransactionId"=r."clientTransactionId"
   WHERE r."companyId"=${scope.companyId} AND r."storeId"=${scope.storeId} AND r."saleId"=${adjustment.id}
   AND r."status"='SALE_COMMITTED' LIMIT 2`
 ]);
 assertVodafoneCashSettlement({scope,original,adjustment,payments,cashEntries,fiscalCommits});
 return {saleId:adjustment.id,shiftId:cashEntries[0].sessionId};
}
