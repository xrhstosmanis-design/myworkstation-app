import test from 'node:test';
import assert from 'node:assert/strict';
import {VODAFONE_CASH_ADJUSTMENT_MODE,assertVodafoneCashSettlement,quoteVodafoneReplacement,readVodafoneCashSettlement} from '../src/integrations/netlink/vodafone-replacement.js';

const original={requestId:'paid-request',status:'UNKNOWN',productId:'153',amount:'15',serviceFeeAmount:'0.50',customerTotal:'15.50'};
const menu=amount=>({groups:[{products:[{id:555,title:'Vodafone',flow:'execute',amount}]}]});

test('replacement retains the paid fee and quotes exactly one euro cash',()=>{
 assert.deepEqual(quoteVodafoneReplacement(original,menu(16)),{
  requestId:'paid-request',originalProductId:'153',replacementProductId:'555',
  originalCardCents:1500,replacementCardCents:1600,existingFeeCents:50,cashDifferenceCents:100
 });
});

test('replacement stops if the original or the replacement price does not match',()=>{
 assert.throws(()=>quoteVodafoneReplacement({...original,status:'COMPLETED'},menu(16)),{code:'NETLINK_REPLACEMENT_NOT_ELIGIBLE'});
 assert.throws(()=>quoteVodafoneReplacement({...original,customerTotal:'15.00'},menu(16)),{code:'NETLINK_REPLACEMENT_NOT_ELIGIBLE'});
 assert.throws(()=>quoteVodafoneReplacement(original,menu(17)),{code:'NETLINK_REPLACEMENT_PRICE_CHANGED'});
 assert.throws(()=>quoteVodafoneReplacement(original,{groups:[]}),{code:'NETLINK_PRODUCT_UNAVAILABLE'});
});

test('catalogue lookup rejects disabled or ambiguous Vodafone replacements',()=>{
 const products=[{id:555,title:'Vodafone 16 €',flow:'execute',disabled:true}];
 assert.throws(()=>quoteVodafoneReplacement(original,{groups:[{products}]}),{code:'NETLINK_PRODUCT_UNAVAILABLE'});
 const duplicatePrices=[...menu(16).groups[0].products,...menu(17).groups[0].products];
 assert.throws(()=>quoteVodafoneReplacement(original,{groups:[{products:duplicatePrices}]}),{code:'NETLINK_PRICE_AMBIGUOUS'});
});

test('replacement cash settlement must link a completed fiscal euro to the original sale',()=>{
 const scope={companyId:'company',storeId:'store'};
 const original={saleId:'paid-sale',requestId:'old-card',saleProductId:'card-value'};
 const adjustment={...scope,id:'cash-adjustment',originalSaleId:original.saleId,transactionMode:VODAFONE_CASH_ADJUSTMENT_MODE,status:'COMPLETED',fiscalStatus:'ISSUED',total:'1.00'};
 const payments=[{method:'CASH',amount:'1.00'}];
 const cashEntry={...scope,sessionId:'shift',type:'SALE_CASH',description:'POS πώληση cash-adjustment · ΜΕΤΡΗΤΑ',amount:'1.00'};
 const checkoutJson={items:[{overrideReason:'VODAFONE_CASH_ADJUSTMENT:old-card'}],resolvedItems:[{productId:'card-value',quantity:1,lineTotal:1}]};
 const fiscalCommit={status:'SALE_COMMITTED',paymentMethod:'CASH',total:'1.00',checkoutJson};
 const proof={scope,original,adjustment,payments,cashEntries:[cashEntry],fiscalCommits:[fiscalCommit]};
 assert.throws(()=>assertVodafoneCashSettlement({...proof,fiscalCommits:[]}),{code:'NETLINK_REPLACEMENT_CASH_REQUIRED'});
 assert.doesNotThrow(()=>assertVodafoneCashSettlement(proof));
 for(const total of [5,6,10]){
  const basket={items:[...checkoutJson.items,{}],resolvedItems:[...checkoutJson.resolvedItems,{productId:'other',quantity:1,lineTotal:total-1}]};
  const combined={...proof,adjustment:{...adjustment,total},payments:[{method:'CASH',amount:total}],
   cashEntries:[{...cashEntry,amount:total}],fiscalCommits:[{...fiscalCommit,total,checkoutJson:basket}]};
  assert.doesNotThrow(()=>assertVodafoneCashSettlement(combined));
  assert.throws(()=>assertVodafoneCashSettlement({...combined,fiscalCommits:[{...fiscalCommit,total,checkoutJson:{...basket,items:[{},{}]}}]}),{code:'NETLINK_REPLACEMENT_CASH_REQUIRED'});
 }

 for(const change of [{storeId:'other'},{originalSaleId:'other'},{fiscalStatus:'NON_FISCAL'},{transactionMode:'EXCHANGE'},{total:'16.50'}]){
  assert.throws(()=>assertVodafoneCashSettlement({...proof,adjustment:{...adjustment,...change}}),{code:'NETLINK_REPLACEMENT_CASH_REQUIRED'});
 }
 assert.throws(()=>assertVodafoneCashSettlement({...proof,payments:[{method:'CARD',amount:1}]}),{code:'NETLINK_REPLACEMENT_CASH_REQUIRED'});
 for(const cashEntries of [[],[cashEntry,cashEntry],[{...cashEntry,storeId:'other'}],[{...cashEntry,description:'Other sale'}],[{...cashEntry,amount:2}]]){
  assert.throws(()=>assertVodafoneCashSettlement({...proof,cashEntries}),{code:'NETLINK_REPLACEMENT_CASH_REQUIRED'});
 }
});

test('settlement lookup returns the linked cashier shift only for a unique adjustment',async()=>{
 const scope={companyId:'company',storeId:'store'};
 const original={saleId:'paid-sale',requestId:'old-card',saleProductId:'card-value'};
 const adjustment={...scope,id:'cash-adjustment',originalSaleId:original.saleId,transactionMode:VODAFONE_CASH_ADJUSTMENT_MODE,status:'COMPLETED',fiscalStatus:'ISSUED',total:'1.00'};
 const payment={method:'CASH',amount:'1.00'};
 const movement={...scope,sessionId:'shift',type:'SALE_CASH',description:'POS πώληση cash-adjustment · ΜΕΤΡΗΤΑ',amount:'1.00'};
 function db(adjustments,cashEntries){
  return {$queryRaw:async(strings,...values)=>{
   const sql=strings.join('?');
   if(sql.includes('FROM "Sale"')){
    assert.deepEqual(values,['paid-sale',VODAFONE_CASH_ADJUSTMENT_MODE,'company','store','paid-sale','old-card','old-card']);
    assert.match(sql,/vodafoneReplacementRequestId/);
    return adjustments;
   }
   if(sql.includes('FROM "Payment"')){
    assert.deepEqual(values,['cash-adjustment']);
    return [payment];
   }
   if(sql.includes('FROM "RbsCapDriverV1Request"')){
    assert.deepEqual(values,['company','store','cash-adjustment']);
    return [{status:'SALE_COMMITTED',paymentMethod:'CASH',total:'1.00',
     checkoutJson:{items:[{overrideReason:'VODAFONE_CASH_ADJUSTMENT:old-card'}],resolvedItems:[{productId:'card-value',quantity:1,lineTotal:1}]}}];
   }
   assert.match(sql,/JOIN "CashShiftSession"/);
   assert.deepEqual(values,['company','store',movement.description]);
   return cashEntries;
  }};
 }
 assert.deepEqual(await readVodafoneCashSettlement(db([adjustment],[movement]),scope,original),{saleId:'cash-adjustment',shiftId:'shift'});
 assert.equal(await readVodafoneCashSettlement(db([adjustment,adjustment],[movement]),scope,original),null);
 await assert.rejects(readVodafoneCashSettlement(db([adjustment],[]),scope,original),{code:'NETLINK_REPLACEMENT_CASH_REQUIRED'});
});
