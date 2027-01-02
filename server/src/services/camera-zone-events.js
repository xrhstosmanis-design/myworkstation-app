import crypto from "node:crypto";
import {prisma} from "../prisma.js";
import {enqueueVideoCommand,latestEventArtifact,readyVideoArtifact,videoConnectorStatus} from "./video-connector-commands.js";

export const CAMERA_ZONE_SOURCE="CameraZoneEvent";
export const CAMERA_ZONE_EVENT="CAMERA_ZONE_PRESENCE";
export const CAMERA_ZONE_LABEL="Κίνηση σε ζώνη κάμερας";
const QUIET_SECONDS=30;
// Marks a camera whose detections are shown at the POS. Kept in "streamReference", so no schema change is needed.
export const CAMERA_ZONE_ALERT="ZONE_ALERT";

export async function zoneAlertCameras({companyId,storeId},db=prisma){
  return (await zoneAlertCameraList({companyId,storeId},db)).map(row=>row.key);
}
export async function zoneAlertCameraList({companyId,storeId},db=prisma){
  return db.$queryRaw`SELECT "cameraKey" AS "key","displayName" AS "name" FROM "StoreVideoCamera" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "active"=TRUE AND "streamReference"=${CAMERA_ZONE_ALERT} ORDER BY "sortOrder" LIMIT 64`;
}

// The recorder decides that somebody is in a zone. Only cameras chosen for POS messages are accepted.
export async function recordCameraZoneEvent({companyId,storeId,cloudDeviceId,cameraKey,detection},db=prisma){
  const id=crypto.randomUUID();
  const rows=await db.$queryRaw`
    INSERT INTO "VideoOperationalEvent"
      ("id","companyId","storeId","terminalPos","eventType","eventAt","nvrEventAt","timeOffsetSeconds","clipStartAt","clipEndAt","sourceType","sourceId","details","expiresAt")
    SELECT ${id}::text,c."companyId",c."storeId",'CAMERA',${CAMERA_ZONE_EVENT}::text,NOW(),
      NOW()+v."timeOffsetSeconds"*INTERVAL '1 second',v."timeOffsetSeconds",
      NOW()+(v."timeOffsetSeconds"-30)*INTERVAL '1 second',NOW()+(v."timeOffsetSeconds"+60)*INTERVAL '1 second',
      ${CAMERA_ZONE_SOURCE}::text,${id}::text,jsonb_build_object('cameraKey',c."cameraKey",'cameraName',c."displayName",'detection',${detection}::text),
      NOW()+v."retentionDays"*INTERVAL '1 day'
    FROM "StoreVideoCamera" c
    JOIN "StoreVideoConnection" v ON v."companyId"=c."companyId" AND v."storeId"=c."storeId" AND v."active"=TRUE
    JOIN "ConnectorDevice" d ON d."companyId"=c."companyId" AND d."storeId"=c."storeId" AND d."cloudDeviceId"=${cloudDeviceId} AND d."connectorType"='VIDEO_DAHUA_READONLY'
    WHERE c."companyId"=${companyId} AND c."storeId"=${storeId} AND c."cameraKey"=${cameraKey} AND c."active"=TRUE AND c."streamReference"=${CAMERA_ZONE_ALERT}
      AND NOT EXISTS (SELECT 1 FROM "VideoOperationalEvent" e WHERE e."storeId"=c."storeId" AND e."sourceType"=${CAMERA_ZONE_SOURCE}
        AND e."details"->>'cameraKey'=c."cameraKey" AND e."eventAt">NOW()-${QUIET_SECONDS}::integer*INTERVAL '1 second')
    LIMIT 1 RETURNING "id"`;
  return rows[0]?.id||null;
}

export async function recentCameraZoneAlerts({companyId,storeId},db=prisma){
  const watching=await db.$queryRaw`SELECT 1 AS "on" FROM "ConnectorDevice" d
    JOIN "CompanyModule" m ON m."companyId"=d."companyId" AND m."moduleKey"='VIDEO_EVENTS' AND m."active"=TRUE
    WHERE d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."connectorType"='VIDEO_DAHUA_READONLY'
      AND d."healthJson"->>'protocol'='HIKVISION_ISAPI' AND d."lastSeenAt">NOW()-INTERVAL '10 minutes' LIMIT 1`;
  if(!watching.length)return {enabled:false,alerts:[]};
  const alerts=await db.$queryRaw`SELECT "id","eventAt","details"->>'cameraName' AS "cameraName" FROM "VideoOperationalEvent"
    WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "sourceType"=${CAMERA_ZONE_SOURCE}
      AND "eventAt">NOW()-INTERVAL '15 seconds' ORDER BY "eventAt" DESC LIMIT 5`;
  return {enabled:true,alerts};
}

// What a store operator may open at the POS: detections of the last 24 hours, and only from cameras
// chosen for POS messages. Till cameras are never listed and cannot be requested by guessing an id.
export async function operatorCameraClips({companyId,storeId,eventId=null},db=prisma){
  return db.$queryRaw`SELECT e."id",e."eventAt",e."clipStartAt",e."clipEndAt",c."cameraKey",c."displayName" AS "cameraName"
    FROM "VideoOperationalEvent" e
    JOIN "StoreVideoCamera" c ON c."companyId"=e."companyId" AND c."storeId"=e."storeId" AND c."cameraKey"=e."details"->>'cameraKey' AND c."active"=TRUE AND c."streamReference"=${CAMERA_ZONE_ALERT}
    JOIN "StoreVideoConnection" v ON v."companyId"=e."companyId" AND v."storeId"=e."storeId" AND v."active"=TRUE
    WHERE e."companyId"=${companyId} AND e."storeId"=${storeId} AND e."sourceType"=${CAMERA_ZONE_SOURCE}
      AND e."expiresAt">NOW() AND e."eventAt">NOW()-INTERVAL '24 hours' AND (${eventId}::text IS NULL OR e."id"=${eventId}::text)
    ORDER BY e."eventAt" DESC LIMIT 100`;
}

export async function requestOperatorCameraClip({companyId,storeId,eventId},db=prisma){
  const [event]=await operatorCameraClips({companyId,storeId,eventId},db);
  if(!event)return null;
  const scope={companyId,storeId,videoEventId:event.id,cameraKey:event.cameraKey};
  if(await latestEventArtifact(scope,db))return {state:"READY"};
  if(!(await videoConnectorStatus(companyId,storeId,db))?.online)return {state:"OFFLINE"};
  // A second tap waits for the running download instead of replacing it.
  const running=await db.$queryRaw`SELECT 1 AS "on" FROM "VideoConnectorCommand" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "videoEventId"=${event.id} AND "cameraKey"=${event.cameraKey} AND "commandType"='CLIP' AND "status" IN ('PENDING','CLAIMED') AND "expiresAt">NOW() LIMIT 1`;
  if(!running.length)await enqueueVideoCommand({...scope,commandType:"CLIP",payload:{startAt:new Date(event.clipStartAt).toISOString(),endAt:new Date(event.clipEndAt).toISOString(),streamReference:null},ttlSeconds:300},db);
  return {state:"WAITING"};
}

export async function operatorCameraClipState({companyId,storeId,eventId},db=prisma){
  const [event]=await operatorCameraClips({companyId,storeId,eventId},db);
  if(!event)return null;
  if(await latestEventArtifact({companyId,storeId,videoEventId:event.id,cameraKey:event.cameraKey},db))return {state:"READY"};
  const rows=await db.$queryRaw`SELECT "status","expiresAt">NOW() AS "live" FROM "VideoConnectorCommand" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "videoEventId"=${event.id} AND "cameraKey"=${event.cameraKey} AND "commandType"='CLIP' ORDER BY "createdAt" DESC LIMIT 1`;
  return {state:rows[0]?.live&&["PENDING","CLAIMED","COMPLETED"].includes(rows[0].status)?"WAITING":"FAILED"};
}

export async function openOperatorCameraClip({companyId,storeId,eventId,actorId},db=prisma){
  const [event]=await operatorCameraClips({companyId,storeId,eventId},db);
  if(!event)return null;
  const ready=await latestEventArtifact({companyId,storeId,videoEventId:event.id,cameraKey:event.cameraKey},db);
  const clip=ready&&await readyVideoArtifact({companyId,storeId,artifactId:ready.id},db);
  if(!clip)return null;
  await db.$executeRaw`INSERT INTO "VideoAccessAudit" ("id","companyId","storeId","actorId","action","details") VALUES (${crypto.randomUUID()},${companyId},${storeId},${actorId||null},'VIDEO_VIEW',${JSON.stringify({videoEventId:event.id,eventType:CAMERA_ZONE_EVENT,sourceType:CAMERA_ZONE_SOURCE,sourceId:event.id,outcome:"OPENED",actualVideoAccess:true,from:"POS"})}::jsonb)`;
  return clip;
}

export async function cameraZoneAuditItems(scope,{boundStoreId=null}={},db=prisma){
  if(!scope.storeId||boundStoreId&&boundStoreId!==scope.storeId||scope.operatorId||scope.amountMin!=null||scope.amountMax!=null)return [];
  const text=value=>String(value??"").trim().toLocaleLowerCase("el-GR");
  const rows=await db.$queryRaw`
    SELECT v."sourceId" AS "id",v."companyId",v."storeId",v."eventAt" AS "createdAt",v."eventType",v."sourceType",v."terminalPos",
      s."name" AS "storeName",v."details"->>'cameraName' AS "cameraName",TO_CHAR(v."eventAt" AT TIME ZONE 'Europe/Athens','HH24:MI') AS "clock"
    FROM "VideoOperationalEvent" v JOIN "Store" s ON s."id"=v."storeId" AND s."companyId"=v."companyId"
    WHERE v."storeId"=${scope.storeId} AND v."sourceType"=${CAMERA_ZONE_SOURCE} AND v."expiresAt">NOW()
      AND (${scope.superAdmin}=TRUE OR v."companyId"=${scope.companyId})
      AND (${scope.companyId||null}::text IS NULL OR v."companyId"=${scope.companyId||null})
      AND v."eventAt">=${scope.from} AND v."eventAt"<${scope.to}
    ORDER BY v."eventAt" DESC LIMIT 2000`;
  return rows.map(({clock,cameraName,...row})=>({...row,description:`${CAMERA_ZONE_LABEL} · ${cameraName||"Κάμερα"}`,amount:0,paymentSource:"AUDIT_EVENT",clock}))
    .filter(row=>(!scope.timeFrom||row.clock>=scope.timeFrom)&&(!scope.timeTo||row.clock<=scope.timeTo)
      &&(!text(scope.terminalPos)||text(row.terminalPos).includes(text(scope.terminalPos)))
      &&(!text(scope.eventType)||scope.eventType===row.eventType||text(CAMERA_ZONE_LABEL).includes(text(scope.eventType)))
      &&(!text(scope.q)||text(row.description).includes(text(scope.q))))
    .map(({clock,...row})=>row);
}
