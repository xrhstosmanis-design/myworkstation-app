import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {staffSupplierManagementRoute,staffCompanyRequestCapability,supplierContactPath as path,supplierManualCreateCapability as capability} from '../../shared/backoffice-staff-company.mjs';
import {staffProfiles,staffRequestCapability} from '../../shared/backoffice-staff.mjs';
import {storeSupplierCreateCapability,storeWriteModules,storeWriteRequest} from '../../shared/backoffice-staff-store-actions.mjs';

const source=readFileSync(new URL('../src/services/backoffice-staff-supplier-manual.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'').replaceAll('export async function','async function');
const makeWriters=new Function('z','createHash','randomUUID','staffSupplierManagementRoute','supplierManualCreateCapability',
 'staffError','requireStaffCompanyGrant','storeWriteRequest','storeSupplierCreateCapability',
 source+';return {createStaffSupplierManually,createStaffStoreSupplier}');
const error=(status=403,code='STAFF_ACCESS_DENIED')=>Object.assign(new Error(code),{status,code});
const storePath='/api/backoffice-staff/stores/store/suppliers';
function fixture({revision=1,duplicate=false,change={},store=false,profile='MANAGER',revoked=false}={}){
 const calls=[];let audit=null;
 const req={method:'POST',originalUrl:path,staffCompanyGrant:{capability,companyId:'company',revision:1},
  user:{id:'actor',companyId:'company',staffAccess:true},get:k=>k==='x-backoffice-company-id'?'company':undefined,
  body:{requestId:'7b4bb91d-c959-47fb-8bb0-092e6b7c5d93',name:'New supplier',taxId:'EL 123456789',...change}};
 if(store){
  req.originalUrl=storePath;
  req.user.storeId='store';
  req.staffGrant={capability:storeSupplierCreateCapability};
  req.get=k=>k==='x-backoffice-store-id'?'store':undefined;
 }
 const tx={$queryRaw:async(template,...values)=>{
  const sql=template.join('?');
  if(sql.includes('advisory_xact_lock')){calls.push('lock');return []}
  if(sql.includes('FROM "BackofficeStaffAudit"')){calls.push('receipt');assert.deepEqual(values.slice(1),['company','actor']);return audit?[{detail:audit}]:[]}
  if(sql.includes('FROM "Supplier"')){calls.push('check-tax');assert.deepEqual(values,['company','123456789',true,'123456789']);return duplicate?[{id:'existing'}]:[]}
  assert.match(sql,/INSERT INTO "Supplier"/);calls.push('write');assert.deepEqual(values.slice(0,4),['supplier','company',req.body.name,'123456789']);return [{id:'supplier'}];
 },$executeRaw:async(template,...values)=>{
  assert.match(template.join('?'),/SUPPLIER_MANUALLY_CREATED/);calls.push('audit');assert.equal(values[1],'company');
  audit=JSON.parse(values.at(-1));
  assert.deepEqual(Object.keys(audit).sort(),store?['bodyHash','hasTaxId','storeId','supplierId']:['bodyHash','hasTaxId','supplierId']);
  if(store)assert.equal(audit.storeId,'store');
 }};
 const writers=makeWriters(z,createHash,()=> 'supplier',staffSupplierManagementRoute,capability,error,
  async(db,user,key)=>{assert.equal(db,tx);assert.equal(user,req.user);assert.equal(key,capability);calls.push('grant');return{revision}},
  storeWriteRequest,storeSupplierCreateCapability);
 const db={$transaction:fn=>fn(tx)};
 const verify=async(db,request,storeId,key)=>{
  assert.equal(db,tx);assert.equal(request,req);assert.equal(storeId,'store');assert.equal(key,storeSupplierCreateCapability);
  calls.push('grant');if(revoked)throw error();return {revision,profile};
 };
 return {req,calls,run:()=>store?writers.createStaffStoreSupplier(db,req,'store',{verify}):writers.createStaffSupplierManually(db,req)};
}
test('supplier master creation has a separate exact company action',()=>{
 assert.equal(staffCompanyRequestCapability('POST',path),capability);
 assert.equal(staffCompanyRequestCapability('GET',path),'supplier-control-report.read');
 for(const invalid of [path+'/',path+'?storeId=other',path+'/new'])assert.equal(staffCompanyRequestCapability('POST',invalid),null);
});
test('manual creation is atomically audited and same-request retry replays without writing',async()=>{
 const f=fixture();
 assert.deepEqual(await f.run(),{ok:true,companyId:'company',supplierId:'supplier',replay:false});
 assert.deepEqual(f.calls,['grant','lock','receipt','lock','check-tax','write','audit']);
 f.calls.length=0;
 assert.equal((await f.run()).replay,true);
 assert.deepEqual(f.calls,['grant','lock','receipt']);
 f.req.body.name='different';
 await assert.rejects(f.run(),{status:409});
});
test('unknown fields, grant revocation and duplicate tax IDs stop supplier creation',async()=>{
 for(const [options,status,calls] of [[{change:{companyId:'other'}},400,[]],[{revision:2},403,['grant']],[{duplicate:true},409,['grant','lock','receipt','lock','check-tax']]]){
  const f=fixture(options);await assert.rejects(f.run(),{status});assert.deepEqual(f.calls,calls);
 }
});

test('store supplier creation requires its own permission for the exact route',()=>{
 assert.equal(staffRequestCapability('POST',storePath),storeSupplierCreateCapability);
 assert.deepEqual(storeWriteRequest('POST',storePath),{capability:storeSupplierCreateCapability,storeId:'store'});
 assert.deepEqual(storeWriteModules[storeSupplierCreateCapability],['INVENTORY']);
 assert.ok(Object.values(staffProfiles).every(profile=>!profile.capabilities.includes(storeSupplierCreateCapability)));
 assert.equal(staffRequestCapability('GET',storePath),null);
 assert.equal(staffRequestCapability('POST',storePath+'/other'),null);
});

test('store-authorized creation is auditable, retry-safe and denies stale or foreign authority before writes',async()=>{
 const f=fixture({store:true});
 assert.deepEqual(await f.run(),{ok:true,companyId:'company',supplierId:'supplier',replay:false});
 f.calls.length=0;
 assert.equal((await f.run()).replay,true);
 assert.deepEqual(f.calls,['grant','lock','receipt']);
 for(const change of [
  req=>{req.user.staffAccess=false},req=>{req.user.storeId='other'},req=>{req.originalUrl=storePath.replace('/store/','/a/')},
  req=>{req.staffGrant.capability='invoices.supplier-create'},req=>{req.get=()=> 'other'},
 ]){
  const invalid=fixture({store:true});change(invalid.req);await assert.rejects(invalid.run(),{status:403});assert.deepEqual(invalid.calls,[]);
 }
 assert.equal((await fixture({store:true,profile:'PARTNER'}).run()).ok,true,'the chosen right decides, not the role');
 {
  const invalid=fixture({store:true,revoked:true});await assert.rejects(invalid.run(),{status:403});assert.deepEqual(invalid.calls,['grant']);
 }
 const duplicate=fixture({store:true,duplicate:true});
 await assert.rejects(duplicate.run(),{status:409});
 assert.deepEqual(duplicate.calls,['grant','lock','receipt','lock','check-tax']);
});
