import crypto from "node:crypto";
import {prisma} from "../prisma.js";

// The store PC and the operator get the same key of the day from the server, each on its own authenticated call.
// The key opens only the local address of that PC. It is not a login and gives nothing on this server.
export function cameraLiveKey({companyId,storeId,cloudDeviceId},{now=new Date(),secret=process.env.JWT_SECRET}={}){
  if(!secret||!companyId||!storeId||!cloudDeviceId)throw new Error("Λείπουν στοιχεία για την οθόνη καμερών.");
  return crypto.createHmac("sha256",`${secret}:CAMERA_LIVE`).update(JSON.stringify([companyId,storeId,cloudDeviceId,now.toISOString().slice(0,10)])).digest("hex");
}

export async function liveCameraDevice({companyId,storeId},db=prisma){
  const [row]=await db.$queryRaw`SELECT "cloudDeviceId" FROM "ConnectorDevice" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "connectorType"='VIDEO_DAHUA_READONLY'
    AND "healthJson"->>'protocol'='HIKVISION_ISAPI' AND "healthJson"->'deviceInfo'->>'liveView'='ON' AND "cloudDeviceId" IS NOT NULL AND "lastSeenAt">NOW()-INTERVAL '3 minutes' LIMIT 1`;
  return row?.cloudDeviceId||null;
}

export async function openLiveCameras({companyId,storeId,actorId},db=prisma){
  const cloudDeviceId=await liveCameraDevice({companyId,storeId},db);
  if(!cloudDeviceId)return {ready:false};
  await db.$executeRaw`INSERT INTO "VideoAccessAudit" ("id","companyId","storeId","actorId","action","details") VALUES (${crypto.randomUUID()},${companyId},${storeId},${actorId||null},'VIDEO_LIVE',${JSON.stringify({from:"POS",outcome:"OPENED"})}::jsonb)`;
  return {ready:true,key:cameraLiveKey({companyId,storeId,cloudDeviceId})};
}
