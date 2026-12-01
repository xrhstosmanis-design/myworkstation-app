import test from 'node:test';
import assert from 'node:assert/strict';
import {slowStockFilters,slowStockRows,readSlowStockReport,slowStockHash} from '../src/services/slow-stock-report.js';
import {readMonthlySlowStockSupplement,validateSlowStockMonthly} from '../src/services/slow-stock-monthly.js';
import {previousClosedMonth,slowStockText,slowStockPrintHtml,slowStockRequestCapability} from '../../shared/slow-stock-report.mjs';
import {staffRequestCapability,validStaffCapabilities} from '../../shared/backoffice-staff.mjs';
import {allowedFinancialModes} from '../../shared/financial-consumption.mjs';
const row=(productId,stock=6,sold=0,returned=0)=>({productId,name:'<script>alert(1)</script>',sku:productId,unit:'PIECE',stock,sold,returned,invalid:false});
test('closed calendar months, real dates, leap years, Athens DST and bounded thresholds',()=>{
 assert.deepEqual(previousClosedMonth('2026-01-02'),{from:'2025-12-01',to:'2025-12-31'});
 assert.deepEqual(previousClosedMonth('2024-03-01'),{from:'2024-02-01',to:'2024-02-29'});
 const f=slowStockFilters({from:'2026-03-01',to:'2026-03-31',maxSold:0});assert.equal(f.start.toISOString(),'2026-02-28T22:00:00.000Z');assert.equal(f.end.toISOString(),'2026-03-31T21:00:00.000Z');
 for(const q of [{from:'2026-02-30',to:'2026-03-02'},{from:'2026-03-01',to:'2026-02-28'},{from:'2024-01-01',to:'2026-01-01'},{maxSold:-1},{maxSold:'Infinity'},{maxSold:''},{search:['x']}])assert.throws(()=>slowStockFilters({from:'2026-11-01',to:'2026-11-30',...q}));
});
test('stock is strictly above five; gross sales threshold keeps returns separate; unknowns never become zero',()=>{
 const raw=[row('five',5),row('zero'),row('two',20,2),row('three',20,3,3),row('returns',20,0,9),{...row('missing'),stock:null},{...row('unit'),unit:'BOX'},{...row('invalid'),invalid:true}];
 const result=slowStockRows(raw,2);assert.deepEqual(result.rows.map(r=>r.productId),['zero','two','returns']);assert.equal(result.excluded,3);assert.equal(result.rows[2].net,-9);
 assert.deepEqual(slowStockRows(raw,0).rows.map(r=>r.productId),['zero','returns']);assert.throws(()=>slowStockRows([row('a'),row('a')],2));assert.throws(()=>slowStockRows(Array(10001).fill(row('p')),2));
});
test('canonical reader uses selected tenant, active tracked stock and bounded calendar SQL with no writer',async()=>{
 const filters=slowStockFilters({from:'2026-11-01',to:'2026-11-30',search:'%quoted',maxSold:2});let calls=0;
 const db={$queryRaw:async(strings,...values)=>{calls++;assert.ok(values.includes('company'));assert.ok(values.includes('store'));assert.ok(values.includes('%quoted'));assert.match(strings.join('?'),/s\."source" IN \('POS','POS_REVERSAL'\)/);assert.match(strings.join('?'),/sp\."currentStock">5/);assert.match(strings.join('?'),/LIMIT 10001/);return [row('p')];}};
 const report=await readSlowStockReport(db,{companyId:'company',storeId:'store',filters,now:new Date('2026-12-01T06:00:00Z')});assert.equal(calls,1);assert.equal(report.rows.length,1);await assert.rejects(readSlowStockReport(db,{companyId:'company',storeId:'store',filters,now:new Date('2026-10-01')}));assert.equal(report.stockBasis,'CURRENT_SNAPSHOT');assert.equal(slowStockHash(report),slowStockHash({...report,asOf:'later',canEmail:false}));assert.notEqual(slowStockHash(report),slowStockHash({...report,maxSold:3}));
});
test('monthly source distinguishes unavailable, unlicensed and actual zero; immutable scope/fingerprint',async()=>{
 const scope={companyId:'c',storeId:'s',fromDay:'2026-11-01',toDay:'2026-11-30',now:new Date('2026-12-01T06:00:00Z')};let reads=0;
 const reader=async()=>{reads++;return {companyId:'c',storeId:'s',from:scope.fromDay,to:scope.toDay,maxSold:2,asOf:scope.now.toISOString(),rows:[]}};
 const disabled=await readMonthlySlowStockSupplement({},scope,reader,async()=>false);assert.equal(reads,0);assert.match(disabled.text,/δεν είναι ενεργή/);
 const changingClock=async(_db,args)=>({...await reader(),asOf:args.now.toISOString()});
 const once=await readMonthlySlowStockSupplement({},scope,changingClock,async()=>true),later=await readMonthlySlowStockSupplement({},{...scope,now:new Date('2026-12-01T06:00:10Z')},changingClock,async()=>true);assert.equal(once.fingerprint,later.fingerprint,'clock changes alone cannot invalidate a frozen monthly delivery');
 const empty=await readMonthlySlowStockSupplement({},scope,reader,async()=>true);assert.match(empty.text,/Είδη: 0/);
 const failed=await readMonthlySlowStockSupplement({},scope,async()=>{throw Error('offline')},async()=>true);assert.match(failed.text,/δεν ήταν διαθέσιμη/);assert.doesNotMatch(failed.text,/Είδη: 0/);
 assert.throws(()=>validateSlowStockMonthly({...empty,text:empty.text+'tampered'},scope));assert.throws(()=>validateSlowStockMonthly(empty,{...scope,storeId:'foreign'}));
});
test('financial access and full print preserve selected filters and escape all item text',()=>{
 assert.ok(validStaffCapabilities(['financial-slow-stock.read','financial-slow-stock.email']));assert.equal(staffRequestCapability('GET','/api/commerce/sales/financial-reports/slow-stock'),'financial-slow-stock.read');assert.equal(staffRequestCapability('POST','/api/commerce/sales/financial-reports/slow-stock/email'),'financial-slow-stock.email');
 assert.equal(slowStockRequestCapability('GET','/api/commerce/sales/financial-reports/slow-stock'),'financial-slow-stock.read');assert.equal(slowStockRequestCapability('POST','/api/commerce/sales/financial-reports/slow-stock/email'),'financial-slow-stock.email');assert.equal(slowStockRequestCapability('DELETE','/api/commerce/sales/financial-reports/slow-stock'),null);
 assert.ok(allowedFinancialModes(['financial-slow-stock.read']).includes('slow-stock'));assert.ok(!allowedFinancialModes(['financial-slow-stock.email']).includes('slow-stock'));
 const report={storeName:'A & B',from:'2026-11-01',to:'2026-11-30',asOf:'2026-12-01T06:00:00Z',maxSold:2,rows:Array.from({length:101},(_,i)=>({...row('P'+i),net:0}))};
 const html=slowStockPrintHtml(report);assert.match(html,/P100/);assert.doesNotMatch(html,/<script>/);assert.match(html,/&lt;script&gt;/);assert.match(slowStockText(report),/Δεν είναι απόθεμα τέλους/);
});
