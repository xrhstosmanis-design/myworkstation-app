import test from "node:test";
import assert from "node:assert/strict";
import {staffCapabilities,staffProfiles,staffRequestCapability,validStaffCapabilities} from "../../shared/backoffice-staff.mjs";

const employees="/api/platform/store-modules/companies/company-a/stores/store-a/workforce-v2/employees";

test("delegated creation and existing card print have distinct explicit permissions",()=>{
  assert.ok(staffCapabilities.includes("employees.create"));
  assert.ok(staffCapabilities.includes("employees.cards.print"));
  for(const capability of ["employees.create","employees.cards.print"]){
    assert.ok(!staffProfiles.MANAGER.capabilities.includes(capability));
    assert.equal(validStaffCapabilities([capability]),false);
    assert.equal(validStaffCapabilities(["employees.read",capability]),true);
  }
  assert.equal(staffRequestCapability("POST",employees),"employees.create");
  assert.equal(staffRequestCapability("GET",employees+"/employee-a/work-card"),"employees.cards.print");
  assert.notEqual(staffRequestCapability("POST",employees+"/employee-a/work-card"),"employees.cards.print");
  assert.equal(staffRequestCapability("GET",employees),"employees.read");
});
