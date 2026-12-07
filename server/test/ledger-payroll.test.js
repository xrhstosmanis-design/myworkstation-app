import test from "node:test";
import assert from "node:assert/strict";
import {staffRequestCapability} from "../../shared/backoffice-staff.mjs";
import {linkLedgerPayroll,listLedgerPayrollEmployees,resolveLedgerPayroll} from "../src/services/ledger-payroll.js";

test("payment roster and expense-category reads have separate existing delegated permissions",()=>{
  const base="/api/backoffice-staff/payments/stores/store-a";
  assert.equal(staffRequestCapability("GET",`${base}/expense-categories`),"payments.expense");
  assert.equal(staffRequestCapability("GET",`${base}/payroll-employees`),"payroll.read");
  assert.equal(staffRequestCapability("POST",`${base}/payroll-employees`),null);
});

test("ledger payroll validates employee company and store before creating or binding a category",async()=>{
  const calls=[];
  const db={
    workforceEmployee:{
      findMany:async input=>{calls.push(input);return [{id:"employee",fullName:"LAB employee"}]},
      findFirst:async input=>{calls.push(input);return null}
    },
    $executeRaw(){assert.fail("A missing or foreign employee cannot provision a category")}
  };
  const expected={companyId:"company",active:true,OR:[{baseStoreId:"store"},{storeAccess:{some:{storeId:"store",active:true}}}]};
  assert.deepEqual(await listLedgerPayrollEmployees(db,"company","store"),[{id:"employee",fullName:"LAB employee"}]);
  assert.deepEqual(calls[0].where,expected);
  assert.deepEqual(calls[0].select,{id:true,fullName:true});
  await assert.rejects(resolveLedgerPayroll(db,{companyId:"company",storeId:"store",payroll:{employeeId:"foreign"}}),{status:404});
  assert.deepEqual(calls[1].where,{...expected,id:"foreign"});
});

test("the verified payment uses the same ledger ID, event date, cents and method in workforce reporting",async()=>{
  let linked;
  const db={
    workforceEmployee:{
      findFirst:async()=>({id:"employee",fullName:"LAB employee"})
    },
    $executeRaw:async()=>0,
    $queryRaw:async()=>[{id:"existing-payroll-category"}],
  };
  const payroll={employeeId:"employee",kind:"OVERTIME",period:"2026-12",hours:2.5};
  assert.deepEqual(await resolveLedgerPayroll(db,{companyId:"company",storeId:"store",payroll}),{
    employee:{id:"employee",fullName:"LAB employee"},categoryId:"existing-payroll-category"
  });
  db.workforceEmployeePayment={create:async({data})=>{linked=data;return data}};
  const occurredAt=new Date("2026-12-06T16:30:00Z");
  await linkLedgerPayroll(db,{companyId:"company",storeId:"store",userId:"author",payroll,
    transaction:{id:"transaction",occurredAt,amount:20.13,paymentMethod:"CASH_SHIFT",description:"LAB"}});
  assert.deepEqual(linked,{companyId:"company",storeId:"store",employeeId:"employee",paymentType:"OVERTIME",paymentDate:occurredAt,
    amount:20.13,paymentMethod:"CASH_SHIFT",note:"Περίοδος 2026-12 · Ώρες 2.5 · LAB",sourceType:"STORE_TRANSACTION",sourceId:"transaction",createdByUserId:"author"});
  db.$queryRaw=async()=>[];
  await assert.rejects(resolveLedgerPayroll(db,{companyId:"company",storeId:"store",payroll}),{status:409});
});
