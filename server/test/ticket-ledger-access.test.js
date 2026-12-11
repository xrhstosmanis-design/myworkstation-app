import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizeTicketLedger,ticketRequestGeneration} from '../src/routes/ticket-ledger.js';
import {withLifecycleContext} from '../src/services/store-lifecycle-context.js';

const scope={companyId:'company-a',storeId:'store-a'};
const owner={id:'owner',role:'OWNER',companyId:'company-a',tokenType:'BACKOFFICE_USER'};
function db({role='OWNER',companyId='company-a',active=true,licensed=true,module=true,override,access=false}={}){
 return {
  company:{findUnique:async()=>({id:'company-a',active:licensed,licenseStatus:'ACTIVE',modules:module?[{moduleKey:'CASH_CONTROL',active:true}]:[]})},
  $queryRaw:async(parts)=>{
   const sql=parts.join('');
   if(sql.includes('FROM "User"'))return [{id:'owner',role,companyId}];
   if(sql.includes('FROM "OwnerCompanyAccess"'))return access?[{ownerId:'owner'}]:[];
   if(sql.includes('FROM "Company"'))return [{id:'company-a'}];
   if(sql.includes('FROM "StorePaidModule"'))return override?[override]:[];
   if(sql.includes('FROM "Store"'))return active?[{id:'store-a',companyId:'company-a'}]:[];
   throw Error('Unexpected authorization query');
  }
 };
}
test('Owner and Manager use persisted roles, active store and current CASH_CONTROL license',async()=>{
 for(const role of ['OWNER','MANAGER','ADMIN'])assert.equal((await authorizeTicketLedger(db({role}),{user:{...owner,role}},scope,true)).id,'store-a');
 await assert.rejects(authorizeTicketLedger(db({role:'EMPLOYEE'}),{user:owner},scope,true),/δικαίωμα/);
 await assert.rejects(authorizeTicketLedger(db({active:false}),{user:owner},scope),/ενεργό κατάστημα/);
 await assert.rejects(authorizeTicketLedger(db({licensed:false}),{user:owner},scope),/ενεργή/);
 await assert.rejects(authorizeTicketLedger(db({module:false}),{user:owner},scope),/ενεργή/);
 await assert.rejects(authorizeTicketLedger(db({override:{active:false}}),{user:owner},scope),/ενεργή/);
});
test('tenant access, support scope and Store Mode cannot be bypassed with a ticket URL',async()=>{
 await assert.rejects(authorizeTicketLedger(db({companyId:'company-b'}),{user:owner},scope),/εταιρεία/);
 await assert.rejects(authorizeTicketLedger(db({companyId:'company-b'}),{user:{...owner,ownerCompanyId:'company-a'}},scope),/αφαιρεθεί/);
 assert.equal((await authorizeTicketLedger(db({companyId:'company-b',access:true}),{user:{...owner,ownerCompanyId:'company-a'}},scope)).id,'store-a');
 await assert.rejects(authorizeTicketLedger(db(),{user:{...owner,tokenType:'STORE_OPERATOR'}},scope,true),/BackOffice/);
 await assert.rejects(authorizeTicketLedger(db({role:'SUPER_ADMIN'}),{user:{...owner,role:'SUPER_ADMIN',supportContext:{companyId:'company-b'}}},scope),/υποστήριξης/);
 await assert.rejects(authorizeTicketLedger(db({role:'SUPER_ADMIN'}),{user:{...owner,role:'SUPER_ADMIN',supportContext:{companyId:'company-a',storeId:'other'}}},scope),/υποστήριξης/);
});
test('staff writes need the selected store and the explicit tickets capability before replay',async()=>{
 const user={...owner,role:'EMPLOYEE',staffAccess:true,storeId:'store-a'};
 await assert.rejects(authorizeTicketLedger(db(),{user,staffGrant:{capability:'payments.read'}},scope,true),/δικαίωμα/);
 await assert.rejects(authorizeTicketLedger(db(),{user:{...user,storeId:'other'},staffGrant:{capability:'payments.tickets-manage'}},scope,true),/δικαίωμα/);
});
test('a ticket body cannot upgrade the immutable request epoch after a store reset',()=>{
 assert.equal(ticketRequestGeneration('store-a','0'),'0');
 assert.throws(()=>ticketRequestGeneration('store-a','1'),{code:'STORE_LIFECYCLE_STALE_GENERATION'});
 withLifecycleContext({'store-a':'1'},()=>{
  assert.equal(ticketRequestGeneration('store-a','1'),'1');
  assert.throws(()=>ticketRequestGeneration('store-a','0'),{code:'STORE_LIFECYCLE_STALE_GENERATION'});
  assert.throws(()=>ticketRequestGeneration('other-store','1'),{code:'STORE_LIFECYCLE_STALE_GENERATION'});
 });
});
