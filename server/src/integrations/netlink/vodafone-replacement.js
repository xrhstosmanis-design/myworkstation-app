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
