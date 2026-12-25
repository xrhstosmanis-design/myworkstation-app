import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import {ftextSettingsInput,ftextSettingsHash,rejectReservedFtextPairing,validateFtextReport,createFtextInstallationService,ftextRegisterReady,assertFtextRegisterReady,ftextPairingAlive,FTEXT_IDLE_LIMIT_MS} from '../src/services/ftext-installation.js';
import {buildFtextInstallationPackage} from '../src/services/ftext-installation-package.js';
const form={terminalPos:'POS-01',serialNumber:'TEST12345',workFolder:'C:\\FText',confirmed:true};
const config={companyId:'test-company',storeId:'test-store',terminalPos:form.terminalPos,fiscalDeviceCode:'TEST-FISCAL',serialNumber:form.serialNumber,workFolder:form.workFolder,protocol:'SOLIDUS(II)T',configurationId:crypto.randomUUID(),lifecycleGeneration:'0'};
test('readiness requires a recent real STATUS in addition to heartbeat; old packages cannot substitute a fresh ping',()=>{
 const now=new Date('2026-10-31T08:00:00Z'),device={status:'ACTIVE',lastSeenAt:now.toISOString(),metadata:{ftextReadinessRequired:true,ftextLastStatus:{ok:true,code:0,serialNumber:config.serialNumber,fiscalExecution:false,receivedAt:now.toISOString(),checkedAt:now.toISOString()}}};
 assert.equal(ftextRegisterReady(device,config,now),true);assert.doesNotThrow(()=>assertFtextRegisterReady(device,config,now));
 const old=new Date(Number(now)-21000).toISOString();
 for(const change of [d=>{d.metadata.ftextLastStatus.receivedAt=old},d=>{d.metadata.ftextLastStatus.checkedAt=old},d=>{d.metadata.ftextLastStatus.ok=false},d=>{d.metadata.ftextLastStatus.code=48},d=>{d.metadata.ftextLastStatus.serialNumber='FOREIGN'},d=>{d.lastSeenAt=old},d=>{d.status='REVOKED'},d=>{d.metadata.ftextLastStatus.fiscalExecution=true}]){
  const invalid=structuredClone(device);change(invalid);assert.equal(ftextRegisterReady(invalid,config,now),false);assert.throws(()=>assertFtextRegisterReady(invalid,config,now),e=>e.status===503&&e.code==='FTEXT_REGISTER_NOT_READY');
 }
 assert.doesNotThrow(()=>assertFtextRegisterReady({...device,metadata:{...device.metadata,ftextReadinessRequired:false}},config,new Date(Number(now)+60000)),'Existing devices activate the new gate only when the updated connector announces readiness support');
});
test('ftext accepts explicit Windows settings and rejects path/control/protocol injection',()=>{
 assert.deepEqual(ftextSettingsInput.parse(form),form);
 for(const patch of [{confirmed:false},{workFolder:'C:\\'},{workFolder:'C:\\FText\\..\\other'},{workFolder:'\\\\server\\share'},{workFolder:'relative'},{workFolder:'C:\\x|STATUS'},{workFolder:'C:\\x\nS'},{workFolder:'C:\\😀'},{workFolder:'C:\\�'},{workFolder:'C:\\folder..name'},{serialNumber:'a'.repeat(81)},{serialNumber:'a|S'},{terminalPos:'wrong pos'},{unexpected:'value'}])assert.equal(ftextSettingsInput.safeParse({...form,...patch}).success,false,JSON.stringify(patch));
});
test('signed settings hash is canonical, scoped and excludes unsupported arbitrary keys',()=>{
 assert.equal(ftextSettingsHash(config),ftextSettingsHash(Object.fromEntries(Object.entries(config).reverse())));
 for(const patch of [{storeId:'other-store'},{terminalPos:'POS-02'},{serialNumber:'OTHER123'},{workFolder:'C:\\Other'},{configurationId:crypto.randomUUID()},{lifecycleGeneration:'1'}])assert.notEqual(ftextSettingsHash(config),ftextSettingsHash({...config,...patch}));
 assert.throws(()=>ftextSettingsHash({...config,token:'not-supported'}));
});
test('generic pairing cannot take over ftext codes, namespace, platform or existing device',()=>{
 for(const body of [{code:'FT-12345678'},{code:' f t -12345678'},{deviceKey:'FTEXT:POS-01'},{platform:'WINDOWS_FTEXT_V1'}])assert.throws(()=>rejectReservedFtextPairing(body));
 assert.throws(()=>rejectReservedFtextPairing({code:'1234-5678'},{platform:'WINDOWS_FTEXT_V1'}));
 assert.doesNotThrow(()=>rejectReservedFtextPairing({code:'1234-5678',deviceKey:'existing-rbs',platform:'WINDOWS_RBS_CAPDRIVER_V1'}));
});
test('status uploads require coherent fresh nonfiscal evidence and the configured serial',()=>{
 const now=new Date(),body={requestId:'a'.repeat(32),checkedAt:now.toISOString(),ok:true,code:0,serialNumber:config.serialNumber,deviceTime:'device clock',fiscalExecution:false};
 assert.deepEqual(validateFtextReport(body,config,now),body);
 for(const patch of [{serialNumber:'FOREIGN'},{ok:false},{code:101},{fiscalExecution:true},{checkedAt:new Date(now.getTime()-600000).toISOString()},{checkedAt:new Date(now.getTime()+120000).toISOString()},{requestId:'../../file'},{cardNumber:'private'},{ok:true,deviceTime:undefined}])assert.throws(()=>validateFtextReport({...body,...patch},config,now),JSON.stringify(patch));
 assert.equal(validateFtextReport({...body,ok:false,code:101,serialNumber:undefined,deviceTime:undefined,description:'No response'},config,now).ok,false);
});
test('ftext package round-trips names as data, pins selected scope and contains no credential',async()=>{
 const store={id:config.storeId,companyId:config.companyId,name:"Greek ' $(bad) Κατάστημα"};
 const p=await buildFtextInstallationPackage({store,settings:config,apiBase:'https://unit.test',revision:'source-test'});
 const blocks=[...p.script.matchAll(/FromBase64String\('([^']+)'\)/g)].map(m=>JSON.parse(Buffer.from(m[1],'base64').toString('utf8')));
 assert.equal(blocks[0].storeName,store.name);assert.equal(blocks[0].settingsHash,ftextSettingsHash(config));assert.equal(blocks[0].terminalPos,'POS-01');assert.equal(blocks[0].apiBase,'https://unit.test');assert.equal(p.containsCredentials,false);assert.equal(p.startsConnectorAutomatically,false);assert.equal(p.fiscalCheckoutEnabled,false);assert.ok(!p.script.includes(store.name));
 assert.deepEqual(Object.keys(blocks[1]).sort(),['Ftext.psm1','Cloud-Tools.psm1','Pair.ps1','Cloud-Test.ps1','Cloud-Connector.ps1','Setup.ps1','Cash.psm1'].sort());
 const guard=p.script.match(/if\(\$file\.Name -notin @\(([^)]*)\)\)/);assert.ok(guard,'installer must retain a file allowlist');
 const accepted=[...guard[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);assert.deepEqual(accepted.sort(),Object.keys(blocks[1]).sort(),'every bundled module must pass the extraction guard');
 const status=Buffer.from(blocks[1]['Ftext.psm1'],'base64').toString('utf8');assert.match(status,/STATUS/);assert.doesNotMatch(status,/PAY\||PRG_SET|VOID_DOCUMENT/);
 for(const apiBase of ['http://unit.test','https://user:pass@unit.test','https://unit.test/path','https://unit.test/?query=1'])await assert.rejects(buildFtextInstallationPackage({store,settings:config,apiBase}));
 await assert.rejects(buildFtextInstallationPackage({store:{...store,id:'foreign'},settings:config,apiBase:'https://unit.test'}));
});
test('wrong-purpose or absent credentials are refused before any database action',async()=>{
 const service=createFtextInstallationService({db:{$transaction:()=>assert.fail('Unauthenticated request touched DB')},secret:()=> 'a'.repeat(32),moduleState:()=>assert.fail('no module read')});
 for(const token of ['', 'not.a.token',jwt.sign({tokenType:'CLOUD_DEVICE',deviceId:'foreign'},'a'.repeat(32)),jwt.sign({tokenType:'FTEXT_DEVICE',deviceId:'foreign'},'a'.repeat(32)+':FTEXT_DEVICE',{issuer:'wrong-issuer',audience:'ftext-device-v1'})])await assert.rejects(service.ping(token),e=>e.status===401);
 for(const token of ['', 'not.a.token'])await assert.rejects(service.statusHistory(token,{requestIds:['a'.repeat(32)]}),e=>e.status===401);
});

test('an expired token keeps working only for the same active device seen within 30 days',async()=>{
 const key='a'.repeat(32),now=new Date('2027-02-01T10:00:00Z'),day=86400000,ago=days=>new Date(Number(now)-days*day);
 const claims={tokenType:'FTEXT_DEVICE',deviceId:'device-1',companyId:config.companyId,storeId:config.storeId,terminalPos:config.terminalPos,tokenVersion:7,settingsHash:ftextSettingsHash(config),lifecycleGeneration:'0'};
 const sign=(patch={},exp=ago(8),secret=key)=>jwt.sign({...claims,...patch,...(exp?{exp:Math.floor(Number(exp)/1000)}:{})},secret+':FTEXT_DEVICE',{algorithm:'HS256',issuer:'myworkstation-ftext',audience:'ftext-device-v1'});
 const base={id:'device-1',platform:'WINDOWS_FTEXT_V1',status:'ACTIVE',tokenVersion:7,pairedAt:ago(38),lastSeenAt:ago(0),metadata:{ftextSettings:config}};
 // The store lookup is the first step after device authentication: 404 proves the token was accepted.
 const outcome=async(token,device)=>{const t={$queryRawUnsafe:async()=>[device],store:{findFirst:async()=>null}};const service=createFtextInstallationService({db:{$transaction:fn=>fn(t)},secret:()=>key,moduleState:()=>assert.fail('no module read'),clock:()=>now});try{await service.ping(token)}catch(e){return e.status}assert.fail('expected refusal at the store fixture')};
 assert.equal(await outcome(sign(),base),404,'daily use survives the 30 day date');
 assert.equal(await outcome(sign(),{...base,lastSeenAt:ago(29)}),404);
 assert.equal(await outcome(sign(),{...base,lastSeenAt:ago(30)}),401,'30 days without contact ends the pairing');
 assert.equal(await outcome(sign(),{...base,lastSeenAt:null}),401);
 assert.equal(await outcome(sign(),{...base,status:'CONFIGURED'}),401,'changed settings still revoke');
 assert.equal(await outcome(sign(),{...base,tokenVersion:8}),401,'a newer pairing still revokes the older token');
 assert.equal(await outcome(sign({deviceId:'other'}),base),401);
 assert.equal(await outcome(sign({},null),base),401,'a token without expiry was never issued by this service');
 assert.equal(await outcome(sign({},ago(8),'b'.repeat(32)),base),401,'forged signature');
 assert.equal(ftextPairingAlive({exp:Number(now)/1000+60},{lastSeenAt:null},now),true,'an unexpired token is unchanged');
 assert.equal(ftextPairingAlive({exp:1},{lastSeenAt:null,pairedAt:null},now),false);assert.equal(FTEXT_IDLE_LIMIT_MS,30*day);
});
