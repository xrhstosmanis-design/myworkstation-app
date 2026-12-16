import assert from 'node:assert/strict';
import test from 'node:test';
import {assertNetlinkPrepaymentLimits,readNetlinkLimits} from '../src/integrations/netlink/prepayment-limits.js';

const provider=(dayLimitBalance,weekLimitBalance)=>({
 limits:async()=>({data:{dayLimitBalance,weekLimitBalance}})
});
const check=(day,week)=>assertNetlinkPrepaymentLimits(provider(day,week),[10,16]);

test('blocks a checkout with insufficient daily balance alone',async()=>{
 await assert.rejects(check('25.99',100),{code:'NETLINK_LIMIT_INSUFFICIENT',message:/ημερήσιο διαθέσιμο/});
});

test('blocks a checkout with insufficient weekly balance alone',async()=>{
 await assert.rejects(check(100,'25.99'),{code:'NETLINK_LIMIT_INSUFFICIENT',message:/εβδομαδιαίο διαθέσιμο/});
});

test('accepts balances equal to the combined face value',async()=>{
 await check('26.00',26);
});

test('blocks payment when either provider balance is unavailable',async()=>{
 await assert.rejects(check(100,null),{code:'NETLINK_LIMITS_UNAVAILABLE'});
 await assert.rejects(assertNetlinkPrepaymentLimits({
  limits:async()=>{throw new Error('provider is unreachable')}
 },[16]),{code:'NETLINK_LIMITS_UNAVAILABLE'});
});

test('accepts available balances with additional decimal precision',async()=>{
 await check('26.0000',26.125);
});

test('accepts unambiguous comma decimals and rejects ambiguous grouping',async()=>{
 await check('26,00','30,5');
 await assert.rejects(check('1,000',100),{code:'NETLINK_LIMITS_UNAVAILABLE'});
});

test('does not round sub-cent available credit up to the purchase amount',async()=>{
 await assert.rejects(check('25.999',100),{code:'NETLINK_LIMIT_INSUFFICIENT'});
});


test('safe balance projection preserves conservative cents and excludes provider fields',async()=>{
 let calls=0;
 const result=await readNetlinkLimits({limits:async()=>{calls++;return {data:{dayLimitBalance:'26.129',weekLimitBalance:'-1,50',other:'PRIVATE'},token:'SECRET'}},execute:async()=>assert.fail('read must never issue')});
 assert.equal(calls,1);
 assert.deepEqual(result,{dayLimitBalanceCents:2612,weekLimitBalanceCents:-150});
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE|SECRET/);
 await assert.rejects(readNetlinkLimits(provider('1,000',100)),{code:'NETLINK_LIMITS_UNAVAILABLE'});
});
