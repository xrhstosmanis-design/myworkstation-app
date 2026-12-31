import test from 'node:test';
import assert from 'node:assert/strict';
import {dayStart,extraPerSecond,holidayName,holidayPay,holidaySeconds,orthodoxEaster,publicHolidays} from '../src/workforce-holidays.js';
import {withPayChange} from '../src/workforce-pay-timeline.js';
const H=3600,at=value=>new Date(value);

test('the nine mandatory holidays come from the calendar, Easter included',()=>{
  assert.deepEqual([2024,2025,2026,2027,2028,2029,2030].map(orthodoxEaster),['2024-05-05','2025-04-20','2026-04-12','2027-05-02','2028-04-16','2029-04-08','2030-04-28']);
  assert.deepEqual([...publicHolidays(2027).keys()],['2027-01-01','2027-01-06','2027-03-25','2027-05-01','2027-05-03','2027-08-15','2027-10-28','2027-12-25','2027-12-26']);
  assert.equal(publicHolidays(2027,{'2027-05-01':'2027-05-04'}).get('2027-05-04'),'Πρωτομαγιά','a ministerial move');
  assert.equal(holidayName('2026-12-25'),'Χριστούγεννα');assert.equal(holidayName('2026-12-24'),null);
  assert.equal(holidayName('2026-10-28'),null,'months before the rule keep their amounts');
});

test('hours count from Greek midnight to midnight, in winter and summer',()=>{
  assert.equal(new Date(dayStart('2026-12-25')).toISOString(),'2026-12-24T22:00:00.000Z');
  assert.equal(new Date(dayStart('2027-08-15')).toISOString(),'2027-08-14T21:00:00.000Z');
  assert.equal(new Date(dayStart('2027-03-28')).toISOString(),'2027-03-27T22:00:00.000Z');assert.equal(new Date(dayStart('2027-03-29')).toISOString(),'2027-03-28T21:00:00.000Z');
  assert.deepEqual(holidaySeconds(at('2026-12-24T20:00:00Z'),8*H).map(row=>[row.day,row.seconds/H]),[['2026-12-25',6]]);
  assert.deepEqual(holidaySeconds(at('2026-12-25T16:00:00Z'),12*H).map(row=>[row.day,row.seconds/H]),[['2026-12-25',6],['2026-12-26',6]]);
  assert.deepEqual(holidaySeconds(at('2026-12-31T21:00:00Z'),8*H).map(row=>[row.day,row.seconds/H]),[['2027-01-01',7]]);
  assert.deepEqual(holidaySeconds(at('2026-12-23T06:00:00Z'),8*H),[]);assert.deepEqual(holidaySeconds(at('2026-12-25T06:00:00Z'),0),[]);
});

test('the extra is one more time the pay of those hours, with the wage of that day',()=>{
  const day=(name,hours)=>new Map([[name,{day:name,name:'Αργία',seconds:hours*H}]]);
  assert.equal(holidayPay(day('2026-12-25',8),[{from:null,paymentType:'DAILY',amount:50}]).amount,50);
  assert.equal(holidayPay(day('2026-12-25',4),[{from:null,paymentType:'HOURLY',amount:6}]).amount,24);
  assert.equal(holidayPay(day('2026-12-25',12),[{from:null,paymentType:'FIXED_MONTHLY',amount:782,dayValue:60}]).amount,90);
  const wage={from:null,paymentType:'FIXED_MONTHLY',amount:782};
  assert.equal(holidayPay(day('2026-12-25',8),[wage]).amount,35.32,'wage over a 5x8 month');
  assert.equal(holidayPay(day('2026-12-25',8),[{from:null,paymentType:'DAILY',amount:40},{from:'2026-12-26',paymentType:'DAILY',amount:50}]).amount,40);
  assert.equal(holidayPay(new Map(),[wage]),null);assert.equal(extraPerSecond(undefined,'2026-12-25'),0);
});

test('the holiday value stays with the wage and never splits a month',()=>{
  const wage={from:null,paymentType:'FIXED_MONTHLY',amount:782},set=withPayChange([wage],{from:'2026-12-01',paymentType:'FIXED_MONTHLY',amount:782,dayValue:60});
  assert.deepEqual(set,[{...wage,dayValue:60}]);
  assert.deepEqual(withPayChange(set,{from:'2027-01-01',paymentType:'FIXED_MONTHLY',amount:800}),[{...wage,dayValue:60},{from:'2027-01-01',paymentType:'FIXED_MONTHLY',amount:800,dayValue:60}],'a raise keeps it');
  assert.deepEqual(withPayChange(set,{from:'2026-12-01',paymentType:'FIXED_MONTHLY',amount:782,dayValue:null}),[wage],'cleared');
  assert.deepEqual(withPayChange(set,{from:'2027-01-01',paymentType:'DAILY',amount:50}).at(-1),{from:'2027-01-01',paymentType:'DAILY',amount:50});
});
