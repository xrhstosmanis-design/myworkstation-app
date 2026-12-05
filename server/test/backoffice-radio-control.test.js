import test from 'node:test';
import assert from 'node:assert/strict';
import {staffRadioControl} from '../src/services/backoffice-radio-control.js';
import {staffRequestCapability} from '../../shared/backoffice-staff.mjs';
function fixture(){
 let caps=['radio.read','radio.control'],active=true,revokeOnStations=false,writes=0;
 const req={user:{id:'partner',companyId:'A',storeId:'A1',role:'EMPLOYEE',tokenType:'BACKOFFICE_USER',staffAccess:true,sessionId:'session',sessionVersion:0},staffGrant:{capability:'radio.control'}};
 const db={company:{findUnique:async()=>({id:'A',active:true,licenseStatus:'ACTIVE',modules:[{moduleKey:'STORE_MODE',active:true},{moduleKey:'ONLINE_RADIO',active}]})},$transaction:fn=>fn(db),$queryRawUnsafe:async()=>[{schema:'isolated',fence:null}],$queryRaw:async(s,...v)=>{
  const sql=s.join('?');
  if(sql.includes('FROM "BackofficeStaffAccount" a'))return [{mustChangePassword:false}];
  if(sql.includes('FROM "BackofficeStaffGrant" g'))return v[2]==='A1'?[{profile:'PARTNER',capabilities:caps}]:[];
  if(sql.includes('FROM "StorePaidModule"'))return [];
  assert.ok(v.includes('A')&&v.includes('A1')||sql.includes('FROM "OnlineRadioStation"'));
  if(sql.includes('FROM "StoreOnlineRadioConfig"'))return active?[{enabled:true,allowedStationIds:['allowed']}]:[];
  if(sql.includes('FROM "OnlineRadioStation"')){assert.deepEqual(v[0],['allowed']);if(revokeOnStations)caps=['radio.read'];return [{id:'allowed',name:'Allowed station',streamUrl:'https://radio.invalid/allowed'}]}
  if(sql.includes('FROM "PosOnlineRadioState"'))return [{stationId:'allowed',volume:.5}];
  throw Error('Unexpected SQL '+sql);
 },$executeRaw:async(s,...v)=>{assert.ok(s.join('?').includes('INSERT INTO "PosOnlineRadioState"'));assert.deepEqual(v.slice(0,3),['A','A1','MAIN']);writes++;return 1}};
 return {db,req,get writes(){return writes},set caps(v){caps=v},set active(v){active=v},set revoke(v){revokeOnStations=v}};
}
test('radio playback is an explicit store permission, not a side effect of read access',async()=>{
 assert.equal(staffRequestCapability('GET','/api/store-pos/stores/A1/online-radio',{},{}),'radio.read');
 assert.equal(staffRequestCapability('GET','/api/store-pos/stores/A1/online-radio',{}, {staffControl:'1'}),'radio.control');
 assert.equal(staffRequestCapability('PUT','/api/store-pos/stores/A1/online-radio/state',{},{}),'radio.control');
 const f=fixture(),result=await staffRadioControl(f.db,f.req,'A1');assert.equal(result.storeId,'A1');assert.equal(result.stations.length,1);assert.equal(result.stations[0].id,'allowed');assert.equal(result.availableStations,undefined);assert.equal(f.writes,0);
 await staffRadioControl(f.db,f.req,'A1',{stationId:'allowed',volume:.2});assert.equal(f.writes,1);
 await assert.rejects(staffRadioControl(f.db,f.req,'A1',{stationId:'foreign',volume:.2}),e=>e.status===403);assert.equal(f.writes,1);
 await assert.rejects(staffRadioControl(f.db,f.req,'B1'),e=>e.status===403);assert.equal(f.writes,1);
 f.caps=['radio.read'];await assert.rejects(staffRadioControl(f.db,f.req,'A1',{stationId:'allowed',volume:.2}),e=>e.status===403);assert.equal(f.writes,1);
});
test('radio revocation and paid module withdrawal are checked before exposing streams or persisting state',async()=>{
 for(const mode of ['read','write']){const f=fixture();f.revoke=true;await assert.rejects(staffRadioControl(f.db,f.req,'A1',mode==='write'?{stationId:'allowed',volume:.2}:null),e=>e.status===403);assert.equal(f.writes,0)}
 const f=fixture();f.active=false;await assert.rejects(staffRadioControl(f.db,f.req,'A1',{stationId:'allowed',volume:.2}),e=>e.status===403);assert.equal(f.writes,0);
});
