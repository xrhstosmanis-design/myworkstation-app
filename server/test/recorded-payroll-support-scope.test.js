import assert from "node:assert/strict";
import test from "node:test";
import {readRecordedPayrollExpenseReport} from "../src/services/recorded-payroll-expense-report.js";

test("only authenticated store-scoped Platform support inherits Super Admin payroll access", async()=>{
  const supportContext={companyId:"lab",storeId:"test-store",destination:"BACKOFFICE"};
  const support={companyId:"lab",role:"OWNER",platformRole:"SUPER_ADMIN",isSuperAdmin:true,
    tokenType:"BACKOFFICE_USER",sessionId:"session",supportContext};
  const reachedLedger=new Error("reached ledger read");
  const db={$transaction:fn=>fn({
    $executeRawUnsafe:async()=>{},
    $queryRaw:async strings=>{
      const sql=strings.join(" ");
      if(sql.includes('FROM "Company"'))return [{companyId:"lab",storeId:"test-store",companyActive:true,storeActive:true}];
      if(sql.includes('FROM "StorePaidModule"'))return [];
      throw reachedLedger;
    }
  })};
  const read=(user,storeId="test-store")=>readRecordedPayrollExpenseReport({
    user,storeId,from:"2026-12-06",to:"2026-12-06",timeZone:"Europe/Athens"
  },{db,now:new Date("2026-12-07T18:00:00Z")});

  await assert.rejects(read(support),error=>error===reachedLedger);
  await assert.rejects(read(support,"another-store"),{code:"RECORDED_EXPENSE_SUPPORT_SCOPE_DENIED"});
  await assert.rejects(read({...support,supportContext:{...supportContext,companyId:"another-company"}}),{code:"RECORDED_EXPENSE_SUPPORT_SCOPE_DENIED"});
  await assert.rejects(read({...support,sessionId:null}),{code:"RECORDED_EXPENSE_SUPPORT_SCOPE_DENIED"});
  await assert.rejects(read({...support,supportContext:{...supportContext,destination:"SHIFTS"}}),{code:"RECORDED_EXPENSE_SUPPORT_SCOPE_DENIED"});
  await assert.rejects(read({...support,supportContext:{...supportContext,storeId:null}}),{code:"STORE_MODULE_DISABLED"});
  await assert.rejects(read({...support,supportContext:null}),{code:"STORE_MODULE_DISABLED"});
});
