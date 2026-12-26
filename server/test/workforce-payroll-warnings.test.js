import test from 'node:test';
import assert from 'node:assert/strict';
import {looksLikePay,payrollWarnings,unusualOverlaps} from '../src/workforce-payroll-warnings.js';
import {staffRequestCapability} from '../../shared/backoffice-staff.mjs';

const names=['ΝΤΙΝΟΣ ΠΑΝΑΓΙΩΤΟΥ','ΛΕΩΝΙΔΑΣ ΑΘΗΝΑΙΟΣ','Τόνια'];
const entry=(employeeId,extra={})=>({employeeId,employeeName:employeeId,paymentType:'DAILY',grossAmount:100,balanceAmount:10,workDays:10,...extra});
const month={from:new Date('2026-12-01T00:00:00Z'),to:new Date('2027-01-01T00:00:00Z'),now:new Date('2026-12-26T12:00:00Z')};
const shift=(employeeId,day,from=6,to=14)=>({employeeId,startedAt:`2026-12-${String(day).padStart(2,'0')}T${String(from).padStart(2,'0')}:00:00Z`,endedAt:`2026-12-${String(day).padStart(2,'0')}T${String(to).padStart(2,'0')}:00:00Z`});

test('only expenses that are really about pay are pointed out',()=>{
  for(const text of ['λεων','Τονια','Άλλο έξοδο — ντινος','υπερωρια 4','8ωρο αντωνης καλουδης','εξοφληση μισθού','ρεπο','ΜΙΣΘΟΔΟΣΙΑ — Εργαζόμενος: Χ'])assert.equal(looksLikePay(text,names),true,text);
  for(const text of ['Άλλο έξοδο — ταξι ντινος','15/12 PaySafe 50 Cash NIKOS','cosmo 20 cash','10 kila sakoules 1 azax','','καθαρισμός','ρεποστήρι','λε'])assert.equal(looksLikePay(text,names),false,text);
});
test('two at once is reported only where one person is the norm',()=>{
  const single=Array.from({length:20},(_,i)=>shift(i%2?'a':'b',i+1));
  const pairs=unusualOverlaps([...single,shift('c',5)]);assert.equal(pairs.length,1);assert.equal(pairs[0].second.employeeId,'c');
  assert.equal(unusualOverlaps([...single,shift('c',5,13,14)].map(row=>row.employeeId==='c'?{...row,startedAt:'2026-12-05T13:30:00Z'}:row)).length,0,'a short handover is normal');
  assert.equal(unusualOverlaps(single.flatMap(row=>[row,{...row,employeeId:'z'}])).length,0,'a store that always has two is not flagged');
  assert.equal(unusualOverlaps([...single,{...shift('c',5),endedAt:null}]).length,0);
});
test('the month check names each problem and leaves correct rows alone',()=>{
  const entries=[entry('ok'),entry('over',{balanceAmount:-9.66}),entry('left',{paymentType:'FIXED_MONTHLY',grossAmount:1200,balanceAmount:1200,workDays:1}),entry('full',{paymentType:'FIXED_MONTHLY',grossAmount:782,balanceAmount:722,workDays:19}),entry('checker',{paymentType:'FIXED_MONTHLY',grossAmount:300,balanceAmount:0,workDays:0}),entry('unset',{paymentType:'UNSET',grossAmount:null,balanceAmount:null})];
  const pay=(employeeId,paymentType,reason,extra={})=>({employeeId,paymentType,amount:'36.00',paymentDate:new Date('2026-12-24'),note:`Περίοδος 2026-12 · ΜΙΣΘΟΔΟΣΙΑ — Είδος: x — Αιτιολογία: ${reason}`,...extra});
  const input={entries,everWorked:new Set(['left','full']),payments:[pay('full','REST_DAY','4 ωρες υπερωρια'),pay('full','REST_DAY','εξοφ ρεπο'),pay('full','OVERTIME','4 ωρες'),pay('ok','REST_DAY','4 ωρες'),pay('full','ADVANCE','4 wres',{reversed:true})],unlinked:[{amount:'60.00',occurredAt:new Date('2026-12-06'),description:'… αναλαμβάνω την ευθύνη της καταχώρισης. λεων'}],...month};
  const found=payrollWarnings(input);
  assert.deepEqual(found.map(row=>[row.code,row.employeeId||null]),[['OVERPAID','over'],['FIXED_FEW_SHIFTS','left'],['OVERTIME_AS_OTHER','full'],['UNLINKED_PAY',null]]);
  assert.equal(found[0].amount,9.66);assert.equal(found[2].reason,'4 ωρες υπερωρια');assert.equal(found[3].reason,'λεων');
  assert.equal(payrollWarnings({...input,now:new Date('2026-12-04T12:00:00Z')}).some(row=>row.code==='FIXED_FEW_SHIFTS'),false,'too early in the month to judge');
});
test('staff need the payroll view right for the month check',()=>{
  const path='/api/platform/store-modules/companies/c/stores/s/workforce-v2/payroll/warnings';
  assert.equal(staffRequestCapability('GET',path),'payroll.read');assert.notEqual(staffRequestCapability('POST',path),'payroll.read');
});
