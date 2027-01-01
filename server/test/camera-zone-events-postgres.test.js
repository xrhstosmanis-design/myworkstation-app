import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('camera zone events stay inside the store and need a declared camera',{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client'),{recordCameraZoneEvent,zoneAlertCameras,zoneAlertCameraList,recentCameraZoneAlerts,cameraZoneAuditItems,operatorCameraClips,requestOperatorCameraClip,operatorCameraClipState,openOperatorCameraClip}=await import('../src/services/camera-zone-events.js');
 const schema='zones_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
 const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}});
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  for(const statement of [
   `CREATE TABLE "Company" ("id" text PRIMARY KEY)`,`CREATE TABLE "Store" ("id" text PRIMARY KEY,"companyId" text,"name" text)`,
   `CREATE TABLE "CompanyModule" ("companyId" text,"moduleKey" text,"active" boolean)`,
   `CREATE TABLE "ConnectorDevice" ("companyId" text,"storeId" text,"connectorType" text,"cloudDeviceId" text,"healthJson" jsonb,"lastSeenAt" timestamptz,"id" text DEFAULT 'cd',"deviceName" text,"version" text,"status" text DEFAULT 'ONLINE')`,
   `INSERT INTO "Company" VALUES('c'),('x')`,`INSERT INTO "Store" VALUES('s','c','Κατάστημα'),('t','x','Άλλο')`,`INSERT INTO "CompanyModule" VALUES('c','VIDEO_EVENTS',true)`,
   `INSERT INTO "ConnectorDevice" VALUES('c','s','VIDEO_DAHUA_READONLY','d','{"protocol":"HIKVISION_ISAPI"}',now())`
  ])await db.$executeRawUnsafe(statement);
  const bootstrap=await readFile(new URL('../src/video-events-bootstrap.js',import.meta.url),'utf8');
  for(const name of ['StoreVideoConnection','StoreVideoCamera','VideoOperationalEvent','VideoAccessAudit','VideoConnectorCommand','VideoMediaArtifact','VideoMediaArtifactChunk']){const start=bootstrap.indexOf(`CREATE TABLE IF NOT EXISTS "${name}"`);assert.ok(start>0,name);await db.$executeRawUnsafe(bootstrap.slice(start,bootstrap.indexOf('`',start)))}
  await db.$executeRawUnsafe(`INSERT INTO "StoreVideoConnection" ("id","companyId","storeId","provider","protocol","endpoint","active","timeOffsetSeconds","retentionDays") VALUES('v','c','s','HIKVISION','VENDOR_API','http://192.168.1.2',true,-2,30)`);
  await db.$executeRawUnsafe(`INSERT INTO "StoreVideoCamera" ("id","companyId","storeId","connectionId","cameraKey","displayName","zone","active","streamReference") VALUES('k','c','s','v','10','Ψυγεία','OTHER',true,'ZONE_ALERT'),('o','c','s','v','9','Παλιά','OTHER',false,'ZONE_ALERT'),('p','c','s','v','4','Ταμείο','POS_1',true,NULL)`);
  const send=extra=>recordCameraZoneEvent({companyId:'c',storeId:'s',cloudDeviceId:'d',cameraKey:'10',detection:'INTRUSION',...extra},db);
  assert.equal(await send({cameraKey:'8'}),null,'undeclared camera');
  assert.equal(await send({cameraKey:'9'}),null,'inactive camera');
  assert.equal(await send({cameraKey:'4',detection:'MOTION'}),null,'camera without POS messages');
  assert.deepEqual(await zoneAlertCameras({companyId:'c',storeId:'s'},db),['10']);
  assert.deepEqual(await zoneAlertCameras({companyId:'x',storeId:'s'},db),[]);
  assert.deepEqual(await zoneAlertCameraList({companyId:'c',storeId:'s'},db),[{key:'10',name:'Ψυγεία'}]);
  // The second screen opens only for a store whose camera program sends live pictures now.
  const live=await import('../src/services/camera-live.js'),place={companyId:'c',storeId:'s'};process.env.JWT_SECRET??='test-secret';
  assert.deepEqual(await live.openLiveCameras({...place,actorId:'op'},db),{ready:false});
  await db.$executeRawUnsafe(`UPDATE "ConnectorDevice" SET "healthJson"='{"protocol":"HIKVISION_ISAPI","deviceInfo":{"liveView":"ON"}}'`);
  assert.deepEqual(await live.openLiveCameras({...place,actorId:'op'},db),{ready:true,key:live.cameraLiveKey({...place,cloudDeviceId:'d'})});
  assert.equal(await live.liveCameraDevice({companyId:'x',storeId:'s'},db),null);
  await db.$executeRawUnsafe(`UPDATE "ConnectorDevice" SET "lastSeenAt"=now()-interval '5 minutes'`);assert.equal(await live.liveCameraDevice(place,db),null);
  await db.$executeRawUnsafe(`UPDATE "ConnectorDevice" SET "lastSeenAt"=now()`);
  assert.deepEqual(await db.$queryRawUnsafe(`SELECT "action","actorId" FROM "VideoAccessAudit"`),[{action:'VIDEO_LIVE',actorId:'op'}]);await db.$executeRawUnsafe(`DELETE FROM "VideoAccessAudit"`);
  assert.equal(await send({cloudDeviceId:'other'}),null,'other device');
  assert.equal(await send({companyId:'x',storeId:'t'}),null,'other store');
  assert.ok(await send({}));
  assert.equal(await send({}),null,'repeated detection');
  const [row]=await db.$queryRawUnsafe(`SELECT EXTRACT(EPOCH FROM "clipEndAt"-"clipStartAt")::int AS span,EXTRACT(EPOCH FROM "nvrEventAt"-"eventAt")::int AS shift,"details" FROM "VideoOperationalEvent"`);
  assert.equal(row.span,90);assert.equal(row.shift,-2);assert.equal(row.details.cameraKey,'10');
  const recent=await recentCameraZoneAlerts({companyId:'c',storeId:'s'},db);
  assert.equal(recent.enabled,true);assert.deepEqual(recent.alerts.map(alert=>alert.cameraName),['Ψυγεία']);
  assert.deepEqual(await recentCameraZoneAlerts({companyId:'x',storeId:'t'},db),{enabled:false,alerts:[]});
  const scope={storeId:'s',companyId:'c',superAdmin:false,from:new Date(Date.now()-3600000),to:new Date(Date.now()+3600000)};
  const items=await cameraZoneAuditItems(scope,{},db);
  assert.equal(items.length,1);assert.equal(items[0].description,'Κίνηση σε ζώνη κάμερας · Ψυγεία');assert.equal(items[0].sourceType,'CameraZoneEvent');assert.ok(!('clock' in items[0]));
  assert.equal((await cameraZoneAuditItems({...scope,companyId:'x'},{},db)).length,0);
  assert.equal((await cameraZoneAuditItems(scope,{boundStoreId:'t'},db)).length,0);
  assert.equal((await cameraZoneAuditItems({...scope,q:'ψυγεία'},{},db)).length,1);
  assert.equal((await cameraZoneAuditItems({...scope,q:'σοκολάτες'},{},db)).length,0);
  // Clips for the operator: only cameras chosen for POS messages, only this store, only the last day.
  const at={companyId:'c',storeId:'s'},[clip]=await operatorCameraClips(at,db);
  assert.equal((await operatorCameraClips(at,db)).length,1);assert.equal(clip.cameraName,'Ψυγεία');
  assert.deepEqual(await operatorCameraClips({companyId:'x',storeId:'t'},db),[]);
  const one={...at,eventId:clip.id};
  assert.equal(await requestOperatorCameraClip({companyId:'x',storeId:'t',eventId:clip.id},db),null);
  assert.deepEqual(await operatorCameraClipState(one,db),{state:'FAILED'});
  assert.deepEqual(await requestOperatorCameraClip(one,db),{state:'WAITING'});
  await db.$executeRawUnsafe(`UPDATE "VideoConnectorCommand" SET "status"='CLAIMED'`);
  assert.deepEqual(await requestOperatorCameraClip(one,db),{state:'WAITING'});
  const commands=await db.$queryRawUnsafe(`SELECT "id","status","cameraKey","payload" FROM "VideoConnectorCommand"`);
  assert.equal(commands.length,1,'a second tap does not replace the running download');assert.equal(commands[0].status,'CLAIMED');assert.equal(commands[0].cameraKey,'10');
  assert.deepEqual(await operatorCameraClipState(one,db),{state:'WAITING'});assert.equal(await openOperatorCameraClip(one,db),null);
  await db.$executeRawUnsafe(`INSERT INTO "VideoMediaArtifact" ("id","companyId","storeId","commandId","videoEventId","cameraKey","kind","mimeType","filename","status","completedAt","expiresAt") VALUES('m','c','s','${commands[0].id}','${clip.id}','10','CLIP','video/mp4','a.mp4','READY',NOW(),NOW()+INTERVAL '1 day')`);
  await db.$executeRawUnsafe(`INSERT INTO "VideoMediaArtifactChunk" ("artifactId","chunkIndex","bytes") VALUES('m',0,'\\x0102')`);
  assert.deepEqual(await operatorCameraClipState(one,db),{state:'READY'});
  assert.deepEqual([...(await openOperatorCameraClip({...one,actorId:'op'},db)).bytes],[1,2]);
  assert.equal(await openOperatorCameraClip({companyId:'x',storeId:'t',eventId:clip.id},db),null);
  const seen=await db.$queryRawUnsafe(`SELECT "action","actorId" FROM "VideoAccessAudit"`);assert.deepEqual(seen,[{action:'VIDEO_VIEW',actorId:'op'}]);
  await db.$executeRawUnsafe(`UPDATE "StoreVideoCamera" SET "streamReference"=NULL WHERE "cameraKey"='10'`);
  assert.deepEqual(await operatorCameraClips(at,db),[],'a till camera is not listed');assert.equal(await openOperatorCameraClip(one,db),null);
  await db.$executeRawUnsafe(`UPDATE "StoreVideoCamera" SET "streamReference"='ZONE_ALERT' WHERE "cameraKey"='10'`);
  await db.$executeRawUnsafe(`UPDATE "VideoOperationalEvent" SET "eventAt"=NOW()-INTERVAL '25 hours'`);
  assert.deepEqual(await operatorCameraClips(at,db),[],'older than a day');
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
