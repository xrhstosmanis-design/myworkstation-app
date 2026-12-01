import test from 'node:test';
import assert from 'node:assert/strict';
import {quoteVodafoneReplacement} from '../src/integrations/netlink/vodafone-replacement.js';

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
