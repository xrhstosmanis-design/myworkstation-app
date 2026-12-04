import {createLifecycleController} from '../src/services/store-lifecycle-controller.js';
import {validateLifecycleWorkerCapability} from '../src/services/store-lifecycle-worker-ready.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {buildCompanyCurrentCaptureProposal,assertCompanyCurrentCaptureManifest,inspectCompanyCurrentCaptureSource,currentCaptureSourceFencePlanHash,currentCaptureWorkerProtocol} from '../src/services/backoffice-company-current-capture.js';
import {companyReadWorkerMac,validateCompanyReadWorkerCapability} from '../src/services/backoffice-company-read-worker-ready.js';
import {createLifecycleExecutionCore,createLifecycleInspectionCore,createLifecycleInstallationCore,reviewLifecycleGuardDefinitions} from '../src/services/store-lifecycle-executor.js';
import {backofficeCompanyProfile} from '../src/services/backoffice-company-profile.js';
const read=name=>JSON.parse(readFileSync(new URL('../../ops/backup/lifecycle/'+name,import.meta.url))),hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex'),revision='a'.repeat(40),secret='isolated-current-company-signing-secret';
test('independent current Company source8 and target9 preserve all293 relations and nonowning12 without changing legacy capture',()=>{
 const base=read('monthly-inventory-capture-manifest.proposed.json'),review=read('monthly-inventory-capture-column-review.proposed.json'),source=buildCompanyCurrentCaptureProposal(base,review,{phase:'SOURCE'}),target=buildCompanyCurrentCaptureProposal(base,review);
 assert.equal(hash(base),currentCaptureSourceFencePlanHash);assert.equal(source.manifest.knownColumns.BackofficeStaffAccount.length,8);assert.equal(target.manifest.knownColumns.BackofficeStaffAccount.length,9);assert.deepEqual(target.manifest.knownColumns.BackofficeStaffAccount.at(-1),['companyCapabilities','jsonb',true]);
 for(const pair of [source,target]){assert.equal(pair.manifest.purpose,'COMPANY_READ_ONLY');assert.equal(pair.manifest.executionDisabled,undefined);assert.equal(pair.manifest.preservedOperationalTables,undefined);assert.equal(pair.manifest.knownTables.length+4,293);assert.equal(pair.manifest.companyCurrentCatalogue.nonOwningTables.length,12);assert.equal(pair.manifest.knownTables.includes('AutomaticReportEventConsent'),false);for(const name of pair.manifest.companyCurrentCatalogue.nonOwningTables)assert.equal(pair.manifest.tables.some(t=>t.name===name),false);assert.equal(pair.review.executionEnabled,false);assertCompanyCurrentCaptureManifest(pair.manifest)}
 assert.equal(hash(source.manifest),'2ddfa21f220eae5cac3612cc5c54a6f96d94a313b2e0f8076ace314e728b1364');assert.equal(hash(target.manifest),'b8bfa7993fe4c5d2d8e5ac509e3df59325f03375fd055cd5ced8be65a71f2f12');assert.notEqual(hash(source.manifest),currentCaptureSourceFencePlanHash);assert.deepEqual(backofficeCompanyProfile({MWS_STORE_LIFECYCLE_PROFILE:'BACKOFFICE_COMPANY_CURRENT_CAPTURE_V1'}).manifest,target.manifest);
});
test('PARTNER and dispatch catalogue admits exactly two nonowning tables and one supplier column without changing legacy recovery',()=>{
 const source=read('monthly-inventory-capture-manifest.proposed.json'),target=buildCompanyCurrentCaptureProposal().manifest,extension=read('backoffice-company-current-columns.proposed.json');
 assert.equal(extension.columns.length,7);assert.equal(extension.retailConstraints.length,7);
 assert.deepEqual(target.knownColumns.DispatchNote.at(-1),['supplierId','text',false]);
 for(const table of ['DispatchExchangeLink','DispatchStockPosting']){
  assert.equal(source.knownTables.includes(table),false);assert.equal(target.knownTables.includes(table),true);
  assert.equal(target.companyCurrentCatalogue.nonOwningTables.includes(table),true);assert.equal(target.tables.some(row=>row.name===table),false);
  const changed=structuredClone(target);changed.knownColumns[table].push(['unknown','text',false]);assert.throws(()=>assertCompanyCurrentCaptureManifest(changed),{code:'COMPANY_CURRENT_CAPTURE_REFUSED'});
 }
 assert.deepEqual(target.tables.filter(row=>row.name.startsWith('Dispatch')),source.tables.filter(row=>row.name.startsWith('Dispatch')));
});
test('Company-only purpose refuses every scoped inspection/execution factory and malformed catalogue while keeping install-only construction',()=>{
 for(const phase of ['SOURCE','TARGET']){const {manifest}=buildCompanyCurrentCaptureProposal(undefined,undefined,{phase});for(const factory of [createLifecycleExecutionCore,createLifecycleInspectionCore])assert.throws(()=>factory(manifest,{sourceRevision:revision,persistAndVerifyRecovery(){assert.fail('recovery')}}),{code:'COMPANY_CURRENT_CAPTURE_SCOPED_RECOVERY_FORBIDDEN'});assert.equal(createLifecycleInstallationCore(manifest,{sourceRevision:revision}).describe().planHash,hash(manifest));for(const change of[m=>m.purpose='STORE_RESET',m=>m.companyCurrentCatalogue.nonOwningTables.pop(),m=>m.knownColumns.StoreStockPackage.push(['unknown','text',false]),m=>m.tables.push({name:'StoreStockPackage',owner:{kind:'DIRECT'},reset:'REMOVE'}),m=>m.executionDisabled=true]){const changed=structuredClone(manifest);change(changed);assert.throws(()=>assertCompanyCurrentCaptureManifest(changed),{code:'COMPANY_CURRENT_CAPTURE_REFUSED'})}}
});
test('reviewed native compiler guards cover all242 canonical FKs and reject a changed composite staff store reference',()=>{
 const artifact=read('backoffice-company-current-capture-guards.proposed.json');assert.equal(artifact.foreignKeys.length,242);assert.equal(artifact.phases.SOURCE.guards.length,388);const source=read('monthly-inventory-capture-manifest.proposed.json');const full=reviewLifecycleGuardDefinitions(source,{schema:'public',foreignKeys:artifact.foreignKeys});for(const row of artifact.phases.SOURCE.guards)assert.equal(full.find(g=>g.name===row.name).bodySha256,row.bodySha256);const changed=reviewLifecycleGuardDefinitions(source,{schema:'public',foreignKeys:artifact.foreignKeys.filter(f=>!(f.child==='BackofficeStaffGrant'&&f.parent==='Store'))});assert.notEqual(changed.find(g=>g.table==='BackofficeStaffGrant'&&g.mask===31).bodySha256,full.find(g=>g.table==='BackofficeStaffGrant'&&g.mask===31).bodySha256);assert.match(execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/backoffice-company-current-guard-review.mjs',import.meta.url))],{encoding:'utf8'}),/CURRENT_CAPTURE_GUARD_REVIEW_MATCH/);
});
test('new worker protocol binds exact phase/revision/manifest and never accepts recovery scope, stale or extra claims',()=>{
 const now=Date.parse('2026-11-18T20:00Z'),manifestHash=hash(buildCompanyCurrentCaptureProposal().manifest),row={protocol:currentCaptureWorkerProtocol,manifestHash,workerRevision:revision,scope:'COMPANY_READ_ONLY',scopedRecovery:false,phase:'TARGET',checkedAt:new Date(now).toISOString()},record=value=>{const heartbeatJson=JSON.stringify(value);return{heartbeatJson,mac:companyReadWorkerMac(secret,heartbeatJson)}},options={secret,manifestHash,phase:'TARGET',workerRevision:revision,now};assert.equal(validateCompanyReadWorkerCapability(record(row),options),true);for(const change of[r=>r.protocol='MWS_STORE_RECOVERY_CAPABILITY_V1',r=>r.phase='SOURCE',r=>r.scope='RESET',r=>r.scopedRecovery=true,r=>r.workerRevision='b'.repeat(40),r=>r.manifestHash='0'.repeat(64),r=>r.checkedAt=new Date(now-13*60000).toISOString(),r=>r.checkedAt=new Date(now+31000).toISOString(),r=>r.extra=true]){const changed=structuredClone(row);change(changed);assert.equal(validateCompanyReadWorkerCapability(record(changed),options),false)}assert.equal(validateCompanyReadWorkerCapability({...record(row),mac:'0'.repeat(64)},options),false);
});

test('genuine SOURCE and TARGET Company worker capabilities never construct a destructive controller or enqueue maintenance',()=>{let touched=0;const forbidden=()=>{touched++;assert.fail('Company read purpose touched recovery or database')},db=new Proxy({},{get:()=>forbidden});for(const phase of ['SOURCE','TARGET']){const manifest=buildCompanyCurrentCaptureProposal(undefined,undefined,{phase}).manifest,manifestHash=hash(manifest),heartbeatJson=JSON.stringify({protocol:currentCaptureWorkerProtocol,manifestHash,workerRevision:revision,scope:'COMPANY_READ_ONLY',scopedRecovery:false,phase,checkedAt:new Date().toISOString()}),record={heartbeatJson,mac:companyReadWorkerMac(secret,heartbeatJson)};assert.equal(validateCompanyReadWorkerCapability(record,{secret,manifestHash,phase,workerRevision:revision}),true);assert.equal(validateLifecycleWorkerCapability(record,{secret,manifestHash}),false);assert.throws(()=>createLifecycleController(db,{manifest,sourceRevision:revision,enabled:()=>true,recoveryAdapter:forbidden,secret:()=>secret}),{code:'COMPANY_CURRENT_CAPTURE_SCOPED_RECOVERY_FORBIDDEN'});}assert.equal(touched,0)});

test('Current source extension refuses changed six-column metadata or cost CHECK before any legacy metadata projection',async()=>{const spec=read('backoffice-company-current-columns.proposed.json');for(const change of[rows=>rows[0].defaultExpression='true',rows=>rows[1].type='numeric(14,4)',rows=>rows[2].notNull=true,rows=>rows[3].identity='a',rows=>rows.push({...rows[0],name:'unknownSeventhColumn'})]){const rows=structuredClone(spec.columns);change(rows);let calls=0;await assert.rejects(inspectCompanyCurrentCaptureSource({$queryRawUnsafe:async()=>{calls++;return rows}},'public'),{code:'COMPANY_CURRENT_CAPTURE_REFUSED'});assert.equal(calls,1)}for(const change of[c=>c.validated=false,c=>c.definition='CHECK (true)',c=>c.deferrable=true]){let calls=0;const check=structuredClone(spec.costCheck);change(check);await assert.rejects(inspectCompanyCurrentCaptureSource({$queryRawUnsafe:async()=>++calls===1?spec.columns:[check]},'public'),{code:'COMPANY_CURRENT_CAPTURE_REFUSED'});assert.equal(calls,2)}});

test('Current default review binds source declarations and refuses default, identity, generated or catalogue drift in both phases',async()=>{
 const {inspectCompanyCurrentCaptureDefaults}=await import('../src/services/backoffice-company-current-capture.js');
 assert.match(execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/backoffice-company-current-default-review.mjs',import.meta.url))],{encoding:'utf8'}),/verified-from-source/);
 const immutable=JSON.parse(readFileSync(new URL('./fixtures/ftext-full-schema-metadata-20261024.json',import.meta.url))),artifact=read('backoffice-company-current-defaults.proposed.json'),extras=read('backoffice-company-current-columns.proposed.json');
 for(const phase of ['SOURCE','TARGET']){
  const rows=immutable.columns.map(c=>({table:c.table,name:c.name,defaultExpression:c.default??null,identity:c.identity,generated:c.generated}));
  for(const [table,definition] of Object.entries(artifact.tables))for(const column of definition.columns)rows.push({table,...column});
  for(const c of extras.columns)rows.push({table:c.table,name:c.name,defaultExpression:c.defaultExpression,identity:c.identity,generated:c.generated});
  for(const name of ['replyToId','forwardBinding'])rows.push({table:'StoreChatMessage',name,defaultExpression:null,identity:'',generated:''});
  if(phase==='TARGET')rows.push({table:'BackofficeStaffAccount',name:'companyCapabilities',defaultExpression:"'[]'::jsonb",identity:'',generated:''});
  assert.deepEqual(await inspectCompanyCurrentCaptureDefaults({$queryRawUnsafe:async()=>rows},'public',{phase}),rows);
  for(const mutate of [r=>r.find(c=>c.table==='BackofficeStaffAccount').defaultExpression='now()',r=>r[0].identity='a',r=>r[0].generated='s',r=>r.pop(),r=>r.push({...r[0],name:'unreviewed'})]){
   const changed=structuredClone(rows);mutate(changed);await assert.rejects(inspectCompanyCurrentCaptureDefaults({$queryRawUnsafe:async()=>changed},'public',{phase}),{code:'COMPANY_CURRENT_CAPTURE_REFUSED'});
  }
 }
});
