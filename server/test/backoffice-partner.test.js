import test from 'node:test';
import assert from 'node:assert/strict';
import {createStaffInput,updateStaffInput,staffLoginInput} from '../src/services/backoffice-staff-accounts.js';
import {staffProfiles,validStaffCapabilities} from '../../shared/backoffice-staff.mjs';
import {partnerCapabilities,staffFinancialProfile} from '../../shared/backoffice-partner.mjs';

const grant={storeId:'A',profile:'PARTNER',capabilities:[...partnerCapabilities]};
const account={username:'partner@example.invalid',fullName:'Synthetic Partner',password:'isolated-partner-password',grants:[grant]};
test('partner uses normalized email/password and explicit selected-store capabilities without automatic write grants',()=>{
 assert.equal(validStaffCapabilities(partnerCapabilities),true);
 for(const cap of ['payments.cash','products.edit','invoices.approve','staff-grants.manage-reads'])assert.equal(partnerCapabilities.includes(cap),false,'default remains unchanged');
 for(const profile of ['MANAGER','PARTNER'])assert.equal(staffFinancialProfile(profile),true);
 for(const profile of ['AUDITOR','STOCKTAKER','OWNER',undefined])assert.equal(staffFinancialProfile(profile),false);
 assert.equal(createStaffInput.safeParse({...account,grants:[{...grant,capabilities:['unknown.write']}]}).success,false);
 assert.equal(createStaffInput.safeParse({...account,grants:[{...grant,capabilities:['products.edit']}]}).success,false);

 assert.equal(validStaffCapabilities(staffProfiles.PARTNER.capabilities),true);
 assert.equal(createStaffInput.parse({...account,username:' Partner@Example.invalid '}).username,account.username);
 assert.equal(staffLoginInput.safeParse({username:account.username,password:account.password}).success,true);
 assert.equal(createStaffInput.safeParse({...account,grants:[grant,{...grant,storeId:'B'}]}).success,true);
 for(const cap of ['payments.cash','payments.expense','invoices.approve','products.edit','inventory.count','staff-grants.manage-reads','shifts.close']){
  assert.equal(createStaffInput.safeParse({...account,grants:[{...grant,capabilities:[...grant.capabilities,cap]}]}).success,true,cap);
  assert.equal(updateStaffInput.safeParse({expectedRevision:1,active:true,grants:[{...grant,capabilities:[...grant.capabilities,cap]}]}).success,true,cap);
 }
 for(const body of [{...account,password:undefined},{...account,password:'short'},{...account,username:'partner'},{...account,username:'bad@@example.invalid'},{...account,companyCapabilities:['products.read']},{...account,grants:[grant,{storeId:'B',profile:'MANAGER',capabilities:[]}]}])assert.equal(createStaffInput.safeParse(body).success,false);
 assert.equal(updateStaffInput.safeParse({expectedRevision:1,active:true,grants:[grant,{storeId:'B',profile:'MANAGER',capabilities:[]}]}).success,false);
 for(const ceiling of [{posPermissionCeiling:['cash']},{backofficeReadDelegationCeiling:['products.read']}]){
  assert.equal(createStaffInput.safeParse({...account,grants:[{...grant,...ceiling}]}).success,true);
  assert.equal(updateStaffInput.safeParse({expectedRevision:1,active:true,grants:[{...grant,...ceiling}]}).success,true);
 }

});
