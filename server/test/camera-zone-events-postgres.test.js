import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';

const isolated=()=>{try{const u=new URL(process.env.DATABASE_URL);return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(u.hostname)&&/test/i.test(u.pathname)}catch{return false}};

test('camera zone events stay inside the store and need a declared camera',{skip:!isolated()},async()=>{
 const {PrismaClient}=await import('@prisma/client'),{recordCameraZoneEvent,zoneAlertCameras,recentCameraZoneAlerts,cameraZoneAuditItems}=await import('../src/services/camera-zone-events.js');
 const schema='zones_'+crypto.randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL);url.searchParams.set('schema',schema);
 const admin=new PrismaClient(),db=new PrismaClient({datasources:{db:{url:url.toString()}}});
 try{
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  for(const statement of [
   `CREATE TABLE "Company" ("id" text PRIMARY KEY)`,`CREATE TABLE "Store" ("id" text PRIMARY KEY,"companyId" text,"name" text)`,
   `CREATE TABLE "CompanyModule" ("companyId" text,"moduleKey" text,"active" boolean)`,
   `CREATE TABLE "ConnectorDevice" ("companyId" text,"storeId" text,"connectorType" text,"cloudDeviceId" text,"healthJson" jsonb,"lastSeenAt" timestamptz)`,
   `INSERT INTO "Company" VALUES('c'),('x')`,`INSERT INTO "Store" VALUES('s','c','Κατάστημα'),('t','x','Άλλο')`,`INSERT INTO "CompanyModule" VALUES('c','VIDEO_EVENTS',true)`,
   `INSERT INTO "ConnectorDevice" VALUES('c','s','VIDEO_DAHUA_READONLY','d','{"protocol":"HIKVISION_ISAPI"}',now())`
  ])await db.$executeRawUnsafe(statement);
  const bootstrap=await readFile(new URL('../src/video-events-bootstrap.js',import.meta.url),'utf8');
  for(const name of ['StoreVideoConnection','StoreVideoCamera','VideoOperationalEvent']){const start=bootstrap.indexOf(`CREATE TABLE IF NOT EXISTS "${name}"`);assert.ok(start>0,name);await db.$executeRawUnsafe(bootstrap.slice(start,bootstrap.indexOf('`',start)))}
  await db.$executeRawUnsafe(`INSERT INTO "StoreVideoConnection" ("id","companyId","storeId","provider","protocol","endpoint","active","timeOffsetSeconds","retentionDays") VALUES('v','c','s','HIKVISION','VENDOR_API','http://192.168.1.2',true,-2,30)`);
  await db.$executeRawUnsafe(`INSERT INTO "StoreVideoCamera" ("id","companyId","storeId","connectionId","cameraKey","displayName","zone","active","streamReference") VALUES('k','c','s','v','10','Ψυγεία','OTHER',true,'ZONE_ALERT'),('o','c','s','v','9','Παλιά','OTHER',false,'ZONE_ALERT'),('p','c','s','v','4','Ταμείο','POS_1',true,NULL)`);
  const send=extra=>recordCameraZoneEvent({companyId:'c',storeId:'s',cloudDeviceId:'d',cameraKey:'10',detection:'INTRUSION',...extra},db);
  assert.equal(await send({cameraKey:'8'}),null,'undeclared camera');
  assert.equal(await send({cameraKey:'9'}),null,'inactive camera');
  assert.equal(await send({cameraKey:'4',detection:'MOTION'}),null,'camera without POS messages');
  assert.deepEqual(await zoneAlertCameras({companyId:'c',storeId:'s'},db),['10']);
  assert.deepEqual(await zoneAlertCameras({companyId:'x',storeId:'s'},db),[]);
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
 }finally{await db.$disconnect();await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.$disconnect()}
});
