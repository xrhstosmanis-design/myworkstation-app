import test from 'node:test';
import assert from 'node:assert/strict';
import {createStaffInput,updateStaffInput,staffLoginInput} from '../src/services/backoffice-staff-accounts.js';
import {staffProfiles,validStaffCapabilities} from '../../shared/backoffice-staff.mjs';
import {partnerCapabilities,validPartnerCapabilities} from '../../shared/backoffice-partner.mjs';

const grant={storeId:'A',profile:'PARTNER',capabilities:[...partnerCapabilities]};
const account={username:'partner@example.invalid',fullName:'Synthetic Partner',password:'isolated-partner-password',grants:[grant]};
test('partner uses normalized email/password and explicit selected-store view/export rights only',()=>{
 assert.equal(validStaffCapabilities(partnerCapabilities),true);
 assert.equal(validPartnerCapabilities(staffProfiles.PARTNER.capabilities),true);
 assert.equal(createStaffInput.parse({...account,username:' Partner@Example.invalid '}).username,account.username);
 assert.equal(staffLoginInput.safeParse({username:account.username,password:account.password}).success,true);
 assert.equal(createStaffInput.safeParse({...account,grants:[grant,{...grant,storeId:'B'}]}).success,true);
 for(const cap of ['payments.cash','payments.expense','invoices.approve','products.edit','inventory.count','staff-grants.manage-reads','shifts.close']){
  assert.equal(createStaffInput.safeParse({...account,grants:[{...grant,capabilities:[...grant.capabilities,cap]}]}).success,false,cap);
  assert.equal(updateStaffInput.safeParse({expectedRevision:1,active:true,grants:[{...grant,capabilities:[...grant.capabilities,cap]}]}).success,false,cap);
 }
 for(const body of [{...account,password:undefined},{...account,password:'short'},{...account,username:'partner'},{...account,username:'bad@@example.invalid'},{...account,companyCapabilities:['products.read']},{...account,grants:[grant,{storeId:'B',profile:'MANAGER',capabilities:[]}]}])assert.equal(createStaffInput.safeParse(body).success,false);
 assert.equal(updateStaffInput.safeParse({expectedRevision:1,active:true,grants:[grant,{storeId:'B',profile:'MANAGER',capabilities:[]}]}).success,false);
 for(const ceiling of [{posPermissionCeiling:['cash']},{backofficeReadDelegationCeiling:['products.read']}]){
  assert.equal(createStaffInput.safeParse({...account,grants:[{...grant,...ceiling}]}).success,false);
  assert.equal(updateStaffInput.safeParse({expectedRevision:1,active:true,grants:[{...grant,...ceiling}]}).success,false);
 }

});
