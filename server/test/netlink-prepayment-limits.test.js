import assert from 'node:assert/strict';
import test from 'node:test';
import {assertNetlinkPrepaymentLimits} from '../src/integrations/netlink/prepayment-limits.js';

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
