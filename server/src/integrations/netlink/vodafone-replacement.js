import {fixedCardFromMenu,moneyCents,netlinkPaidError} from '../../../../shared/netlink-fixed-card.mjs';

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

export function assertVodafoneCashSettlement({scope,original,adjustment,payments,cashEntries}){
 const [cashEntry]=cashEntries??[];
 const valid=adjustment?.companyId===scope.companyId&&adjustment?.storeId===scope.storeId&&
  adjustment.originalSaleId===original.saleId&&adjustment.id!==original.saleId&&
  adjustment.status==='COMPLETED'&&adjustment.fiscalStatus==='ISSUED'&&
  moneyCents(adjustment.total)===100&&payments?.length===1&&
  payments[0].method==='CASH'&&moneyCents(payments[0].amount)===100&&
  cashEntries?.length===1&&cashEntry.companyId===scope.companyId&&cashEntry.storeId===scope.storeId&&
  cashEntry.sessionId&&cashEntry.type==='SALE_CASH'&&
  cashEntry.description===`POS πώληση ${adjustment.id} · ΜΕΤΡΗΤΑ`&&moneyCents(cashEntry.amount)===100;
 if(!valid)throw netlinkPaidError('NETLINK_REPLACEMENT_CASH_REQUIRED','Απαιτείται καταχωρισμένη είσπραξη 1 € μετρητών με απόδειξη, συνδεδεμένη με την αρχική πώληση.');
}

export async function readVodafoneCashSettlement(db,scope,original){
 if(!original.saleId)return null;
 const adjustments=await db.$queryRaw`SELECT s."id",s."companyId",s."storeId",
  to_jsonb(s)->>'originalSaleId' AS "originalSaleId",s."status",s."fiscalStatus",s."total"
  FROM "Sale" s WHERE s."companyId"=${scope.companyId} AND s."storeId"=${scope.storeId}
  AND to_jsonb(s)->>'originalSaleId'=${original.saleId} AND s."status"='COMPLETED'
  LIMIT 2`;
 if(adjustments.length!==1)return null;
 const [adjustment]=adjustments;
 const [payments,cashEntries]=await Promise.all([
  db.$queryRaw`SELECT "method","amount" FROM "Payment" WHERE "saleId"=${adjustment.id}`,
  db.$queryRaw`SELECT t."companyId",t."storeId",t."sessionId",t."type",t."description",t."amount"
   FROM "StoreTransaction" t JOIN "CashShiftSession" shift
   ON shift."id"=t."sessionId" AND shift."companyId"=t."companyId" AND shift."storeId"=t."storeId"
   WHERE t."companyId"=${scope.companyId} AND t."storeId"=${scope.storeId} AND t."type"='SALE_CASH'
   AND t."description"=${`POS πώληση ${adjustment.id} · ΜΕΤΡΗΤΑ`} LIMIT 2`
 ]);
 assertVodafoneCashSettlement({scope,original,adjustment,payments,cashEntries});
 return {saleId:adjustment.id,shiftId:cashEntries[0].sessionId};
}
