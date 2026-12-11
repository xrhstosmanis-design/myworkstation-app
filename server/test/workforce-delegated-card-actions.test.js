import test from "node:test";
import assert from "node:assert/strict";
import {staffCapabilities,staffRequestCapability} from "../../shared/backoffice-staff.mjs";

const employees="/api/platform/store-modules/companies/company-a/stores/store-a/workforce-v2/employees";

test("delegated creation and existing card print have distinct explicit permissions",()=>{
  assert.ok(staffCapabilities.includes("employees.create"));
  assert.ok(staffCapabilities.includes("employees.cards.print"));
  assert.equal(staffRequestCapability("POST",employees),"employees.create");
  assert.equal(staffRequestCapability("GET",employees+"/employee-a/work-card"),"employees.cards.print");
  assert.notEqual(staffRequestCapability("POST",employees+"/employee-a/work-card"),"employees.cards.print");
  assert.equal(staffRequestCapability("GET",employees),"employees.read");
});
