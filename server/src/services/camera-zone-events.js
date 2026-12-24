import crypto from "node:crypto";
import {prisma} from "../prisma.js";

export const CAMERA_ZONE_SOURCE="CameraZoneEvent";
export const CAMERA_ZONE_EVENT="CAMERA_ZONE_PRESENCE";
export const CAMERA_ZONE_LABEL="Κίνηση σε ζώνη κάμερας";
const QUIET_SECONDS=30;
// Marks a camera whose detections are shown at the POS. Kept in "streamReference", so no schema change is needed.
export const CAMERA_ZONE_ALERT="ZONE_ALERT";

export async function zoneAlertCameras({companyId,storeId},db=prisma){
  const rows=await db.$queryRaw`SELECT "cameraKey" FROM "StoreVideoCamera" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "active"=TRUE AND "streamReference"=${CAMERA_ZONE_ALERT} ORDER BY "sortOrder" LIMIT 64`;
  return rows.map(row=>row.cameraKey);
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
