import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {posShiftEndTimes} from "../src/services/workforce-shift-end.js";
import {addPayrollDeduction,attendanceSeconds,emptyPayrollDeductions,isUnverifiedAutoOut,overlapDays,payrollPaymentInRange,posShiftIdFromClockNote,PAYROLLABLE_ATTENDANCE_STATUSES,paymentBalance,payrollClosingSummary,payrollGross,payrollableAttendanceWhere,payrollWorkDate,reconcilePayrollDraft,shiftDurationMinutes} from "../src/workforce-v2-payroll.js";

test("recalculation preserves existing payments and rejects a lower gross",()=>{
  const old=[{employeeId:"pos2",grossAmount:19.67}];
  const payments=[{employeeId:"pos2",amount:5},{employeeId:"pos2",amount:14.67}];
  const reconciled=reconcilePayrollDraft([{employeeId:"pos2",grossAmount:139.67},{employeeId:"operator",grossAmount:173.33}],old,payments);
  assert.equal(reconciled.valid,true);
  assert.deepEqual(reconciled.totals,{grossAmount:313,paidAmount:19.67,balanceAmount:293.33});
  assert.equal(reconciled.rows[0].balanceAmount,120);
  assert.equal(reconcilePayrollDraft([{employeeId:"pos2",grossAmount:10}],old,payments).reason,"OVERPAYMENT");
  assert.equal(reconcilePayrollDraft([],old,payments).reason,"MISSING_PAID_EMPLOYEE");
});

test("payroll counts every finished attendance, including those awaiting approval",()=>{
  assert.deepEqual(PAYROLLABLE_ATTENDANCE_STATUSES,["CLOSED","APPROVED","COMPLETED"]);
  assert.deepEqual(payrollableAttendanceWhere(),{in:["CLOSED","APPROVED","COMPLETED","NEEDS_REVIEW","NEEDS_APPROVAL"]});
});

test("partial and final payroll payments update the exact remaining balance",()=>{
  assert.deepEqual(paymentBalance({grossAmount:100,paidAmount:20,newAmount:30}),{valid:true,paidAfter:50,balanceAfter:50});
  assert.deepEqual(paymentBalance({grossAmount:"100.00",paidAmount:"50.00",newAmount:"50.00"}),{valid:true,paidAfter:100,balanceAfter:0});
});

test("payroll payment rejects overpayment and invalid amounts",()=>{
  assert.deepEqual(paymentBalance({grossAmount:100,paidAmount:80,newAmount:20.01}),{valid:false,reason:"OVERPAYMENT",balance:20});
  assert.deepEqual(paymentBalance({grossAmount:100,paidAmount:0,newAmount:0}),{valid:false,reason:"INVALID_AMOUNT"});
});

test("work dates are distinct Athens days",()=>{
  const dates=new Set([payrollWorkDate("2026-09-25T20:30:00Z"),payrollWorkDate("2026-09-25T22:30:00Z"),payrollWorkDate("2026-09-26T08:00:00Z")]);
  assert.equal(dates.size,2);
});

test("hourly and fixed payroll calculations remain stable",()=>{
  assert.equal(payrollGross({paymentType:"HOURLY",actualMinutes:510,hourlyRate:6}),51);
  assert.equal(payrollGross({paymentType:"FIXED_MONTHLY",fixedAmount:1200}),1200);
});

test("planned shifts handle ordinary and overnight schedules",()=>{
  assert.equal(shiftDurationMinutes("07:00","15:00"),480);
  assert.equal(shiftDurationMinutes("23:00","07:00"),480);
});

test("approved leave is clipped to the payroll period",()=>{
  assert.equal(overlapDays("2026-09-20","2026-09-28","2026-09-25","2026-10-01"),4);
  assert.equal(overlapDays("2026-08-01","2026-08-03","2026-09-25","2026-10-01"),0);
});

test("payroll closes only from an exact immutable reconciliation",()=>{
  const closed=payrollClosingSummary([{employeeId:"a",grossAmount:100},{employeeId:"b",grossAmount:50}],[{employeeId:"a",amount:40},{employeeId:"a",amount:60},{employeeId:"b",amount:50}]);
  assert.deepEqual({...closed,rows:undefined},{employeeCount:2,grossAmount:150,paidAmount:150,balanceAmount:0,openEmployeeCount:0,rows:undefined});
  const open=payrollClosingSummary([{employeeId:"a",grossAmount:100}],[{employeeId:"a",amount:80}]);
  assert.equal(open.balanceAmount,20);assert.equal(open.openEmployeeCount,1);
});

test("employee payments use the existing cash and bank ledgers with replay protection",()=>{
  const route=readFileSync(new URL("../src/routes/platform-workforce-v2-payroll.js",import.meta.url),"utf8");
  for(const token of ["CashShiftSession","StoreTransaction","BankLedgerEntry","sourceTransactionId","PENDING_PROOF","requestKey"])assert.match(route,new RegExp(token));
  assert.match(route,/\["CASH_SHIFT","BANK_TRANSFER","CORPORATE_CARD"\]/);
});

test("pay follows the exact shift time down to the last second",()=>{
  const seconds=attendanceSeconds({startedAt:"2026-12-07T16:49:10.900Z",endedAt:"2026-12-08T03:54:27.950Z",workedMinutes:665});
  assert.equal(seconds,11*3600+5*60+17);
  assert.equal(payrollGross({paymentType:"HOURLY",hourlyRate:5,actualSeconds:3601}),5);
  assert.equal(payrollGross({paymentType:"HOURLY",hourlyRate:5,actualSeconds:seconds}),55.44);
  assert.equal(payrollGross({paymentType:"DAILY",dailyRate:50,actualSeconds:28800}),50);
  assert.equal(payrollGross({paymentType:"DAILY",dailyRate:50,actualSeconds:28200}),48.96);
  assert.equal(payrollGross({paymentType:"DAILY",dailyRate:50,actualSeconds:46800}),81.25);
  assert.equal(attendanceSeconds({startedAt:"2026-12-07T10:00:00Z",endedAt:null,workedMinutes:90}),5400);
});

test("a 12h safety clock-out uses the real closing time of its POS shift, or stays out",async()=>{
  const auto={id:"a",status:"NEEDS_APPROVAL",clockInEntryId:"in-a",startedAt:"2026-12-21T14:55:52Z",endedAt:"2026-12-22T02:55:52Z",issueJson:{issues:[{code:"AUTO_OUT_12H"}]}};
  assert.equal(isUnverifiedAutoOut(auto),true);
  assert.equal(isUnverifiedAutoOut({...auto,status:"APPROVED"}),false);
  assert.equal(isUnverifiedAutoOut({...auto,issueJson:{issues:[{code:"OVER_8_HOURS"}]}}),false);
  assert.equal(posShiftIdFromClockNote("Αυτόματη έναρξη από άνοιγμα POS shift-1"),"shift-1");
  assert.equal(posShiftIdFromClockNote("Προσωπικό PIN εργασίας από το POS"),null);
  const db={workforceTimeClockEntry:{findMany:async({where})=>{assert.deepEqual([where.companyId,where.storeId],["c","s"]);return [{id:"in-a",note:"Αυτόματη έναρξη από άνοιγμα POS shift-1"},{id:"in-b",note:"Αυτόματη έναρξη από άνοιγμα POS shift-2"}]}},$queryRaw:async()=>[{id:"shift-1",closedAt:new Date("2026-12-22T03:49:20Z")}]};
  const ends=await posShiftEndTimes(db,{companyId:"c",storeId:"s"},[auto,{...auto,id:"b",clockInEntryId:"in-b"}]);
  assert.equal(attendanceSeconds(auto,ends.get("a")),12*3600+53*60+28);
  assert.equal(ends.has("b"),false);
});

test("advances, rest days and overtime already paid reduce the balance once",()=>{
  const december=[new Date("2026-12-01T00:00:00Z"),new Date("2027-01-01T00:00:00Z")],pay=(note,paymentDate)=>({note,paymentDate});
  assert.equal(payrollPaymentInRange(pay("Περίοδος 2026-12 · x","2027-01-03T10:00:00Z"),...december),true);
  assert.equal(payrollPaymentInRange(pay("Περίοδος 2026-11 · x","2026-12-08T10:00:00Z"),...december),false);
  assert.equal(payrollPaymentInRange(pay(null,"2026-12-08T10:00:00Z"),...december),true);
  const middle=new Date("2026-12-15T22:00:00Z"),first=[new Date("2026-11-30T22:00:00Z"),middle],second=[middle,new Date("2026-12-31T22:00:00Z")];
  for(const date of ["2026-12-15T21:59:00Z","2026-12-15T22:01:00Z","2027-01-02T09:00:00Z"])assert.equal([first,second].filter(range=>payrollPaymentInRange(pay("Περίοδος 2026-12",date),...range)).length,1,date);
  const taken=emptyPayrollDeductions();
  for(const [paymentType,amount] of [["ADVANCE","100.00"],["REST_DAY",60],["REST_DAY",60],["OVERTIME",20],["OVERTIME",30]])addPayrollDeduction(taken,{paymentType,amount});
  assert.deepEqual(taken,{advances:100,restDays:120,overtime:50,other:0,total:270});
});

test("earlier till payments may exceed the earned amount, payroll payments may not",()=>{
  const line=[{employeeId:"a",grossAmount:414.82}],early=[{employeeId:"a",amount:420,paymentType:"REST_DAY"}];
  assert.equal(reconcilePayrollDraft(line,line,early).rows[0].balanceAmount,-5.18);
  assert.equal(payrollClosingSummary(line,early).openEmployeeCount,0);
  const late=[{employeeId:"a",amount:420,paymentType:"PAYROLL"}];
  assert.equal(reconcilePayrollDraft(line,line,late).reason,"OVERPAYMENT");
  assert.equal(payrollClosingSummary(line,late).openEmployeeCount,1);
});
