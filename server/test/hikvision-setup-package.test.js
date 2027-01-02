import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildHikvisionInstaller,sendHikvisionInstaller} from '../src/services/video-installation-package.js';

const tools=new URL('../../tools/windows-video-connector/',import.meta.url);
const text=path=>readFile(new URL(path,tools),'utf8');
const response=()=>({statusCode:200,headers:{},status(v){this.statusCode=v;return this},json(v){this.body=v;return this},send(v){this.body=v;return this},setHeader(k,v){this.headers[k]=v}});

test('Hikvision setup is one Windows file bound to a single store',async()=>{
 const file=(await buildHikvisionInstaller({id:'store-1',name:'ΨΥΧΙΚΟ $& "x"'})).toString('utf8');
 const [header,script]=file.split('\r\n#MWS-SETUP\r\n');
 assert.ok(script);assert.ok(header.startsWith('@echo off\r\n'));
 assert.ok(header.split('\r\n').every(line=>line.length<8000&&/^[\x20-\x7e]*$/.test(line)));
 assert.doesNotMatch(script,/__[A-Z_]+__/);
 const decoded=[...script.matchAll(/Decode '([^']+)'/g)].map(match=>Buffer.from(match[1],'base64').toString('utf8'));
 assert.deepEqual(decoded,['store-1','ΨΥΧΙΚΟ $& "x"']);
 assert.match(script,/expectedStoreId=\$storeId/);
 for(const [name,path] of [['VideoConnector.ps1','VideoConnector.ps1'],['HikvisionRecorder.psm1','hikvision/HikvisionRecorder.psm1'],['HikvisionPreflight.psm1','hikvision/HikvisionPreflight.psm1'],['LiveView.psm1','hikvision/LiveView.psm1']]){
  const embedded=Buffer.from(script.match(new RegExp(`'${name.replace('.','\\.')}'='([^']+)'`))[1],'base64').toString('utf8');
  assert.equal(embedded,'\uFEFF'+(await text(path)).replace(/^\uFEFF/,''));
 }
});

test('Hikvision setup is sent privately and fails closed',async()=>{
 const ok=response();await sendHikvisionInstaller(ok,{id:'s',name:'n'});
 assert.equal(ok.headers['Cache-Control'],'private, no-store');assert.match(ok.headers['Content-Disposition'],/MyWorkStation_Hikvision_Setup\.cmd/);
 const bad=response();await sendHikvisionInstaller(bad,{id:'s',name:'n'},{read:async()=>{throw Error('/secret/path')}});
 assert.equal(bad.statusCode,503);assert.doesNotMatch(JSON.stringify(bad.body),/secret/);
});

test('Hikvision tests the recorder before it pairs or installs',async()=>{
 const setup=await text('hikvision/Start-HikvisionSetup.ps1');
 assert.ok(setup.indexOf('Save-HikvisionClip')<setup.indexOf('/api/cloud/v1/pair'));
 assert.ok(setup.indexOf('/api/cloud/v1/pair')<setup.indexOf('Register-ScheduledTask'));
});

test('Hikvision protocol is accepted on both device endpoints and clips have no audio',async()=>{
 const route=await readFile(new URL('../src/routes/video-connector-device.js',import.meta.url),'utf8');
 assert.equal(route.match(/z\.enum\(\["DAHUA_CGI","ONVIF","HIKVISION_ISAPI",JUMBO_PROTOCOL\]\)/g)?.length,2);
 const recorder=await text('hikvision/HikvisionRecorder.psm1');
 assert.match(recorder,/-map 0:v:0 -an /);
 const paths=new Set(recorder.match(/\/ISAPI\/[A-Za-z/]+/g));
 assert.deepEqual([...paths].sort(),['/ISAPI/ContentMgmt/download','/ISAPI/ContentMgmt/search','/ISAPI/Event/notification/alertStream','/ISAPI/Streaming/channels/','/ISAPI/System/deviceInfo','/ISAPI/System/time']);
});

test('video event shows the operator name instead of an internal id',async()=>{
 const route=await readFile(new URL('../src/routes/kiosk-reports-audit.js',import.meta.url),'utf8');
 assert.match(route,/event\.operatorName===event\.operatorId/);
 assert.match(route,/"StoreOperatorCredential" o WHERE o\."id"=\$\{event\.operatorId\} AND o\."companyId"=\$\{event\.companyId\} AND o\."storeId"=\$\{event\.storeId\}/);
});
